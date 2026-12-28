const { PredefinedNetworkConditions } = require('puppeteer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: delay } = require('timers/promises');
const { harFromMessages } = require('chrome-har');
const { imageSize } = require('./imageSize');
const sizes = require('../sizes.js');
const { createProgressBar, once } = require('./utils');
const { checkGreenHosting, computeCo2, computeEcoIndexImpact } = require('./co2Client');
const { computeSynthetic, buildRecommendations } = require('./synthetic');
const { detectDatacenterCountry } = require('./geoLookup');
const { computeScore } = require('./scoring');
const { computeSocialScore } = require('./socialScoring');
const { auditServer } = require('./serverAudit');
const { computeSecurityScore, computeServerScore } = require('./auditScoring');

let runBrowserAudit;

// True when `target` is on the audited site: same host (with or without www), and no downgrade to HTTP.
function isSameSite(target, audited) {
    const a = new URL(target);
    const b = new URL(audited);
    const host = (url) => url.host.replace(/^www\./, '');
    return host(a) === host(b) && (a.protocol === b.protocol || a.protocol === 'https:');
}

// Apply proxy credentials and custom headers to a tab. Puppeteer's page.authenticate would also give the
// proxy password to a site that answers 401, and setExtraHTTPHeaders would send the headers to third parties.
async function preparePage(page, url, proxy, headers = {}) {
    const custom = Object.entries(headers).map(([name, value]) => ({ name, value: String(value) }));
    if (!proxy?.user && custom.length === 0) return;

    const client = await page.createCDPSession();
    // The tab may close while a request is pending
    const send = (method, params) => client.send(method, params).catch(() => {});
    const answered = new Set();

    client.on('Fetch.requestPaused', ({ requestId, request }) => {
        if (custom.length === 0) return send('Fetch.continueRequest', { requestId });
        const sameSite = isSameSite(request.url, url);
        // Off the audited site, remove our headers in case a redirect carried them over
        const kept = Object.entries(request.headers)
            .map(([name, value]) => ({ name, value }))
            .filter((sent) => !custom.some(({ name, value }) =>
                name.toLowerCase() === sent.name.toLowerCase() && (sameSite || value === sent.value)));
        return send('Fetch.continueRequest', { requestId, headers: sameSite ? [...kept, ...custom] : kept });
    });
    client.on('Fetch.authRequired', ({ requestId, authChallenge }) => {
        // A second challenge for the same request means that the proxy refused the password
        const accept = proxy?.user && authChallenge.source === 'Proxy' && !answered.has(requestId);
        answered.add(requestId);
        return send('Fetch.continueWithAuth', {
            requestId,
            authChallengeResponse: accept
                ? { response: 'ProvideCredentials', username: String(proxy.user), password: String(proxy.password) }
                : { response: 'CancelAuth' },
        });
    });
    await client.send('Fetch.enable', { handleAuthRequests: true });
}

// Messages end up in CI logs: drop the password and the query, which can hold a token.
function hideSecrets(message, url) {
    let safe = '[invalid URL]';
    let normalized = url;
    try {
        const { href, origin, pathname } = new URL(url);
        normalized = href;
        safe = origin + pathname;
    } catch {
        // keep the placeholder
    }
    // Functions, because replaceAll gives $& a special meaning in a string
    return message.replaceAll(url, () => safe).replaceAll(normalized, () => safe);
}

// Chrome repeats the `user:password@` of a page in the URL of its links and images: remove it from all the results.
function serializeWithoutCredentials(results) {
    let url;
    try {
        url = new URL(results.url);
    } catch {
        const safe = String(results.url).replace(/^(\w+:\/\/)?.*@/s, '$1');
        return JSON.stringify({ ...results, url: safe, pageInformations: { ...results.pageInformations, url: safe } });
    }
    if (!url.username && !url.password) return JSON.stringify(results);
    const credentials = `${url.username}${url.password && `:${url.password}`}@`;
    // The user may have typed the address in another form than Chrome's
    const pageInformations = { ...results.pageInformations, url: url.href };
    return JSON.stringify({ ...results, url: url.href, pageInformations }).replaceAll(`//${credentials}`, '//');
}

//Analyse a scenario
async function analyseScenario(browser, pageInformations, options, translator, pageLoadingLabel) {
    let scenarioResult = {};

    const TIMEOUT = options.timeout;
    const TAB_ID = options.tabId;
    const TRY_NB = options.tryNb || 1;
    const DEVICE = options.device || 'desktop';
    const PROXY = options.proxy;
    const WAIT_UNTIL = options.waitUntil || 'load';
    const LANGUAGE = options.language;

    let page;
    try {
        page = await browser.newPage();
        await preparePage(page, pageInformations.url, PROXY, options.headers);
        if (options.mobile) {
            await page.emulateNetworkConditions(PredefinedNetworkConditions['Slow 4G']);
        }

        await page.setViewport(sizes[DEVICE]);

        // disabling cache + service worker (SW would mask real network transfer size)
        await page.setCacheEnabled(false);
        try {
            const cdp = await page.target().createCDPSession();
            await cdp.send('Network.setBypassServiceWorker', { bypass: true });
        } catch (_e) {
            /* CDP unavailable — proceed without SW bypass */
        }

        // Execute actions on page (click, text, ...)
        let pages = await startActions(page, pageInformations, TIMEOUT, translator, pageLoadingLabel, WAIT_UNTIL);

        scenarioResult.pages = pages;
        scenarioResult.success = true;
    } catch (error) {
        console.error(hideSecrets(`Error while analyzing URL ${pageInformations.url} : ${error?.stack ?? error}`, pageInformations.url));
        scenarioResult.success = false;
    } finally {
        await page?.close().catch(() => {});
    }
    const date = new Date();
    scenarioResult.date = `${date.toLocaleDateString(LANGUAGE)} ${date.toLocaleTimeString(LANGUAGE)}`;
    scenarioResult.pageInformations = pageInformations;
    scenarioResult.tryNb = TRY_NB;
    scenarioResult.tabId = TAB_ID;
    scenarioResult.index = options.index;
    scenarioResult.url = pageInformations.url;

    return scenarioResult;
}

// The navigation to wait for. A selector or an XPath takes precedence.
function getNavigationWait({ waitForSelector, waitForXPath, waitForNavigation }) {
    return !waitForSelector && !waitForXPath && isValidWaitForNavigation(waitForNavigation) ? waitForNavigation : undefined;
}

// Listen for the navigation before the action that causes it: a fast page would load before we wait for it.
async function actThenWait(page, step, timeout, act) {
    const waitUntil = getNavigationWait(step);
    await Promise.all([waitUntil && page.waitForNavigation({ waitUntil, timeout }), act()]);
    await waitPageLoading(page, step, timeout);
}

async function waitPageLoading(page, pageInformations, TIMEOUT) {
    if (pageInformations.waitForSelector) {
        await page.locator(pageInformations.waitForSelector).setTimeout(TIMEOUT).wait();
    } else if (pageInformations.waitForXPath) {
        await page.locator(`::-p-xpath(${pageInformations.waitForXPath})`).setTimeout(TIMEOUT).wait();
    } else if (pageInformations.waitForTimeout && !getNavigationWait(pageInformations)) {
        await waitForTimeout(pageInformations.waitForTimeout);
    }
}

function waitForTimeout(milliseconds) {
    return new Promise((r) => setTimeout(r, milliseconds));
}

const VALID_WAIT_UNTIL = ['load', 'domcontentloaded', 'networkidle0', 'networkidle2'];

function isValidWaitForNavigation(waitUntilParam) {
    return VALID_WAIT_UNTIL.includes(waitUntilParam);
}

/**
 * Execute the scenario's configured actions on the given page.
 * @param {*} page Puppeteer page
 * @param {*} pageInformations scenario description (url, actions, ...)
 * @param {number} timeout action timeout in ms
 * @param {*} translator
 * @param {string} pageLoadingLabel
 */
async function startActions(page, pageInformations, timeout, translator, pageLoadingLabel, waitUntil = 'load') {
    const network = await recordNetwork(page);
    let jsErrors = [];
    page.on('pageerror', (error) => jsErrors.push(String(error?.message ?? error)));

    // Navigate to the URL then take the initial snapshot
    await doFirstAction(page, pageInformations, timeout, waitUntil);
    let actionResult = await doAnalysis(page, network, pageLoadingLabel, translator, jsErrors);

    let actionsResultsForAPage = [actionResult];
    let currentPage = {
        name: actionResult.name,
        landingUrl: page.url(), // after redirects
        bestPractices: actionResult.bestPractices,
        nbRequest: actionResult.nbRequest,
        responsesSize: actionResult.responsesSize,
        responsesSizeUncompress: actionResult.responsesSizeUncompress,
    };

    const pagesResults = [];
    const actions = pageInformations.actions || [];
    for (let index = 0; index < actions.length; index++) {
        const action = actions[index];
        const actionName = action.name || index + 1;

        // Wait before the action so greenIT measurement is not cancelled (default: 1000ms)
        const timeoutBefore = action.timeoutBefore > 0 ? action.timeoutBefore : 1000;
        await waitForTimeout(timeoutBefore);

        currentPage.url = page.url();

        if (action.pageChange) {
            // Save previous page analysis and reinitialise page state
            currentPage.actions = actionsResultsForAPage;
            pagesResults.push({ ...currentPage });

            actionsResultsForAPage = [];
            currentPage = {
                name: actionName,
                nbRequest: 0,
                responsesSize: 0,
                responsesSizeUncompress: 0,
            };

            // Clean up HAR history
            network.networkEvents = [];
            jsErrors = [];
        }

        try {
            await doAction(page, action, actionName, timeout);
        } finally {
            if (action.screenshot) {
                await takeScreenshot(page, action.screenshot);
            }
        }

        actionResult = await doAnalysis(page, network, actionName, translator, jsErrors);

        // Statistics of current page = statistics of last action (e.g. sum over all actions)
        currentPage.bestPractices = actionResult.bestPractices;
        currentPage.nbRequest = actionResult.nbRequest;
        currentPage.responsesSize = actionResult.responsesSize;
        currentPage.responsesSizeUncompress = actionResult.responsesSizeUncompress;

        actionsResultsForAPage.push(actionResult);
    }

    currentPage.url = page.url();
    currentPage.actions = actionsResultsForAPage;
    pagesResults.push(currentPage);

    await network.stop();

    return pagesResults;
}

// Longest wait for the images, scripts and styles of a page whose HTML has arrived
const LOAD_TIMEOUT_MS = 60000;

async function doFirstAction(page, pageInformations, timeout, defaultWaitUntil = 'load') {
    const waitUntil = getNavigationWait(pageInformations) || defaultWaitUntil;
    try {
        // A resource that never answers must not fail the audit: require the HTML, then wait for the rest
        const loaded = waitUntil === 'load' && new Promise((resolve) => page.once('load', () => resolve(true)));
        const response = await page.goto(pageInformations.url, {
            timeout,
            waitUntil: loaded ? 'domcontentloaded' : waitUntil,
        });
        // Chrome shows its own error page when the response has no body or the proxy refuses the password
        if (page.url().startsWith('chrome-error:')) {
            throw new Error(`No page to audit: HTTP ${response?.status()}`);
        }
        const limit = Math.min(timeout || LOAD_TIMEOUT_MS, LOAD_TIMEOUT_MS);
        if (loaded && !(await Promise.race([loaded, delay(limit, false, { ref: false })]))) {
            console.warn(
                hideSecrets(`${pageInformations.url} : still loading after ${limit / 1000} s, audited as is.`, pageInformations.url)
            );
        }
        await waitPageLoading(page, pageInformations, timeout);
    } finally {
        // Take screenshot even if the page fails to load
        if (pageInformations.screenshot) {
            await takeScreenshot(page, pageInformations.screenshot);
        }
    }
}

async function doAction(page, action, actionName, timeout) {
    if (!ACTION_TYPES.includes(action.type)) {
        console.log(`Unknown action for '${actionName}' : ${action.type}`);
        return;
    }
    await actThenWait(page, action, timeout, () => runAction(page, action));
}

const ACTION_TYPES = ['click', 'text', 'select', 'scroll', 'press'];

async function runAction(page, action) {
    switch (action.type) {
        case 'click':
            await page.click(action.element);
            break;
        case 'text':
            await page.type(action.element, String(action.content), { delay: 100 });
            break;
        case 'select':
            await page.select(action.element, ...action.values.map(String));
            break;
        case 'scroll':
            await scrollToBottom(page);
            break;
        case 'press':
            await page.keyboard.press(action.key);
            break;
    }
}

// CDP events that chrome-har turns into a HAR
const PAGE_EVENTS = [
    'Page.loadEventFired',
    'Page.domContentEventFired',
    'Page.frameStartedLoading',
    'Page.frameAttached',
    'Page.frameRequestedNavigation',
];
const NETWORK_EVENTS = [
    'Network.requestWillBeSent',
    'Network.requestServedFromCache',
    'Network.dataReceived',
    'Network.responseReceived',
    'Network.resourceChangedPriority',
    'Network.loadingFinished',
    'Network.loadingFailed',
];

async function recordNetwork(page) {
    const client = await page.createCDPSession();
    const recorder = { client, pageEvents: [], networkEvents: [], stop: () => client.detach() };
    for (const method of PAGE_EVENTS) client.on(method, (params) => recorder.pageEvents.push({ method, params }));
    // An iframe from another site runs in its own process and reports its requests on its own session.
    // It waits for us before it starts, so the recording misses none of them.
    const autoAttach = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'iframe' }] };
    const record = async (session) => {
        for (const method of NETWORK_EVENTS) session.on(method, (params) => recorder.networkEvents.push({ method, params }));
        session.on('sessionattached', (child) =>
            record(child)
                .catch(() => {})
                .then(() => child.send('Runtime.runIfWaitingForDebugger'))
                .catch(() => {})
        );
        await session.send('Network.enable');
        await session.send('Target.setAutoAttach', autoAttach);
    };
    await client.send('Page.enable');
    await record(client);
    return recorder;
}

const TEXT_RESOURCE_TYPES = ['Script', 'Stylesheet'];

// Read the source of the scripts, stylesheets and SVG images loaded by the main frame.
async function readResources(client, { frame, resources }) {
    const wanted = resources.filter(
        ({ url, type, mimeType }) =>
            url.startsWith('http') &&
            (TEXT_RESOURCE_TYPES.includes(type) || (type === 'Image' && mimeType === 'image/svg+xml'))
    );
    const contents = await Promise.all(
        wanted.map(async ({ url, type }) => {
            try {
                const { content, base64Encoded } = await client.send('Page.getResourceContent', { frameId: frame.id, url });
                return {
                    url,
                    type: type.toLowerCase(),
                    content: base64Encoded ? Buffer.from(content, 'base64').toString('utf8') : content,
                };
            } catch {
                return null; // the browser no longer holds this resource
            }
        })
    );
    return contents.filter(Boolean);
}

// Add the real size in pixels to the HAR entry of each bitmap image, CSS backgrounds and srcset included.
async function addImageSizes(client, { frame, resources, childFrames = [] }, entries) {
    await Promise.all(
        resources
            .filter(({ url, type }) => type === 'Image' && url.startsWith('http'))
            .map(async ({ url }) => {
                // The rule accepts any image under 10 KB
                const found = entries.filter((e) => e.request.url === url && e.response?.content.size >= 10000);
                if (found.length === 0) return;
                try {
                    const { content } = await client.send('Page.getResourceContent', { frameId: frame.id, url });
                    const dimensions = imageSize(Buffer.from(content, 'base64'));
                    for (const entry of found) entry.dimensions = dimensions;
                } catch {
                    // the browser no longer holds this image
                }
            })
    );
    for (const child of childFrames) await addImageSizes(client, child, entries);
}

async function doAnalysis(page, network, name, translator, jsErrors = []) {
    // This answer comes after the events already sent on the same session, so the HAR misses none of them
    const { client } = network;
    const { frameTree } = await client.send('Page.getResourceTree');
    const harObj = harFromMessages(network.pageEvents.concat(network.networkEvents));
    const resources = await readResources(client, frameTree);
    await addImageSizes(client, frameTree, harObj.log.entries);

    // Page scripts cannot read or alter what runs in Puppeteer's isolated world
    const realm = page.mainFrame().isolatedRealm();
    await injectChromeObject(realm, translator);

    // DevTools evaluation runs the trusted audit without disabling the page's CSP.
    // A fresh function scope also allows repeated audits on the same document.
    if (!runBrowserAudit) {
        const bundle = fs.readFileSync(path.join(__dirname, '../dist/nrBundle.js'), 'utf8');
        runBrowserAudit = new Function('harData', 'resourceData', 'jsErrorData', `${bundle}
            har = harData;
            resources = resourceData;
            jsErrors = jsErrorData;
            return launchAnalyse();
        `);
    }
    const result = await realm.evaluate(runBrowserAudit, harObj.log, resources, jsErrors);
    if (name) {
        result.name = name;
    }

    return result;
}

async function injectChromeObject(realm, translator) {
    // Replace chrome.i18n.getMessage by a custom implementation using the translator catalog
    await realm.evaluate(
        (language_array) =>
            (chrome = {
                i18n: {
                    getMessage: function (message, parameters = []) {
                        return language_array[message].replace(/%s/g, function () {
                            // parameters can be a single string or an array
                            return Array.isArray(parameters) ? parameters.shift() : parameters;
                        });
                    },
                },
            }),
        translator.getCatalog()
    );
}

async function scrollToBottom(page) {
    await page.evaluate(async () => {
        await new Promise((resolve) => {
            const distance = 400;
            const timeoutBetweenScroll = 1500;
            let totalHeight = 0;
            const timer = setInterval(() => {
                const scrollHeight = document.body.scrollHeight;
                window.scrollBy(0, distance);
                totalHeight += distance;
                if (totalHeight >= scrollHeight) {
                    clearInterval(timer);
                    resolve();
                }
            }, timeoutBetweenScroll);
        });
    });
}

async function takeScreenshot(page, screenshotPath) {
    const folder = path.dirname(screenshotPath);
    if (!fs.existsSync(folder)) {
        fs.mkdirSync(folder, { recursive: true });
    }
    if (fs.existsSync(screenshotPath)) {
        fs.unlinkSync(screenshotPath);
    }
    await page.screenshot({ path: screenshotPath });
}

// Longest wait for the login form to disappear, after the wait chosen by the user
const LOGIN_TIMEOUT_MS = 10000;

async function isLoginFormVisible(page, { fields, loginButtonSelector }) {
    try {
        for (const selector of [loginButtonSelector, ...fields.map((field) => field.selector)]) {
            const element = await page.$(selector);
            if (!(await element?.isVisible())) return false;
        }
        return true;
    } catch {
        return true; // the page is changing: look again
    }
}

async function login(browser, loginInformations, options, proxy) {
    // Reuse the tab opened by the browser
    const page = (await browser.pages())[0];
    await preparePage(page, loginInformations.url, proxy);

    // Servers set the session cookie once: keep it for the cookie check of the server audit
    const loginCookies = new Map();
    options.loginCookies = loginCookies;
    page.on('response', (response) => {
        const lines = response.headers()['set-cookie']?.split('\n') || [];
        lines.forEach((line) => loginCookies.set(line.split('=')[0], { url: response.url(), line }));
    });

    await page.goto(loginInformations.url);
    await page.waitForSelector(loginInformations.loginButtonSelector);

    // Simulate a user waiting before typing login/password
    await waitForTimeout(1000);
    for (const field of loginInformations.fields) {
        await page.type(field.selector, String(field.value));
        await waitForTimeout(500);
    }
    // Simulate a user waiting before clicking the button
    await waitForTimeout(1000);
    await actThenWait(page, loginInformations, options.timeout, async () => {
        await page.click(loginInformations.loginButtonSelector);
        if (loginInformations.screenshot) {
            await takeScreenshot(page, loginInformations.screenshot);
        }
    });

    // Without this check, the audit would report the public pages as the private ones
    const deadline = Date.now() + Math.min(options.timeout || LOGIN_TIMEOUT_MS, LOGIN_TIMEOUT_MS);
    while (await isLoginFormVisible(page, loginInformations)) {
        if (Date.now() > deadline) {
            throw new Error('Login failed: the form is still displayed. Check the login file, or raise waitForTimeout for a slow site.');
        }
        await waitForTimeout(250);
    }
}

// Scores of the last action, repeated on its page and on the whole scenario.
const SCORE_FIELDS = [
    'sustainabilityScore',
    'sustainabilityGrade',
    'scoreByCategory',
    'co2PerVisit',
    'co2Per1M',
    'waterPer1M',
    'energyPer1M',
    'waterClPerVisit',
    'energyWhPerVisit',
    'ecoIndex',
    'ecoIndexGrade',
    'ecoIndexCo2PerVisit',
    'ecoIndexWaterClPerVisit',
    'ecoIndexCo2Per1M',
    'ecoIndexWaterPer1M',
    'syntheticScore',
    'syntheticGrade',
    'syntheticConfidence',
    'syntheticRationale',
    'syntheticComponents',
    'recommendations',
    'co2Country',
    'co2GridIntensity',
    'co2GreenHosting',
    'co2Breakdown',
    'co2Model',
    'co2Methodology',
    'co2MethodologyLabel',
    'co2FirstVisit',
    'co2CacheWeighted',
    'co2TransferredKb',
    'co2DeviceCountry',
    'co2DcCountry',
    'co2DcSource',
    'co2NetworkCountry',
    'co2GridIntensityDevice',
    'co2GridIntensityDc',
    'co2GridIntensityNetwork',
    'socialScore',
    'socialGrade',
    'a11ySummary',
    'a11yIssues',
];

function copyScores(from, to) {
    for (const field of SCORE_FIELDS) to[field] = from[field];
}

// What the server probe needs to see the same page as the browser.
async function getSession(browser, results, auditedUrl, options, headers) {
    const session = { headers: isSameSite(auditedUrl, results.pageInformations.url) ? { ...headers } : {} };
    if (options.login) {
        const [tab] = await browser.pages();
        const cookies = await tab.cookies(auditedUrl);
        if (cookies.length) session.headers.Cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
        session.setCookies = [...options.loginCookies.values()]
            .filter(({ url }) => isSameSite(auditedUrl, url))
            .map(({ line }) => line);
    }
    return session;
}

async function enrichResultsWithScoring(browser, results, options = {}, proxy, headers) {
    if (!results.success) return;
    const deviceCountry = (options.country || 'FRA').toUpperCase();

    const auditedUrl = results.pages[0].landingUrl;
    const { host } = new URL(auditedUrl);
    const cache = options.siteCache || new Map();
    const greenHostingResult = await once(cache, `green ${host}`, () => checkGreenHosting(host));

    let serverAuditResult = null;
    // The probes connect directly: behind a proxy they would measure the local network, not the site.
    if (!proxy?.server) {
        try {
            serverAuditResult = await auditServer(
                auditedUrl,
                await getSession(browser, results, auditedUrl, options, headers),
                cache
            );
        } catch (e) {
            serverAuditResult = null;
        }
    }
    let dcDetect = null;
    if (options.dc_country) {
        dcDetect = { iso3: options.dc_country.toUpperCase(), source: 'cli-flag' };
    } else if (serverAuditResult && serverAuditResult.raw) {
        try {
            const ips = [
                ...((serverAuditResult.raw.dnsInfo && serverAuditResult.raw.dnsInfo.a) || []),
                ...((serverAuditResult.raw.dnsInfo && serverAuditResult.raw.dnsInfo.aaaa) || []),
            ];
            // In an array, so that an unknown country is kept too
            [dcDetect] = await once(cache, `country ${host}`, async () => [
                await detectDatacenterCountry({ headers: serverAuditResult.raw.headers || {}, ips }),
            ]);
        } catch (_e) {
            dcDetect = null;
        }
    }
    const dcCountry = (dcDetect && dcDetect.iso3) || deviceCountry;
    const dcSource = (dcDetect && dcDetect.source) || 'fallback-device';
    const securityScoring = computeSecurityScore(serverAuditResult && serverAuditResult.security);
    const serverScoring = computeServerScore(serverAuditResult && serverAuditResult.server);
    results.security = serverAuditResult ? serverAuditResult.security : null;
    results.server = serverAuditResult ? serverAuditResult.server : null;
    results.securityScore = securityScoring.score;
    results.securityGrade = securityScoring.grade;
    results.securitySummary = securityScoring.summary;
    results.securityIssues = securityScoring.issues;
    results.serverScore = serverScoring.score;
    results.serverGrade = serverScoring.grade;
    results.serverSummary = serverScoring.summary;
    results.serverIssues = serverScoring.issues;

    results.pages.forEach((page) => {
        page.actions.forEach((action) => {
            if (!action.bestPractices) return;

            action.bestPractices.GreenHosting = greenHostingResult;
            const isGreen = greenHostingResult.complianceLevel === 'A';
            const co2 = computeCo2(action.responsesSize || 0, isGreen, {
                deviceCountry,
                dcCountry,
                deviceGco2: typeof options.grid_device_gco2 === 'number' ? options.grid_device_gco2 : undefined,
                dcGco2: typeof options.grid_dc_gco2 === 'number' ? options.grid_dc_gco2 : undefined,
                networkGco2: typeof options.grid_network_gco2 === 'number' ? options.grid_network_gco2 : undefined,
                methodology: options.methodology || 'negaoctet',
            });
            action.bestPractices.Co2PerVisit = co2.result;
            action.co2PerVisit = co2.value;
            action.co2ScoredGrams = co2.scoredGrams;
            action.co2FirstVisit = co2.firstVisitGrams;
            action.co2CacheWeighted = co2.cacheWeightedGrams;
            action.co2TransferredKb = co2.transferredKb;
            action.co2Country = co2.country;
            action.co2DeviceCountry = co2.deviceCountry;
            action.co2DcCountry = co2.dcCountry;
            action.co2DcSource = dcSource;
            action.co2NetworkCountry = co2.networkCountry;
            action.co2GridIntensityDevice = co2.gridIntensityDevice;
            action.co2GridIntensityDc = co2.gridIntensityDc;
            action.co2GridIntensityNetwork = co2.gridIntensityNetwork;
            action.co2GridIntensity = co2.gridIntensity;
            action.co2GreenHosting = co2.greenHosting;
            action.co2Breakdown = co2.breakdown;
            action.co2Model = co2.model;
            action.co2Methodology = co2.methodology;
            action.co2MethodologyLabel = co2.methodologyLabel;
            action.co2Per1M = co2.co2Per1M;
            action.waterPer1M = co2.waterPer1M;
            action.energyPer1M = co2.energyPer1M;
            action.waterPerVisit = co2.waterPerVisit;
            action.waterClPerVisit = co2.waterClPerVisit;
            action.energyWhPerVisit = co2.energyWhPerVisit;

            const ecoIdx = computeEcoIndexImpact(action.domSize, action.nbRequest, action.responsesSize);
            action.ecoIndex = ecoIdx.ecoIndex;
            action.ecoIndexGrade = ecoIdx.ecoIndexGrade;
            action.ecoIndexCo2PerVisit = ecoIdx.co2PerVisit;
            action.ecoIndexWaterClPerVisit = ecoIdx.waterClPerVisit;
            action.ecoIndexCo2Per1M = ecoIdx.co2Per1M;
            action.ecoIndexWaterPer1M = ecoIdx.waterPer1M;

            const synthetic = computeSynthetic(ecoIdx, co2);
            action.syntheticScore = synthetic.score;
            action.syntheticGrade = synthetic.grade;
            action.syntheticConfidence = synthetic.confidence;
            action.syntheticRationale = synthetic.rationale;
            action.syntheticComponents = synthetic.components;
            action.recommendations = buildRecommendations(action, ecoIdx, co2, synthetic);

            const scoring = computeScore(action.bestPractices);
            action.sustainabilityScore = scoring.score;
            action.sustainabilityGrade = scoring.grade;
            action.scoreByCategory = scoring.byCategory;

            const social = computeSocialScore(action.a11y);
            action.socialScore = social.score;
            action.socialGrade = social.grade;
            action.a11ySummary = social.summary;
            action.a11yIssues = social.issues;
        });

        const lastAction = page.actions[page.actions.length - 1];
        copyScores(lastAction, page);
    });

    copyScores(results.pages[results.pages.length - 1], results);
}

async function createJsonReports(browser, pagesInformations, options, proxy, headers, translator) {
    const TIMEOUT = options.timeout;
    const MAX_TAB = options.max_tab;
    const RETRY = options.retry;
    const DEVICE = options.device;
    const LANGUAGE = options.language;
    const WAIT_UNTIL = options.wait_until || 'load';

    const progressBar = createProgressBar(options, pagesInformations.length + 2, 'Analysing', 'Analysing ...');
    const asyncFunctions = [];
    const reports = [];
    const writeList = [];
    let results;
    let resultId = 1;
    let index = 0;

    // `convert` tracks, for each original tab id, its current position in the shrinking asyncFunctions array
    const convert = [];
    for (let i = 0; i < MAX_TAB; i++) {
        convert[i] = i;
    }

    // One directory per run, so that parallel runs do not delete each other's data
    const resultsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-analysis-'));
    options.resultsDirectory = resultsDirectory;
    options.siteCache = new Map();

    const pageLoadingLabel = translator.translate('pageLoading');

    const scheduleScenario = (scenarioIndex, tabId, extra = {}) =>
        analyseScenario(
            browser,
            pagesInformations[scenarioIndex],
            {
                device: DEVICE,
                timeout: TIMEOUT,
                tabId,
                proxy,
                headers,
                index: scenarioIndex,
                language: LANGUAGE,
                waitUntil: WAIT_UNTIL,
                mobile: options.mobile,
                ...extra,
            },
            translator,
            pageLoadingLabel
        );

    // Start up to MAX_TAB concurrent analyses
    for (let i = 0; i < MAX_TAB && index < pagesInformations.length; i++) {
        asyncFunctions.push(scheduleScenario(index, i));
        index++;
    }

    while (asyncFunctions.length > 0) {
        results = await Promise.race(asyncFunctions);
        if (!results.success && results.tryNb <= RETRY) {
            // Retry: keep the same tab slot (convert is needed, the array is shrinking)
            asyncFunctions.splice(
                convert[results.tabId],
                1,
                scheduleScenario(results.index, results.tabId, { tryNb: results.tryNb + 1 })
            );
            continue;
        }

        await enrichResultsWithScoring(browser, results, options, proxy, headers);

        const filePath = path.join(resultsDirectory, `${resultId}.json`);
        writeList.push(fs.promises.writeFile(filePath, serializeWithoutCredentials(results)));
        reports.push({ name: `${resultId}`, path: filePath });
        if (progressBar) {
            progressBar.tick();
        } else {
            console.log(`${resultId}/${pagesInformations.length}`);
        }
        resultId++;

        if (index === pagesInformations.length) {
            // No more work: drop the finished slot and shift the mapping
            asyncFunctions.splice(convert[results.tabId], 1);
            for (let i = results.tabId + 1; i < convert.length; i++) {
                convert[i] = convert[i] - 1;
            }
        } else {
            // Reuse the slot for the next scenario (array is still full size here, no convert needed)
            asyncFunctions.splice(results.tabId, 1, scheduleScenario(index, results.tabId));
            index++;
        }
    }

    await Promise.all(writeList);
    if (progressBar) {
        progressBar.tick();
    } else {
        console.log('Analyse done');
    }
    return reports;
}

module.exports = {
    createJsonReports,
    isSameSite,
    login,
    preparePage,
};
