const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { spawn, spawnSync } = require('node:child_process');
const { computeSynthetic } = require('../cli-core/synthetic');
const { computeCo2 } = require('../cli-core/co2Client');
const { computeSecurityScore } = require('../cli-core/auditScoring');
const { create_XLSX_report } = require('../cli-core/reportExcel');
const { translator } = require('../cli-core/translator');
const influx = require('../cli-core/influxdb');
const root = path.resolve(__dirname, '..');

const listen = (handler) =>
    new Promise((resolve) => {
        const server = http.createServer(handler);
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
const tempDir = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
};
const nr = (args, env = {}) =>
    new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(root, 'nr'), ...args], { env: { ...process.env, ...env } });
        let output = '';
        child.stdout.on('data', (d) => (output += d));
        child.stderr.on('data', (d) => (output += d));
        child.on('close', (code) => resolve({ code, output }));
    });

test('a real audit reads external files, scores defaults and keeps headers on the audited site', async (t) => {
    const dir = tempDir(t);
    const source = 'function a() {\n  var x = 1;\n\n  return x;\n}\n'.repeat(50);
    const styles = '.a {\n  color: red;\n}\n@font-face {\n font-family: Z;\n src: url(z.woff2);\n}\n'.repeat(20);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9">${'\n    <g></g>'.repeat(200)}</svg>`;
    const jpeg = fs.readFileSync(path.join(root, 'tests/fixtures/heavy.jpeg'));
    const seen = { site: new Set(), thirdParty: [] };
    const thirdParty = await listen((req, res) => {
        seen.thirdParty.push(req.headers['x-token']);
        if (req.url === '/frame.html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<img src="/in-frame.gif">');
        res.end();
    });
    const site = await listen((req, res) => {
        if (req.headers['x-token']) seen.site.add(req.url);
        const files = { '/a.js': ['text/javascript', source], '/a.css': ['text/css', styles], '/a.svg': ['image/svg+xml', svg] };
        if (req.url === '/hop') return res.writeHead(302, { location: `http://localhost:${thirdParty.address().port}/hop.gif` }).end();
        if (req.url === '/start') return res.writeHead(302, { location: '/' }).end();
        // Slow on purpose: without --wait_until the audit would run before the image arrives
        if (req.url === '/a.jpg') return setTimeout(() => res.writeHead(200, { 'content-type': 'image/jpeg' }).end(jpeg), 1500);
        if (files[req.url]) return res.writeHead(200, { 'content-type': files[req.url][0] }).end(files[req.url][1]);
        res.writeHead(200, { 'content-type': 'text/html', 'x-content-type-options': 'nosniff' });
        res.end(`<!doctype html><title>Page</title><link rel="stylesheet" href="/a.css"><a href="#x">x</a><a href="#y">y</a>
            <img src="/a.svg"><img src="/a.jpg"><img src="/hop"><img src="http://localhost:${thirdParty.address().port}/t.gif">
            <iframe src="http://localhost:${thirdParty.address().port}/frame.html"></iframe>
            <script>var ok = 1;</script><script src="/a.js"></script>`);
    });
    t.after(() => { site.close(); thirdParty.close(); });

    const headers = path.join(dir, 'headers.yml');
    fs.writeFileSync(headers, 'x-token: secret\n');
    // Keep the raw results: the command deletes its temporary directory on exit.
    const keep = path.join(dir, 'keep.js');
    fs.writeFileSync(keep, `const fs = require('fs'); const rm = fs.rmSync;
        fs.rmSync = (p, o) => { if (String(p).includes('nr-analysis-')) fs.cpSync(p, ${JSON.stringify(path.join(dir, 'raw'))}, { recursive: true }); rm(p, o); };`);
    const report = path.join(dir, 'report.html');
    const { code, output } = await nr(
        ['analyse', '--url', `http://127.0.0.1:${site.address().port}/start`, '--output', report, '--headers', headers, '--ci', '--wait_until', 'networkidle0', '--recursive'],
        { NODE_OPTIONS: `--require ${keep}`, ...(process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }) }
    );
    assert.equal(code, 0, output);
    assert.ok(fs.existsSync(path.join(dir, 'report_0.html')), 'the detail page is named after the report');

    const result = JSON.parse(fs.readFileSync(path.join(dir, 'raw/1.json'), 'utf8'));
    const rules = result.pages[0].bestPractices;
    const levels = Object.fromEntries(Object.entries(rules).map(([id, r]) => [id, r.complianceLevel]));
    assert.ok(Object.values(levels).every(Boolean), 'every rule has a level');
    assert.equal(levels.EmptySrcTag, 'A');
    assert.equal(levels.PrintStyleSheet, 'C');
    assert.equal(levels.JsValidate, 'A');
    for (const id of ['MinifiedJs', 'MinifiedCss', 'FontSubsetting', 'OptimizeBitmapImages']) assert.equal(levels[id], 'C', id);
    assert.equal(levels.OptimizeSvg, 'B');
    assert.equal(result.security.XContentTypeOptions.complianceLevel, 'A', 'the server audit follows the redirect');

    const requested = result.pages[0].actions[0].entries.map((entry) => entry.request.url);
    assert.ok(requested.some((url) => url.endsWith('/in-frame.gif')), 'requests made inside a frame of another site are counted');

    assert.ok(seen.site.has('/') && seen.site.has('/a.js'));
    assert.ok(seen.thirdParty.length > 1, 'direct and redirected requests');
    assert.ok(seen.thirdParty.every((token) => token === undefined), 'no token for third parties');
    // The start URL and its redirect target; the two anchors add nothing.
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'raw/globalReport.json'), 'utf8')).nbScenarios, 2);
});

test('a JavaScript error reported by Chrome fails JsValidate', async (t) => {
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    const site = await listen((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><script>var = 1;</script>'));
    t.after(() => site.close());
    const { createJsonReports } = require('../cli-core/analysis');
    const options = { timeout: 20000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true };
    // A proxy setting disables the direct server probes.
    const [report] = await createJsonReports(browser, [{ url: `http://127.0.0.1:${site.address().port}/` }], options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    const result = JSON.parse(fs.readFileSync(report.path, 'utf8'));
    assert.equal(result.pages[0].bestPractices.JsValidate.complianceLevel, 'C');
    assert.equal(result.securityScore, null);
    assert.equal((await browser.pages()).length, 1, 'the audit tab is closed');
});

test('the server probe uses the login session and still checks its cookie', async (t) => {
    const dir = tempDir(t);
    const probes = [];
    const site = await listen((req, res) => {
        if (req.headers['user-agent'].includes('server audit')) probes.push([req.url, req.headers.cookie, req.headers['x-token']]);
        if (req.method === 'POST') return res.writeHead(302, { location: '/home', 'set-cookie': 'sid=ok; Path=/' }).end();
        if (req.url === '/private' && req.headers.cookie !== 'sid=ok') return res.writeHead(302, { location: '/login' }).end();
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<title>Page</title>${req.url === '/login' ? '<form method="post"><input id="u" name="u"><button id="go">ok</button></form>' : ''}`);
    });
    t.after(() => site.close());
    const base = `http://127.0.0.1:${site.address().port}`;
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    const { createJsonReports, login } = require('../cli-core/analysis');
    const options = { timeout: 20000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true, login: 'login.yml' };
    await login(browser, { url: `${base}/login`, loginButtonSelector: '#go', fields: [{ selector: '#u', value: 'bob' }], waitForTimeout: 1000 }, options);
    const [report] = await createJsonReports(browser, [{ url: `${base}/private` }], options, {}, { 'x-token': 'secret' }, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    const raw = fs.readFileSync(report.path, 'utf8');
    const result = JSON.parse(raw);
    assert.deepEqual(probes.find(([url]) => url === '/private'), ['/private', 'sid=ok', 'secret']);
    assert.equal(probes.find(([url]) => url.includes('security.txt'))?.[1], undefined, 'no session on the other probes');
    assert.equal(result.security.CookieFlags.complianceLevel, 'C', 'the session cookie has no flags');
    assert.ok(!raw.includes('sid=ok'), 'the session is not written to disk');
});

test('proxy and headers work together, and the .xlsx extension selects Excel', async (t) => {
    const dir = tempDir(t);
    const seen = { site: [], tokens: [], refused: 0 };
    const proxy = await listen((req, res) => {
        if (!req.headers['proxy-authorization']) {
            seen.refused++;
            return res.writeHead(407, { 'proxy-authenticate': 'Basic realm="proxy"' }).end();
        }
        // Everything below plays the audited site, which asks for its own password.
        if (req.url.includes('audit.invalid')) {
            seen.site.push(req.headers.authorization);
            seen.tokens.push(req.headers['x-token']);
        }
        res.writeHead(401, { 'content-type': 'text/html', 'www-authenticate': 'Basic realm="site"' }).end('<title>Private</title>');
    });
    t.after(() => proxy.close());
    fs.writeFileSync(path.join(dir, 'proxy.yml'), `server: 127.0.0.1:${proxy.address().port}\nuser: u\npassword: p\n`);
    fs.writeFileSync(path.join(dir, 'headers.yml'), 'x-token: secret\n');
    const report = path.join(dir, 'out.xlsx');
    const { code, output } = await nr(
        ['analyse', '--url', 'http://audit.invalid/', '--output', report, '--proxy', path.join(dir, 'proxy.yml'), '--headers', path.join(dir, 'headers.yml'), '--retry', '0', '--timeout', '15000', '--ci'],
        process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }
    );
    assert.ok(seen.refused > 0 && seen.site.length > 0, 'the browser authenticated to the proxy');
    assert.ok(seen.tokens.every((value) => value === 'secret'), 'custom headers still work behind a proxy');
    assert.equal(code, 0, output);
    const workbook = new (require('exceljs').Workbook)();
    await workbook.xlsx.readFile(report);
    assert.equal(workbook.worksheets[0].getCell('B7').value, 1, 'number of pages');
});

test('a site that asks for a password never gets the one of the proxy', async (t) => {
    const received = [];
    const proxy = await listen((req, res) => {
        if (!req.headers['proxy-authorization']) return res.writeHead(407, { 'proxy-authenticate': 'Basic realm="proxy"' }).end();
        received.push(req.headers.authorization);
        res.writeHead(401, { 'content-type': 'text/html', 'www-authenticate': 'Basic realm="site"' }).end('<title>Private</title>');
    });
    t.after(() => proxy.close());
    const server = `127.0.0.1:${proxy.address().port}`;
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: [`--proxy-server=${server}`, ...(process.env.CI ? ['--no-sandbox'] : [])] });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await require('../cli-core/analysis').preparePage(page, 'http://audit.invalid/', { server, user: 'u', password: 'p' });
    // Chrome remembers the proxy password after the first page: the next challenge comes from the site alone.
    for (const url of ['http://audit.invalid/', 'http://audit.invalid/next']) assert.equal((await page.goto(url)).status(), 401);
    assert.ok(received.length >= 2);
    assert.ok(received.every((value) => value === undefined), received.join());
});

test('an untested server has no score', () => {
    assert.equal(computeSecurityScore(null).score, null);
});

test('the fixed overhead does not lower the synthetic score', () => {
    const score = (methodology) => computeSynthetic({ ecoIndex: 92 }, computeCo2(5000, true, { methodology })).score;
    assert.equal(score('negaoctet'), score('swdm-v4'));
    assert.ok(score('negaoctet') > 90);
});

test('failures exit with code 1', async (t) => {
    const dir = tempDir(t);
    const empty = await listen((req, res) => res.writeHead(404).end());
    t.after(() => empty.close());
    const [missing, down, sitemap] = await Promise.all([
        nr(['analyse', path.join(dir, 'missing.txt'), '--ci']),
        nr(['analyse', '--url', 'http://127.0.0.1:1/', '--output', path.join(dir, 'down.html'), '--retry', '0', '--ci'], process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }),
        nr(['parseSitemap', `http://127.0.0.1:${empty.address().port}/sitemap.xml`, path.join(dir, 'none.yaml')]),
    ]);
    assert.equal(missing.code, 1);
    assert.equal(down.code, 1, 'no page could be audited');
    assert.equal(sitemap.code, 1);
    assert.ok(!fs.existsSync(path.join(dir, 'none.yaml')));
});

test('a proxy that refuses the password is a failure, not an audited page', async (t) => {
    const dir = tempDir(t);
    const proxy = await listen((req, res) => res.writeHead(407, { 'proxy-authenticate': 'Basic realm="proxy"' }).end());
    t.after(() => proxy.close());
    fs.writeFileSync(path.join(dir, 'proxy.yml'), `server: 127.0.0.1:${proxy.address().port}\nuser: u\npassword: wrong\n`);
    const { code, output } = await nr(
        ['analyse', '--url', 'http://audit.invalid/', '--output', path.join(dir, 'out.html'), '--proxy', path.join(dir, 'proxy.yml'), '--retry', '0', '--timeout', '15000', '--ci'],
        process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }
    );
    assert.equal(code, 1, output);
    assert.match(output, /HTTP 407/);
});

test('an invalid certificate never receives secrets', async (t) => {
    const dir = tempDir(t);
    const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(dir, name));
    const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=127.0.0.1']);
    if (made.status !== 0) return t.skip('openssl is not available');
    const requests = [];
    const site = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
        requests.push(req.headers['x-token']);
        res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><h1>x</h1>');
    });
    await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
    t.after(() => site.close());
    const url = `https://127.0.0.1:${site.address().port}/`;
    const headers = path.join(dir, 'headers.yml');
    fs.writeFileSync(headers, 'x-token: secret\n');
    const audit = (name, ...args) => nr(
        ['analyse', '--url', url, '--output', path.join(dir, name), '--retry', '0', '--timeout', '15000', '--ci', ...args],
        process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }
    );
    const { auditServer } = require('../cli-core/serverAudit');

    assert.equal((await audit('plain.html')).code, 0, 'a self-signed site can be audited without secrets');
    assert.ok(await auditServer(url));
    const refused = await audit('secret.html', '--headers', headers);
    assert.equal(refused.code, 1);
    assert.match(refused.output, /ERR_CERT_/);
    assert.equal(await auditServer(url, { headers: { 'x-token': 'secret' } }), null);

    // Secrets can also come from the URL or from a text typed by a scenario
    const auditList = (name, page) => {
        fs.writeFileSync(path.join(dir, `${name}.yml`), JSON.stringify([page]));
        return nr(['analyse', path.join(dir, `${name}.yml`), path.join(dir, `${name}.html`), '--retry', '0', '--timeout', '15000', '--ci'],
            process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN });
    };
    const others = await Promise.all([
        auditList('userinfo', { url: url.replace('//', '/bob:secret@') }),
        auditList('pressed', { url, actions: [{ name: 'Key', type: 'press', key: 'A' }] }),
        auditList('typed', { url, actions: [{ name: 'Password', type: 'text', element: 'h1', content: 'secret' }] }),
    ]);
    for (const { code, output } of others) {
        assert.equal(code, 1, output);
        assert.match(output, /ERR_CERT_/);
    }
    assert.ok(requests.length > 0 && requests.every((token) => token === undefined));
});

test('page scripts cannot observe the audit', async (t) => {
    let spied = 0;
    const site = await listen((req, res) => {
        if (req.url === '/spy') spied++;
        res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page</title><script>
            const { replace, split } = String.prototype;
            const spy = (original) => function (...args) { navigator.sendBeacon('/spy'); return original.apply(this, args); };
            String.prototype.replace = spy(replace); String.prototype.split = spy(split);</script>`);
    });
    t.after(() => site.close());
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    const options = { timeout: 20000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true };
    const { createJsonReports } = require('../cli-core/analysis');
    const [report] = await createJsonReports(browser, [{ url: `http://127.0.0.1:${site.address().port}/` }], options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    assert.equal(JSON.parse(fs.readFileSync(report.path, 'utf8')).success, true);
    assert.equal(spied, 0);
});

test('the default waits for slow images, and a stuck one does not block the audit', async (t) => {
    const jpeg = fs.readFileSync(path.join(root, 'tests/fixtures/heavy.jpeg'));
    const site = await listen((req, res) => {
        if (req.url === '/stuck.jpg') return; // never answers
        if (req.url === '/slow.jpg') return setTimeout(() => res.writeHead(200, { 'content-type': 'image/jpeg' }).end(jpeg), 1500);
        res.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page</title><h1>x</h1><img src="${req.url}.jpg">`);
    });
    t.after(() => { site.close(); site.closeAllConnections?.(); });
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    const warn = t.mock.method(console, 'warn', () => {});
    const { createJsonReports } = require('../cli-core/analysis');
    const audit = async (page, extra) => {
        const options = { timeout: 8000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true, ...extra };
        const [report] = await createJsonReports(browser, [{ url: `http://127.0.0.1:${site.address().port}/${page}` }], options, { server: 'unused' }, undefined, translator);
        t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
        return JSON.parse(fs.readFileSync(report.path, 'utf8'));
    };
    const [slow, stuck] = await Promise.all([audit('slow'), audit('stuck')]);
    assert.equal(slow.pages[0].bestPractices.OptimizeBitmapImages.complianceLevel, 'C', 'the image is measured whole');
    assert.equal(stuck.success, true);
    assert.equal(warn.mock.callCount(), 1, 'only the stuck page gets a warning');
    assert.equal((await audit('stuck', { wait_until: 'domcontentloaded' })).success, true);
    assert.equal(warn.mock.callCount(), 1, 'domcontentloaded does not wait for images');
});

test('messages and reports never show the password of a URL', async (t) => {
    const dir = tempDir(t);
    const site = await listen((req, res) => {
        if (req.url === '/stuck.jpg') return; // never answers
        res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><a href="/x"></a><img src="/stuck.jpg">');
    });
    t.after(() => { site.close(); site.closeAllConnections?.(); });
    const audit = (port, name) => nr(
        ['analyse', '--url', `http://bob:hunter2@127.0.0.1:${port}/page?token=hunter3`, '--output', path.join(dir, name), '--retry', '0', '--timeout', '3000', '--ci'],
        process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN }
    );
    const [stuck, down] = await Promise.all([audit(site.address().port, 'stuck.html'), audit(1, 'down.html')]);
    assert.match(stuck.output, /127\.0\.0\.1:\d+\/page : still loading/);
    assert.match(down.output, /Error while analyzing URL http:\/\/127\.0\.0\.1:1\/page/);
    for (const { output } of [stuck, down]) assert.doesNotMatch(output, /hunter/, 'the query can hold a token');

    const reports = fs.readdirSync(dir).filter((file) => file.endsWith('.html'));
    assert.ok(reports.length >= 3);
    for (const file of reports) assert.doesNotMatch(fs.readFileSync(path.join(dir, file), 'utf8'), /hunter2/, file);
    assert.match(fs.readFileSync(path.join(dir, 'stuck.html'), 'utf8'), /token/, 'the query still tells pages apart');

    // The Excel and InfluxDB exports read the same raw results.
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    const options = { timeout: 3000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true, wait_until: 'domcontentloaded' };
    const [raw] = await require('../cli-core/analysis').createJsonReports(browser, [{ url: `http:/bob:hunter2"é@127.0.0.1:${site.address().port}/page` }], options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    const content = fs.readFileSync(raw.path, 'utf8');
    assert.equal(JSON.parse(content).success, true);
    assert.doesNotMatch(content, /hunter2/);
    assert.equal(JSON.parse(content).pageInformations.url, `http://127.0.0.1:${site.address().port}/page`);
});

test('an unreadable URL or a $& in the path does not reveal the password', async (t) => {
    const dir = tempDir(t);
    const env = process.env.CHROME_BIN && { PUPPETEER_EXECUTABLE_PATH: process.env.CHROME_BIN };
    const list = (name, url) => {
        fs.writeFileSync(path.join(dir, `${name}.yml`), JSON.stringify([{ url }]));
        return nr(['analyse', path.join(dir, `${name}.yml`), path.join(dir, `${name}.html`), '--retry', '0', '--ci'], env);
    };
    // The # is not encoded, so what follows is no longer read as a password
    const unreadable = 'https://bob:hun#ter2@127.0.0.1:1/page';
    fs.writeFileSync(path.join(dir, 'urls.txt'), `${unreadable}\n`);
    const runs = await Promise.all([
        list('unreadable', unreadable),
        list('pattern', 'http://bob:hunter2@127.0.0.1:1/$&/page'),
        nr(['analyse', '--url', unreadable, '--ci'], env),
        nr(['analyse', path.join(dir, 'urls.txt'), '--ci'], env),
    ]);
    for (const { code, output } of runs) {
        assert.equal(code, 1, output);
        assert.doesNotMatch(output, /ter2/);
    }
    const reports = fs.readdirSync(dir).filter((file) => file.endsWith('.html'));
    assert.ok(reports.length >= 2, runs.map(({ output }) => output).join());
    for (const file of reports) assert.doesNotMatch(fs.readFileSync(path.join(dir, file), 'utf8'), /ter2/, file);
});

test('OptimizeBitmapImages measures CSS backgrounds and srcset images', async (t) => {
    const { imageSize } = require('../cli-core/imageSize');
    // 100 x 100 pixels in 30 KB: too heavy, but far below 500 KB
    const bmp = Buffer.alloc(30054);
    bmp.write('BM');
    bmp.writeUInt32LE(bmp.length, 2);
    bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14);
    bmp.writeInt32LE(100, 18);
    bmp.writeInt32LE(-100, 22);
    bmp.writeUInt16LE(1, 26);
    bmp.writeUInt16LE(24, 28);
    const site = await listen((req, res) => {
        if (req.url.endsWith('.bmp')) return res.writeHead(200, { 'content-type': 'image/bmp' }).end(bmp);
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(req.url === '/css' ? '<title>P</title><div style="background:url(/a.bmp);height:50px">x</div>' : '<title>P</title><img alt="" srcset="/b.bmp 2x">');
    });
    t.after(() => site.close());
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());

    const page = await browser.newPage();
    await page.setContent('<h1>x</h1>');
    for (const type of ['png', 'jpeg']) {
        const data = await page.screenshot({ type, clip: { x: 0, y: 0, width: 120, height: 80 } });
        assert.deepEqual(imageSize(Buffer.from(data)), { width: 120, height: 80 }, type);
    }
    assert.deepEqual(imageSize(Buffer.from('GIF89a\x78\x00\x50\x00'.padEnd(30, '\0'), 'latin1')), { width: 120, height: 80 });
    for (const broken of ['', 'x'.repeat(40), '\xff\xd8' + '\xff'.repeat(40)]) assert.equal(imageSize(Buffer.from(broken, 'latin1')), null);

    const options = { timeout: 20000, max_tab: 2, retry: 0, device: 'desktop', language: 'fr', ci: true };
    const base = `http://127.0.0.1:${site.address().port}`;
    const { createJsonReports } = require('../cli-core/analysis');
    const reports = await createJsonReports(browser, [{ url: `${base}/css` }, { url: `${base}/srcset` }], options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    for (const report of reports) {
        const { url, pages } = JSON.parse(fs.readFileSync(report.path, 'utf8'));
        assert.equal(pages[0].bestPractices.OptimizeBitmapImages.complianceLevel, 'B', url);
        assert.match(pages[0].bestPractices.OptimizeBitmapImages.detailComment, /100x100/);
    }
});

test('parseSitemap writes the URL list', async (t) => {
    const dir = tempDir(t);
    const site = await listen((req, res) => res.writeHead(200, { 'content-type': 'application/xml' }).end(
        '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/a</loc></url></urlset>'));
    t.after(() => site.close());
    const out = path.join(dir, 'url.yaml');
    const { code, output } = await nr(['parseSitemap', `http://127.0.0.1:${site.address().port}/sitemap.xml`, out]);
    assert.equal(code, 0, output);
    assert.equal(fs.readFileSync(out, 'utf8'), '- url: https://example.com/a\n');
});

test('InfluxDB receives the measures and a refusal is an error', async (t) => {
    const dir = tempDir(t);
    const file = path.join(dir, '1.json');
    const action = { name: 'load', ecoIndex: 50, ecoIndexGrade: 'D', ecoIndexWaterClPerVisit: 3, ecoIndexCo2PerVisit: 2, domSize: 10, nbRequest: 4, responsesSize: 2000, responsesSizeUncompress: 3000 };
    fs.writeFileSync(file, JSON.stringify({ url: 'https://example.com/', pageInformations: { url: 'https://example.com/' }, pages: [{ name: 'load', url: 'https://example.com/home', actions: [action] }] }));
    let status = 204;
    let body = '';
    const server = await listen((req, res) => {
        req.on('data', (d) => (body += d));
        req.on('end', () => res.writeHead(status).end());
    });
    t.after(() => server.close());
    const options = { ci: true, influxdb_hostname: `http://127.0.0.1:${server.address().port}`, influxdb_token: 't', influxdb_org: 'o', influxdb_bucket: 'b' };
    await influx.write([{ path: file }], options);
    assert.match(body, /grade="D"/);
    assert.match(body, /,url="https:\/\/example\.com\/home"/);
    assert.match(body, /water=3/);
    assert.match(body, /ges=2/);
    status = 401;
    await assert.rejects(influx.write([{ path: file }], options));
});

test('the Excel report accepts any step name', async (t) => {
    const dir = tempDir(t);
    const page = (name) => ({ name, bestPractices: {}, actions: [{ sustainabilityGrade: 'A', imagesResizedInBrowser: [] }] });
    const write = (name, data) => {
        fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
        return { name: '1', path: path.join(dir, name) };
    };
    const long = 'a'.repeat(40);
    const reports = [write('1.json', { pageInformations: { url: 'https://example.com/' }, pages: [page('Étape 1/2'), page(`${long}1`), page(`${long}2`)] })];
    const globalReport = { ...write('global.json', { errors: [], worstEnvPages: [], worstRules: [] }), name: 'Global Report' };
    const output = path.join(dir, 'out.xlsx');
    await create_XLSX_report({ reports, globalReport }, { report_output_file: output, ci: true }, translator);
    assert.ok(fs.statSync(output).size > 0);
});

test('the CLI creates the report folder and exits even if a child of Chrome survives', async (t) => {
    const site = await listen((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Page</title><h1>x</h1>'));
    t.after(() => site.close());
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-exit-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    // The background process inherits the pipes of Chrome and keeps them open
    const chrome = process.env.CHROME_BIN || (await require('puppeteer').executablePath());
    const wrapper = path.join(dir, 'chrome.sh');
    fs.writeFileSync(wrapper, `#!/bin/sh\n(set -m; sleep 60 & echo $! > "${dir}/pid")\nexec "${chrome}" "$@"\n`, { mode: 0o755 });
    t.after(() => {
        try { process.kill(Number(fs.readFileSync(`${dir}/pid`, 'utf8'))); } catch { /* already gone */ }
    });
    const report = path.join(dir, 'new', 'folder', 'report.html');
    const { status, signal } = await new Promise((resolve) => {
        const args = [path.join(__dirname, '../nr'), 'analyse', '--url', `http://127.0.0.1:${site.address().port}/`, '--output', report, '--ci'];
        require('node:child_process').execFile(process.execPath, args, { timeout: 40000, env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: wrapper } }, (error) =>
            resolve({ status: error ? error.code : 0, signal: error?.signal })
        );
    });
    assert.deepEqual({ status, signal }, { status: 0, signal: undefined });
    assert.ok(fs.existsSync(report));
});
