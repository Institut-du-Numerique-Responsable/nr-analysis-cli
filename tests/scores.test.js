const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const https = require('node:https');
const { spawnSync } = require('node:child_process');
const ExcelJS = require('exceljs');
const { auditServer } = require('../cli-core/serverAudit');
const { toCountryCode } = require('../cli-core/geoLookup');
const { create_html_report } = require('../cli-core/reportHtml');
const { create_global_report } = require('../cli-core/reportGlobal');
const { create_XLSX_report } = require('../cli-core/reportExcel');
const { createJsonReports } = require('../cli-core/analysis');
const { translator } = require('../cli-core/translator');
const root = path.resolve(__dirname, '..');

const tempDir = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
};
const launch = async (t) => {
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    return browser;
};
const listen = async (t, server) => {
    await new Promise((resolve) => server.listen(0, resolve));
    t.after(() => { server.close(); server.closeAllConnections(); });
    return server.address().port;
};
const nr = (...args) => spawnSync(process.execPath, [path.join(root, 'nr'), 'analyse', ...args], { encoding: 'utf8', timeout: 20000 });

// Run one rule on HAR entries, as the page does
function check(id, entries) {
    const context = vm.createContext({ URL, console: { log() {} }, chrome: { i18n: { getMessage: (key) => key } } });
    for (const file of ['utils.js', 'rulesManager.js', `rules/${id}.js`]) vm.runInContext(fs.readFileSync(path.join(root, 'nr-core', file), 'utf8'), context);
    const rule = vm.runInContext('rulesManager.getNewRulesChecker()', context).getAllRules().get(id);
    rule.check({ entries, dataEntries: [] });
    return rule;
}
const entry = (url, type, headers = {}, status = 200) => ({
    request: { url, headers: [] },
    response: { status, headers: Object.entries({ 'content-type': type, ...headers }).map(([name, value]) => ({ name, value })), content: { size: 200000, mimeType: type } },
});

test('the cache rule covers current image and font formats, and follows the Expires header', () => {
    const cache = (type, headers) => check('AddExpiresOrCacheControlHeaders', [entry('https://a.fr/x', type, headers)]).complianceLevel;
    for (const type of ['image/webp', 'image/avif', 'image/jxl', 'font/woff', 'font/woff2', 'font/ttf', 'font/otf']) assert.equal(cache(type), 'C', type);
    const past = 'Fri, 01 Jan 2010 00:00:00 GMT';
    const future = 'Fri, 01 Jan 2100 00:00:00 GMT';
    assert.equal(cache('image/webp', { expires: future }), 'A');
    assert.equal(cache('image/webp', { expires: past }), 'C');
    assert.equal(cache('image/webp', { expires: '0' }), 'C');
    assert.equal(cache('image/webp', { expires: past, 'cache-control': 'max-age=600' }), 'A', 'max-age wins over Expires');
    assert.equal(cache('image/webp', { expires: future, 'cache-control': 'no-store' }), 'C');
    assert.equal(check('UseStandardTypefaces', [entry('https://a.fr/x', 'font/woff')]).complianceLevel, 'C');
});

test('a tracker is recognised by its domain, once', () => {
    const level = (...urls) => check('TrackingScripts', urls.map((url) => entry(url, 'text/html'))).complianceLevel;
    assert.equal(level('https://www.microsoft.com/', 'https://client.com/', 'https://a.fr/?ref=t.co'), 'A');
    assert.equal(level('https://t.co/x'), 'B');
    assert.equal(level('https://connect.facebook.net/en/sdk.js'), 'B');
    assert.equal(level('https://t.co/x', 'https://www.google-analytics.com/g.js'), 'C');
});

test('a 308 is a redirect', () => assert.equal(check('NoRedirect', [entry('https://a.fr/', '', {}, 308)]).complianceLevel, 'C'));

test('accessibility checks read names, backgrounds and headings as a browser does', async (t) => {
    const browser = await launch(t);
    const page = await browser.newPage();
    const source = ['tanaguruChecks.js', 'nrChecks.js'].map((file) => fs.readFileSync(path.join(root, 'nr-core/a11y', file), 'utf8')).join('\n');
    const level = async (id, body) => {
        await page.setContent(`<!doctype html><html lang="fr"><title>Page</title>${body}`);
        return page.evaluate(new Function('id', `${source}; return runTanaguruChecks().checks[id].complianceLevel;`), id);
    };
    const srOnly = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    const cases = [
        ['ButtonName', '<button><img alt="Search" src="data:,"></button>', 'A'],
        ['ButtonName', '<b id="l">Menu</b><button aria-labelledby="l"><svg></svg></button>', 'A'],
        ['ButtonName', '<input type="submit">', 'A'],
        ['ButtonName', '<button><svg></svg></button>', 'B'],
        ['ButtonName', '<button aria-labelledby="none"></button>', 'B'],
        ['LinkText', '<b id="l">Menu</b><a href="/a" aria-labelledby="l"></a>', 'A'],
        ['ColorContrast', '<p style="background:rgba(0,0,0,.12);color:#000">Text</p>', 'A'],
        ['ColorContrast', '<p style="background:rgba(0,0,0,.9);color:#000">Text</p>', 'B'],
        ['ColorContrast', '<p style="color:rgba(0,0,0,.2)">Text</p>', 'B'],
        ['ColorContrast', '<div style="background-image:linear-gradient(#000,#000)"><p style="color:#fff">Text</p></div>', 'A'],
        ['ColorContrast', '<p style="background:oklch(0.2 0 0);color:#fff">Text</p>', 'A'],
        ['ColorContrast', '<p style="color:#ccc">Text</p>', 'B'],
        ['ColorContrast', '<p><strong style="color:#ccc">Text</strong></p>', 'B'],
        ['ColorContrast', `<span style="${srOnly};color:#fff">Hidden</span>`, 'A'],
        ['ColorContrast', `<span style="${srOnly}"><span style="color:#fff">Hidden</span></span>`, 'A'],
        ['ColorContrast', `<a href="/a" style="color:#fff"><img alt="" src="data:,"><span style="${srOnly}">Play the video</span></a>`, 'A'],
        ['HeadingStructure', '<h1>a</h1><h2>b</h2>', 'A'],
        ['HeadingStructure', '<h1>a</h1><h1>b</h1>', 'B'],
        ['HeadingStructure', `<h1>a</h1><h1>b</h1>${'<h2>c</h2><h4>d</h4>'.repeat(3)}`, 'C'],
        ['HeadingStructure', `<h1>a</h1>${'<h2>c</h2><h4>d</h4>'.repeat(3)}`, 'C'],
        ['ConsentBanner', '<h1>a</h1>', 'A'],
    ];
    for (const [id, body, expected] of cases) assert.equal(await level(id, body), expected, `${id} ${body}`);

    const blocking = fs.readFileSync(path.join(root, 'nr-core/analyseFrameCore.js'), 'utf8').match(/function getRenderBlockingScriptsCount[\s\S]*?\n}/)[0];
    await page.setContent('<head><script type="application/ld+json">{}</script><script>var a = 1</script><script type="module" src="data:text/javascript,"></script><script defer src="data:text/javascript,"></script><script src="data:text/javascript,"></script></head>');
    assert.equal(await page.evaluate(new Function(`${blocking}; return getRenderBlockingScriptsCount();`)), 1, 'only the classic script with src blocks');
});

test('a real page: lazy loading, consent and number of CSS files', async (t) => {
    const third = await listen(t, http.createServer((req, res) => res.end()));
    const port = await listen(t, http.createServer((req, res) => {
        if (req.url.endsWith('.css')) return res.writeHead(200, { 'content-type': 'text/css' }).end('p{}');
        const img = (top, lazy) => `<img src="data:," width="50" height="50" ${lazy ? 'loading="lazy"' : ''} style="position:absolute;top:${top}px">`;
        const body = {
            '/good': `${img(0)}${[5000, 5100, 5200, 5300].map((top) => img(top, true)).join('')}${img(5400)}`,
            '/bad': `${img(0, true)}${img(5000)}${img(5100)}`,
            '/tracked': `<img src="http://127.0.0.1:${third}/t.gif">`,
        }[req.url];
        res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>Page</title><link rel="stylesheet" href="/1.css"><link rel="stylesheet" href="/2.css">${body}`);
    }));
    const options = { timeout: 20000, max_tab: 3, retry: 0, device: 'desktop', language: 'fr', ci: true };
    const pages = ['/good', '/bad', '/tracked'].map((url) => ({ url: `http://localhost:${port}${url}` }));
    const reports = await createJsonReports(await launch(t), pages, options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    const results = Object.fromEntries(reports.map(({ path: file }) => JSON.parse(fs.readFileSync(file, 'utf8'))).map((r) => [new URL(r.url).pathname, r.pages[0].actions[0]]));
    assert.equal(results['/good'].bestPractices.LazyLoadImages.complianceLevel, 'A', '4 of the 5 images below the fold are lazy');
    assert.equal(results['/bad'].bestPractices.LazyLoadImages.complianceLevel, 'C');
    assert.equal(results['/good'].a11y.checks.ConsentBanner.complianceLevel, 'A');
    assert.equal(results['/tracked'].a11y.checks.ConsentBanner.complianceLevel, 'C');
    assert.equal(results['/good'].styleSheetsNumber, 2);
});

test('the TLS check refuses an invalid certificate, and host probes run once per site', async (t) => {
    const dir = tempDir(t);
    const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(dir, name));
    if (spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=other.example']).status !== 0) return t.skip('openssl is not available');
    const seen = [];
    const port = await listen(t, https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
        seen.push(req.url);
        res.writeHead(200, { 'content-type': 'text/html' }).end('<div id="app"></div>');
    }));
    const cache = new Map();
    const first = await auditServer(`https://localhost:${port}/a`, {}, cache);
    const second = await auditServer(`https://localhost:${port}/b`, {}, cache);
    assert.equal(first.security.Tls.complianceLevel, 'C');
    assert.match(first.security.Tls.comment, /certificat invalide/);
    assert.equal(first.security.SecurityTxt.complianceLevel, 'B', 'an HTML page is not a security.txt');
    assert.deepEqual(second.security.Tls, first.security.Tls);
    assert.deepEqual(seen.sort(), ['/.well-known/security.txt', '/a', '/b']);
});

test('countries accept two or three letters and refuse the others', () => {
    assert.equal(toCountryCode('fr', '--country'), 'FRA');
    assert.equal(toCountryCode('DEU', '--country'), 'DEU');
    for (const code of ['XX', 'XXX', 'France']) assert.throws(() => toCountryCode(code, '--country'), (e) => String(e).includes('--country'), code);
});

test('wrong options and files give a clear error', (t) => {
    const dir = tempDir(t);
    const file = (name, content) => {
        fs.writeFileSync(path.join(dir, name), content);
        return path.join(dir, name);
    };
    const out = path.join(dir, 'r.html');
    for (const [args, message] of [
        [['--url', 'http://127.0.0.1:1/', '--format', 'pdf'], /format/],
        [['--url', 'http://127.0.0.1:1/', '--country', 'XX', '-o', out], /--country/],
        [[file('empty.yaml', ''), out], /empty\.yaml/],
        [[file('text.yaml', '- name: x\n'), out], /url/],
        [[path.join(dir, 'absent.yaml'), out], /not found/],
    ]) {
        const { status, stderr } = nr(...args);
        assert.equal(status, 1, args.join(' '));
        assert.match(stderr, message);
        assert.doesNotMatch(stderr, /TypeError/);
    }
});

test('reports keep the worst grade, and a failed page has no fake numbers', async (t) => {
    const dir = tempDir(t);
    const rules = require('../conf/rules').map((r) => r.bestPractice);
    const page = (levels) => {
        const bestPractices = Object.fromEntries(rules.map((id) => [id, { complianceLevel: levels[id] || 'A', comment: '', detailComment: '' }]));
        return { name: 'load', url: 'https://example.com/', bestPractices, actions: [{ name: 'load', styleSheetsNumber: 3, responsesSize: 2000, responsesSizeUncompress: 4000, imagesResizedInBrowser: [] }] };
    };
    const base = { index: 0, date: '', pageInformations: { url: 'https://example.com/' }, securityScore: null, serverScore: null };
    const [warned, failed] = rules;
    const reports = [
        { ...base, success: true, pages: [page({ [warned]: 'B', [failed]: 'C' })] },
        { ...base, success: true, index: 1, pages: [page({ [failed]: 'B' })] },
        { ...base, success: false, index: 2 },
    ].map((data, i) => {
        const file = path.join(dir, `${i + 1}.json`);
        fs.writeFileSync(file, JSON.stringify(data));
        return { name: String(i + 1), path: file };
    });
    const options = { ci: true, language: 'fr', worst_pages: 5, worst_rules: 5, retry: 0, max_tab: 1, timeout: 1000, resultsDirectory: dir, report_output_file: path.join(dir, 'out.html') };
    const global = await create_global_report(reports, options, translator);
    await create_html_report(global, options, translator, false);
    const html = fs.readFileSync(options.report_output_file, 'utf8');
    // One row per rule, in the order of conf/rules.js
    const icons = [...html.matchAll(/<td class="text-center"><span class="(checkmark-success|close-\w+)"/g)].map(([, icon]) => icon);
    assert.equal(icons.length, rules.length);
    assert.deepEqual(icons.slice(0, 3), ['close-warning', 'close-error', 'checkmark-success']);

    options.report_output_file = path.join(dir, 'out.xlsx');
    await create_XLSX_report(global, options, translator);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(options.report_output_file);
    const cell = (sheet, key) => workbook.worksheets[sheet].getSheetValues().find((row) => row?.[1] === translator.translate(key))?.[2];
    assert.equal(cell(1, 'nbCssFiles'), 3);
    assert.equal(cell(0, 'nbAdditionalAttemps'), 0);
    assert.ok(workbook.worksheets.every((sheet) => !JSON.stringify(sheet.getSheetValues()).includes('NaN')));
});
