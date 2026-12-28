const fs = require('fs');
const os = require('os');
const path = require('path');
const YAML = require('yaml');
const puppeteer = require('puppeteer');
const { createJsonReports, isSameSite, login, preparePage } = require('../cli-core/analysis.js');
const { toCountryCode } = require('../cli-core/geoLookup.js');
const { create_global_report } = require('../cli-core/reportGlobal.js');
const { create_XLSX_report } = require('../cli-core/reportExcel.js');
const { create_html_report } = require('../cli-core/reportHtml.js');
const { write: writeToInflux } = require('../cli-core/influxdb');
const { translator } = require('../cli-core/translator.js');

function datePrefix(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function slugifyHost(host) {
    return String(host).toLowerCase().replace(/[^a-z0-9.-]/g, '-').replace(/-+/g, '-');
}

function parseYamlFile(filepath, optionLabel) {
    try {
        const content = YAML.parse(fs.readFileSync(filepath).toString());
        if (content !== null) return content;
    } catch (error) {
        if (error.code === 'ENOENT') throw ` ${optionLabel} : file "${filepath}" not found.`;
        throw ` ${optionLabel} : "${filepath}" is not a valid YAML file: ${error.code} at ${JSON.stringify(error.linePos)}.`;
    }
    throw ` ${optionLabel} : file "${filepath}" is empty.`;
}

// A # inside a URL is not a comment: it can be a route (#/cart)
function parseFlatUrlFile(filepath) {
    const raw = fs.readFileSync(filepath, 'utf-8');
    const urls = raw
        .split(/\r?\n/)
        .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
        .filter((line) => line.length > 0);
    if (urls.length === 0) {
        throw `url_input_file : "${filepath}" ne contient aucune URL.`;
    }
    return urls.map((url) => ({ url }));
}

function readUrlInputFile(filepath) {
    const ext = path.extname(filepath).toLowerCase();
    if (ext === '.txt' || ext === '.list' || ext === '') {
        return parseFlatUrlFile(filepath);
    }
    const pages = parseYamlFile(filepath, 'url_input_file');
    if (!Array.isArray(pages) || !pages.length || pages.some((page) => typeof page?.url !== 'string')) {
        throw `url_input_file : "${filepath}" must be a list where each page has a url.`;
    }
    return pages;
}

// shortcut: recognises French and English names only, add a list to the login file if a site uses others
const UNSAFE_LINK = /(?<!\p{L})(log[-_ ]?(out|off)|sign[-_ ]?(out|off)|(se )?d[ée]connecter|d[ée]connexion|delete|remove|supprimer|suppression|unsubscribe|d[ée]sinscri(re|ption))(?!\p{L})/iu;

// Read the links of a page that stay on its own site, after redirects.
async function extractInternalLinks(browser, url, proxy, headers, onLeave) {
    const page = await browser.newPage();
    try {
        await preparePage(page, url, proxy, headers);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        if (!isSameSite(page.url(), url)) {
            onLeave?.(new URL(page.url()).origin);
            return [];
        }
        return await page.evaluate(() =>
            [...document.querySelectorAll('a[href]')]
                .filter((a) => a.origin === location.origin)
                .map((a) => ({
                    // An anchor is the same page, except #/ and #! which are routes
                    url: /#[!/]/.test(a.href) ? a.href : a.href.split('#')[0],
                    label: [a, ...a.querySelectorAll('[aria-label], [title], [alt]')]
                        .flatMap((el) => [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('alt')])
                        .concat(a.textContent)
                        .join(' '),
                }))
        );
    } catch {
        return [];
    } finally {
        await page.close();
    }
}

async function crawlUrls(browser, startUrl, maxDepth, maxPages, proxy, headers, signedIn = false) {
    // Opening these links with a session would end it or change data
    const isUnsafe = ({ url, label }) => {
        let address;
        try {
            address = decodeURIComponent(url.slice(new URL(url).origin.length));
        } catch {
            return true; // unreadable address: do not take the risk
        }
        // doLogout reads as do-Logout
        address = address.replace(/(\p{Ll})(\p{Lu})/gu, '$1-$2');
        return UNSAFE_LINK.test(`${address} ${label}`.normalize('NFC'));
    };
    const skipped = new Set();
    const visited = new Set();
    const queue = [{ url: new URL(startUrl).href, depth: 0 }];
    const result = [];
    let redirectedTo;

    while (queue.length > 0 && result.length < maxPages) {
        const { url, depth } = queue.shift();
        if (visited.has(url)) continue;
        visited.add(url);
        result.push({ url });

        if (depth < maxDepth && result.length < maxPages) {
            const links = await extractInternalLinks(browser, url, proxy, headers, (origin) => {
                if (depth === 0) redirectedTo = origin;
            });
            for (const link of links) {
                // The page can move to another site while we read it: our headers must not follow
                if (!isSameSite(link.url, startUrl)) continue;
                if (signedIn && isUnsafe(link)) {
                    const { pathname, hash } = new URL(link.url);
                    skipped.add(pathname + hash.split(/[?&=]/)[0]); // the rest can hold a token
                }
                else if (!visited.has(link.url)) queue.push({ url: link.url, depth: depth + 1 });
            }
        }
    }

    console.log(`Crawl terminé : ${result.length} page(s) trouvée(s).`);
    // Not followed on purpose: our headers must not reach another site
    if (redirectedTo) console.warn(`L'adresse de départ redirige vers un autre site : ses liens n'ont pas été suivis. Pour l'auditer en entier, relancez avec --url ${redirectedTo}/`);
    if (skipped.size) console.log(`Liens de déconnexion ou de suppression ignorés : ${[...skipped].join(', ')}`);
    return result;
}

const ACTIONS_WITHOUT_DATA = ['click', 'scroll'];

// A fake certificate would let an attacker read what we send: login, headers, URL password, typed text.
function maySendSecrets(options, pages) {
    if (options.login || options.headers) return true;
    return pages.some(({ url, actions }) => {
        try {
            const { username, password } = new URL(url);
            return Boolean(username || password) || (actions || []).some(({ type }) => !ACTIONS_WITHOUT_DATA.includes(type));
        } catch {
            return true;
        }
    });
}

// Node's own error would print the URL, and the password in it
function parseUrl(url) {
    try {
        return new URL(url);
    } catch {
        throw 'Invalid URL. Encode the special characters of a password: # becomes %23, / becomes %2F.';
    }
}

async function analyse_core(options) {
    // Resolve output file (--output overrides the positional argument)
    if (options.output) {
        options.report_output_file = options.output;
    }

    if (options.recursive && !options.url) {
        throw '--recursive nécessite --url pour définir le point de départ du crawl.';
    }

    if (options.country) options.country = toCountryCode(options.country, '--country');
    if (options.dc_country) options.dc_country = toCountryCode(options.dc_country, '--dc_country');

    // Determine the list of pages to analyse
    let pagesInformations;
    if (options.url) {
        const startUrl = parseUrl(options.url);
        if (!options.output) {
            const hostname = startUrl.hostname.replace(/^www\./, '');
            const ext = options.format === 'xlsx' ? 'xlsx' : 'html';
            options.report_output_file = path.join(os.homedir(), 'Downloads', `${datePrefix()}_${slugifyHost(hostname)}.${ext}`);
        }
        if (!options.format) {
            options.format = (options.output && getReportFormat(undefined, options.output)) || 'html';
        }
        pagesInformations = [{ url: options.url }];
    } else {
        const URL_INPUT_FILE = path.resolve(options.url_input_file);
        pagesInformations = readUrlInputFile(URL_INPUT_FILE);

        // Default output: resultat/<date>_<host>_index.html at repo root when using flat .txt list
        if (!options.output && (options.url_input_file.endsWith('.txt') || options.url_input_file.endsWith('.list'))) {
            const repoRoot = path.resolve(__dirname, '..');
            const dir = path.join(repoRoot, 'resultat');
            const firstHost = parseUrl(pagesInformations[0].url).hostname.replace(/^www\./, '');
            const prefix = `${datePrefix()}_${slugifyHost(firstHost)}`;
            options.reportPrefix = prefix;
            options.report_output_file = path.join(dir, listReportFileName(prefix, options.format));
            if (!options.format) options.format = 'html';
        }
    }

    const browserArgs = [
        '--no-sandbox', // required to run in Docker
        '--disable-setuid-sandbox', // known security trade-off
    ];

    // Proxy configuration
    let proxy = {};
    if (options.proxy) {
        proxy = readProxy(options.proxy);
        browserArgs.push(`--proxy-server=${proxy.server}`);
        if (proxy.bypass) {
            browserArgs.push(`--proxy-bypass-list=${proxy.bypass}`);
        }
    }

    const headers = options.headers ? readHeaders(options.headers) : undefined;

    const reportFormat = getReportFormat(options.format, options.report_output_file);
    if (!reportFormat) {
        throw 'Format not supported. Use --format option or report file extension to define a supported extension.';
    }

    // Before the audit, so that a wrong path does not waste it
    if (reportFormat !== 'influxdb') fs.mkdirSync(path.dirname(path.resolve(options.report_output_file)), { recursive: true });

    const browser = await puppeteer.launch({
        headless: options.headless !== false,
        args: browserArgs,
        // Keep GPU horsepower in headless mode
        ignoreDefaultArgs: ['--disable-gpu'],
        acceptInsecureCerts: !maySendSecrets(options, pagesInformations),
    });

    translator.setLocale(options.language);

    let reports;
    try {
        if (options.login) {
            const LOGIN_YAML_FILE = path.resolve(options.login);
            const loginInfos = parseYamlFile(LOGIN_YAML_FILE, '--login');
            await login(browser, loginInfos, options, proxy);
        }
        if (options.recursive) {
            pagesInformations = await crawlUrls(browser, options.url, options.depth, options.max_pages, proxy, headers, Boolean(options.login));
        }
        reports = await createJsonReports(browser, pagesInformations, options, proxy, headers, translator);
    } finally {
        await browser.close();
        // A process started by Chrome can outlive it and hold these pipes: Node would wait for it
        for (const stream of browser.process()?.stdio ?? []) stream?.destroy();
    }

    const reportObj = await create_global_report(reports, { ...options, proxy }, translator);
    const { errors, nbScenarios } = JSON.parse(fs.readFileSync(reportObj.globalReport.path, 'utf8'));
    if (errors.length === nbScenarios) process.exitCode = 1; // no page could be audited
    switch (reportFormat) {
        case 'influxdbhtml':
            await create_html_report(reportObj, options, translator, true);
            await writeToInflux(reports, options);
            break;
        case 'html':
            await create_html_report(reportObj, options, translator, false);
            break;
        case 'influxdb':
            await writeToInflux(reports, options);
            break;
        default:
            await create_XLSX_report(reportObj, options, translator);
    }
}

function readProxy(proxyFile) {
    const PROXY_FILE = path.resolve(proxyFile);
    const proxy = parseYamlFile(PROXY_FILE, 'proxy_config_file');
    if (!proxy.server || !proxy.user || !proxy.password) {
        throw `proxy_config_file : Bad format "${PROXY_FILE}". Expected server, user and password.`;
    }
    return proxy;
}

function readHeaders(headersFile) {
    return parseYamlFile(path.resolve(headersFile), '--headers');
}

// Default report file name for a flat URL list (.txt / .list). The HTML report
// is an index page with one file per scenario; the Excel report is one file.
function listReportFileName(prefix, format) {
    return format && format.toLowerCase() === 'xlsx' ? `${prefix}.xlsx` : `${prefix}_index.html`;
}

const SUPPORTED_FORMATS = ['xlsx', 'html', 'influxdb', 'influxdbhtml'];

function getReportFormat(format, filename) {
    if (format && SUPPORTED_FORMATS.includes(format.toLowerCase())) {
        return format.toLowerCase();
    }

    // Fall back to the output file extension
    const filenameLC = filename.toLowerCase();
    const extensionFormat = SUPPORTED_FORMATS.find((f) => filenameLC.endsWith(`.${f}`));
    if (extensionFormat) {
        console.log(`No output format specified, defaulting to ${extensionFormat} based on output file name.`);
    }
    return extensionFormat;
}

function analyse(options) {
    analyse_core(options)
        .catch((e) => {
            console.error('ERROR : \n', e);
            process.exitCode = 1;
        })
        .finally(() => {
            if (options.resultsDirectory) fs.rmSync(options.resultsDirectory, { recursive: true, force: true });
        });
}

module.exports = analyse;
module.exports.listReportFileName = listReportFileName;
module.exports.crawlUrls = crawlUrls;
module.exports.parseFlatUrlFile = parseFlatUrlFile;
