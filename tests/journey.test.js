const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const ExcelJS = require('exceljs');
const { crawlUrls, parseFlatUrlFile } = require('../commands/analyse');
const { createJsonReports, login } = require('../cli-core/analysis');
const { create_global_report } = require('../cli-core/reportGlobal');
const { create_XLSX_report } = require('../cli-core/reportExcel');
const { translator } = require('../cli-core/translator');

const tempDir = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
};
const serve = async (t, handler) => {
    const server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, resolve));
    t.after(() => { server.close(); server.closeAllConnections(); });
    return server.address().port;
};
const launch = async (t) => {
    const browser = await require('puppeteer').launch({ headless: true, executablePath: process.env.CHROME_BIN, args: process.env.CI ? ['--no-sandbox'] : [] });
    t.after(() => browser.close());
    return browser;
};
const html = (res, body, headers) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers }).end(`<!doctype html><title>Page</title>${body}`);
const loginForm = '<form method="post"><input id="u" name="u"><input id="p" name="p" type="password"><button id="go">ok</button></form>';
const loginConfig = (port, password) => ({
    url: `http://localhost:${port}/login`,
    fields: [{ selector: '#u', value: 'bob' }, { selector: '#p', value: password }],
    loginButtonSelector: '#go',
});

test('a URL list keeps the #/ routes and ignores comments', (t) => {
    const file = path.join(tempDir(t), 'urls.txt');
    fs.writeFileSync(file, '# list\nhttps://example.com/#/cart\nhttps://example.com/#/account # private\n\n  # end\n');
    assert.deepEqual(parseFlatUrlFile(file), [{ url: 'https://example.com/#/cart' }, { url: 'https://example.com/#/account' }]);
});

test('the crawl follows a start URL redirected to www, but never to another site', async (t) => {
    const browser = await launch(t);
    const port = await serve(t, (req, res) => {
        if (req.url === '/away') return res.writeHead(302, { location: `http://other.localhost:${port}/` }).end();
        if (req.headers.host.startsWith('localhost')) return res.writeHead(301, { location: `http://www.localhost:${port}${req.url}` }).end();
        html(res, '<a href="/a">a</a><a href="/b">b</a>');
    });
    const crawl = async (start) => (await crawlUrls(browser, start, 2, 10, {})).map(({ url }) => url);
    assert.deepEqual(await crawl(`http://localhost:${port}/`), [`http://localhost:${port}/`, `http://www.localhost:${port}/a`, `http://www.localhost:${port}/b`]);
    const warn = t.mock.method(console, 'warn', () => {});
    assert.deepEqual(await crawl(`http://localhost:${port}/away`), [`http://localhost:${port}/away`]);
    assert.match(warn.mock.calls[0]?.arguments[0] ?? '', /redirige vers un autre site.*--url http/, 'the user must know why the crawl stopped');
});

test('the crawl drops the links of a page that leaves the site while it is read', async () => {
    const page = {
        goto: async () => {},
        url: () => 'https://example.com/', // checked just before the page moves to evil.example
        evaluate: async () => [{ url: 'https://evil.example/a', label: 'a' }, { url: 'https://example.com/b', label: 'b' }],
        close: async () => {},
    };
    const pages = await crawlUrls({ newPage: async () => page }, 'https://example.com/', 1, 10, {});
    assert.deepEqual(pages.map(({ url }) => url), ['https://example.com/', 'https://example.com/b']);
});

test('the crawl of a private site opens no link that signs out or deletes', async (t) => {
    const browser = await launch(t);
    const opened = [];
    const port = await serve(t, (req, res) => {
        opened.push(req.url);
        html(res, `<a href="/logout">x</a><a href="/#/logout?token=hunter2">x</a><a href="/d%C3%A9connexion">x</a><a href="/doLogout">x</a><a href="/logout%">x</a><a href="/exit"><svg aria-label="Se déconnecter"></svg></a><a href="/quit" title="Sign out">x</a>
            <a href="/post?action=delete&id=3">x</a><a href="/item/3">Supprimer</a>
            <a href="/blog-outils">Outils</a><a href="/account">Mon compte</a>`);
    });
    const log = t.mock.method(console, 'log', () => {});
    const crawl = async (signedIn) => (await crawlUrls(browser, `http://localhost:${port}/`, 1, 20, {}, undefined, signedIn)).map(({ url }) => new URL(url).pathname);
    assert.deepEqual(await crawl(true), ['/', '/blog-outils', '/account']);
    assert.ok(!opened.some((url) => /logout|exit|quit|delete|item|connexion/i.test(url)));
    const printed = log.mock.calls.flatMap(({ arguments: args }) => args).join('\n');
    assert.match(printed, /\/logout/);
    assert.doesNotMatch(printed, /hunter2/, 'the fragment can hold a token');
    assert.equal((await crawl(false)).length, 12, 'a public crawl follows every link');
});

test('waitForNavigation works on a URL and on an action', async (t) => {
    const browser = await launch(t);
    const port = await serve(t, (req, res) => {
        if (req.url === '/late') return setTimeout(() => res.end(), 800);
        html(res, req.url === '/next' ? '<h1>next</h1><p>1</p><p>2</p>' : '<a id="next" href="/next">next</a><script>fetch("/late").then(() => document.body.append(document.createElement("hr")))</script>');
    });
    const options = { timeout: 5000, max_tab: 1, retry: 0, device: 'desktop', language: 'fr', ci: true };
    const scenario = {
        url: `http://localhost:${port}/`,
        waitForNavigation: 'networkidle0',
        actions: [{ name: 'Next', type: 'click', element: '#next', pageChange: true, waitForNavigation: 'load' }],
    };
    const [report] = await createJsonReports(browser, [scenario], options, { server: 'unused' }, undefined, translator);
    t.after(() => fs.rmSync(options.resultsDirectory, { recursive: true, force: true }));
    const result = JSON.parse(fs.readFileSync(report.path, 'utf8'));
    assert.equal(result.success, true);
    assert.equal(result.pages[0].actions[0].domSize, 7, 'the first page waited for its late request, which adds an <hr>');
    assert.equal(result.pages[1].url, `http://localhost:${port}/next`);
    assert.equal(result.pages[1].actions[0].domSize, 7);
});

test('login waits for a slow server and refuses a wrong password', async (t) => {
    const port = await serve(t, (req, res) => {
        if (req.method === 'GET') return html(res, req.url === '/home' ? '<h1>home</h1>' : loginForm);
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
            if (!body.includes('p=right')) return html(res, `<p>Wrong password</p>${loginForm}`);
            setTimeout(() => res.writeHead(303, { location: '/home', 'set-cookie': 'sid=ok; Path=/' }).end(), 2000);
        });
    });
    const [good, bad, navigation] = await Promise.all([launch(t), launch(t), launch(t)]);
    await Promise.all([
        (async () => {
            await login(good, loginConfig(port, 'right'), { timeout: 8000 }, {});
            const [page] = await good.pages();
            assert.equal(page.url(), `http://localhost:${port}/home`);
        })(),
        assert.rejects(login(bad, loginConfig(port, 'hunter2'), { timeout: 3000 }, {}), ({ message }) => /Login failed/.test(message) && !/hunter2/.test(message)),
        login(navigation, { ...loginConfig(port, 'right'), waitForNavigation: 'load' }, { timeout: 8000 }, {}),
    ]);
});

test('the Excel report lists the lowest scores as priority pages', async (t) => {
    const dir = tempDir(t);
    const reports = [90, 20, 70, 10, 50].map((score, i) => {
        const file = path.join(dir, `${i + 1}.json`);
        const action = { sustainabilityGrade: 'A', imagesResizedInBrowser: [] };
        fs.writeFileSync(file, JSON.stringify({ success: true, sustainabilityScore: score, sustainabilityGrade: 'A', securityScore: null, serverScore: null, pageInformations: { url: `https://example.com/${score}` }, pages: [{ name: 'load', actions: [action], bestPractices: {} }] }));
        return { name: String(i + 1), path: file };
    });
    const options = { ci: true, language: 'fr', worst_pages: 2, worst_rules: 1, retry: 1, resultsDirectory: dir, report_output_file: path.join(dir, 'out.xlsx') };
    await create_XLSX_report(await create_global_report(reports, options, translator), options, translator);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(options.report_output_file);
    const rows = workbook.worksheets[0].getSheetValues().filter(Boolean).map((row) => row[2]);
    assert.deepEqual(rows.filter((cell) => String(cell).startsWith('https://')), ['https://example.com/10', 'https://example.com/20']);
});
