const fr = require('../locales/fr.json');
const en = require('../locales/en.json');
const reportTexts = require('../locales/reportTexts.en.json');
const util = require('util');

// French texts with {} placeholders, the most specific first
const patterns = Object.entries(reportTexts)
    .filter(([source]) => source.includes('{}'))
    .sort(([a], [b]) => b.length - a.length)
    .map(([source, target]) => {
        const escaped = source.split('{}').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        return [new RegExp(`^${escaped.join('(.+?)')}$`), target];
    });

class Translator {
    constructor() {
        this.catalog = fr;
        this.language = 'fr';
    }

    getCatalog() {
        return this.catalog;
    }

    setLocale(locale) {
        if (locale === 'fr') {
            this.catalog = fr;
            this.language = 'fr';
        } else if (locale === 'en') {
            this.catalog = en;
            this.language = 'en';
        }
    }

    translateRule(rule) {
        return this.translate('rule_' + rule);
    }

    translate(key) {
        return this.catalog[key];
    }

    // Translate a text that the checks and the templates write in French
    translateText(text) {
        if (this.language === 'fr' || typeof text !== 'string') return text;
        if (Object.hasOwn(reportTexts, text)) return reportTexts[text];
        for (const [pattern, target] of patterns) {
            const values = text.match(pattern)?.slice(1).map((value) => this.translateText(value));
            if (values) return target.replace(/\{\}/g, () => values.shift());
        }
        return text;
    }

    formatNumber(n) {
        return new Intl.NumberFormat(this.language === 'en' ? 'en-GB' : 'fr-FR').format(n);
    }

    translateWithArgs(key, ...args) {
        return util.format(this.catalog[key], args);
    }
}

const translator = new Translator();

module.exports = {
    translator,
};
