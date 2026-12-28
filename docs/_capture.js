// One-off helper to refresh the screenshots of docs/ from a generated report.
// Usage: node docs/_capture.js <reportHtml> <outFile> [width]
const puppeteer = require('puppeteer');
const path = require('path');

(async () => {
    const [report, out, widthArg] = process.argv.slice(2);
    if (!report || !out) {
        console.error('Usage: node docs/_capture.js <reportHtml> <outFile> [width=1200]');
        process.exit(1);
    }
    const width = parseInt(widthArg || '1200', 10);
    const browser = await puppeteer.launch({ headless: true });
    const page = await browser.newPage();
    await page.setViewport({ width, height: 630, deviceScaleFactor: 1 });
    await page.goto('file://' + path.resolve(report), { waitUntil: 'networkidle0' });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 800)));
    await page.screenshot({ path: out, quality: out.endsWith('.png') ? undefined : 80 });
    await browser.close();
    console.log('Saved', out);
})();
