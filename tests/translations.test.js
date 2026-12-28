const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translator } = require('../cli-core/translator');
const { DESCRIPTIONS, DESCRIPTIONS_EN } = require('../cli-core/checkDescriptions');
const reportTexts = require('../locales/reportTexts.en.json');

const read = (file) => fs.readFileSync(path.join(__dirname, '../cli-core', file), 'utf8');
const FRENCH = /[éèêàçùôîâœÉ]|\b(le|la|les|des|du|une?|sans|avec|pour|pas|mais|vers|aucune?|absente?s?|non|tous|recu|signee|visite|pays|eau)\b/i;

test('the English report translates every French text', (t) => {
    translator.setLocale('en');
    t.after(() => translator.setLocale('fr'));

    const texts = [];
    for (const [, , text] of read('serverAudit.js').matchAll(/(?:pass|warn|fail)L\((['`])(.*?)\1/g)) texts.push(text);
    for (const [, , text] of read('synthetic.js').matchAll(/recs\.push\(\s*(['`])(.*?)\1\s*\)/g)) texts.push(text);
    assert.ok(texts.length > 60, `${texts.length} texts found`);
    for (const text of texts) {
        const sample = text.replace('${suffix}', ' · HTTP/3 annoncé (non vérifié)').replace(/\$\{[^}]*\}/g, '7');
        assert.doesNotMatch(translator.translateText(sample), FRENCH, sample);
    }

    for (const file of ['template/global.html', 'template/page.html']) {
        const template = read(file);
        for (const [, text] of template.matchAll(/\{\{#t\}\}(.*?)\{\{\/t\}\}/g)) assert.ok(Object.hasOwn(reportTexts, text), text);
        const fixed = template
            .replace(/\{\{#t\}\}.*?\{\{\/t\}\}|<!--.*?-->|<style.*?<\/style>|<script.*?<\/script>/gs, '')
            .replace('Numérique Responsable', '');
        for (const [, text, title] of fixed.matchAll(/>([^<]*)<|title="([^"]*)"/g))
            assert.doesNotMatch((text ?? title).replace(/\{\{.*?\}\}/g, ''), FRENCH);
    }
    assert.deepEqual(Object.keys(DESCRIPTIONS_EN), Object.keys(DESCRIPTIONS));
});

test('both catalogs hold every label of the HTML and Excel reports', () => {
    const labels = [...`${read('template/global.html')}${read('template/page.html')}`.matchAll(/labels\.(\w+)/g)].map(([, key]) => key);
    for (const [, key] of read('reportExcel.js').matchAll(/translate\('(\w+)'\)/g)) labels.push(key);
    assert.ok(labels.length > 60);
    for (const language of ['fr', 'en']) {
        const catalog = require(`../locales/${language}.json`);
        assert.deepEqual(labels.filter((key) => key !== 'header' && !catalog[key]), [], language);
    }
});

test('the synthesis keeps its numbers once translated', (t) => {
    const { computeSynthetic } = require('../cli-core/synthetic');
    translator.setLocale('en');
    t.after(() => translator.setLocale('fr'));
    const cases = [[90, 0.4, true], [70, 2, true], [10, 0.4, true], [10, 0.4, false], [90, 3.6, false]];
    for (const [ecoIndex, scoredGrams, greenHosting] of cases) {
        const { rationale } = computeSynthetic({ ecoIndex }, { scoredGrams, greenHosting, gridIntensity: 56 });
        const english = translator.translateText(rationale);
        assert.doesNotMatch(english, FRENCH);
        assert.deepEqual(english.match(/\d+/g), rationale.match(/\d+/g));
    }
    assert.equal(translator.translateText('HTTP/1.1 observé · HTTP/3 annoncé (non vérifié)'), 'HTTP/1.1 observed · HTTP/3 advertised (not checked)');
    assert.equal(translator.translateText('max-age=60'), 'max-age=60');
});
