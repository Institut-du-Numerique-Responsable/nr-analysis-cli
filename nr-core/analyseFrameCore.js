/*
 *  Copyright (C) 2016  The EcoMeter authors (https://gitlab.com/ecoconceptionweb/ecometer)
 *  Copyright (C) 2019  didierfred@gmail.com
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

function start_analyse_core() {
    const domSize = document.getElementsByTagName('*').length;

    return {
        domSize,
        pluginsNumber: getPluginsNumber(),
        printStyleSheetsNumber: getPrintStyleSheetsNumber(),
        inlineStyleSheetsNumber: getInlineStyleSheetsNumber(),
        emptySrcTagNumber: getEmptySrcTagNumber(),
        inlineJsScript: getInlineJsScript(),
        inlineJsScriptsNumber: getInlineJsScriptsNumber(),
        imagesResizedInBrowser: getImagesResizedInBrowser(),
        autoplayMediaCount: getAutoplayMediaCount(),
        lazyLoadStats: getLazyLoadStats(),
        preloadCount: getPreloadCount(),
        renderBlockingScriptsCount: getRenderBlockingScriptsCount(),
        externalIframesCount: getExternalIframesCount(),
        a11y: typeof runTanaguruChecks === 'function' ? runTanaguruChecks() : null,
    };
}

function getPluginsNumber() {
    return document.querySelectorAll('object,embed').length;
}

function getEmptySrcTagNumber() {
    return (
        document.querySelectorAll('img[src=""]').length +
        document.querySelectorAll('script[src=""]').length +
        document.querySelectorAll('link[rel=stylesheet][href=""]').length
    );
}

// Style sheets for print: media="print", @import … print or a non-empty @media print rule
function getPrintStyleSheetsNumber() {
    const targetsPrint = (media) => Array.from(media || []).some((query) => /^(only\s+)?print\b/i.test(query));
    const hasPrintRules = (sheet) => {
        try {
            return Array.from(sheet.cssRules || []).some(
                (rule) =>
                    (rule instanceof CSSMediaRule && rule.cssRules.length > 0 && targetsPrint(rule.media)) ||
                    (rule.styleSheet && (targetsPrint(rule.media) || hasPrintRules(rule.styleSheet))) ||
                    hasPrintRules(rule)
            );
        } catch (err) {
            return false; // Sheet from another origin: its rules cannot be read
        }
    };
    return Array.from(document.styleSheets).filter((sheet) => targetsPrint(sheet.media) || hasPrintRules(sheet)).length;
}

function getInlineStyleSheetsNumber() {
    let inlineStyleSheetsNumber = 0;
    Array.from(document.styleSheets).forEach((styleSheet) => {
        try {
            if (!styleSheet.href) inlineStyleSheetsNumber++;
        } catch (err) {
            console.log('NR-ANALYSIS ERROR ,' + err.name + ' = ' + err.message);
            console.log('NR-ANALYSIS ERROR ' + err.stack);
        }
    });
    return inlineStyleSheetsNumber;
}

// Inline scripts, excluding JSON-LD blocks (type="application/ld+json")
function isInlineJsScript(script) {
    return script.text.length > 0 && String(script.type) !== 'application/ld+json';
}

function getInlineJsScript() {
    return Array.from(document.scripts)
        .filter(isInlineJsScript)
        .map((script) => '\n' + script.text)
        .join('');
}

function getInlineJsScriptsNumber() {
    return Array.from(document.scripts).filter(isInlineJsScript).length;
}

function getAutoplayMediaCount() {
    return document.querySelectorAll('video[autoplay], audio[autoplay]').length;
}

// Images and iframes below the first screen, or hidden. Those of the first screen must load at once.
function getLazyLoadStats() {
    const offscreen = [...document.querySelectorAll('img, iframe[src]')].filter((el) => {
        const { top, left, width, height } = el.getBoundingClientRect();
        if (width === 0 && height === 0 && el.getClientRects().length === 0) return true;
        return top + window.scrollY >= window.innerHeight || left + window.scrollX >= window.innerWidth;
    });
    return { total: offscreen.length, lazy: offscreen.filter((el) => el.loading === 'lazy').length };
}

function getPreloadCount() {
    return document.querySelectorAll('link[rel="preload"], link[rel="prefetch"]').length;
}

function getRenderBlockingScriptsCount() {
    if (!document.head) return 0;
    // Only a classic script fetched from the head holds the rendering: JSON-LD is data, inline code costs no request
    return Array.from(document.head.querySelectorAll('script[src]:not([async]):not([defer])'))
        .filter((script) => !script.type || /javascript|ecmascript/i.test(script.type)).length;
}

function getExternalIframesCount() {
    const currentHost = window.location.hostname;
    let count = 0;
    document.querySelectorAll('iframe[src]').forEach((iframe) => {
        try {
            const iframeHost = new URL(iframe.src).hostname;
            if (iframeHost && iframeHost !== currentHost) count++;
        } catch (e) {
            // Ignore invalid URLs
        }
    });
    return count;
}

function getImagesResizedInBrowser() {
    const imagesResized = [];
    document.querySelectorAll('img').forEach((img) => {
        const isSmaller = img.clientWidth < img.naturalWidth || img.clientHeight < img.naturalHeight;
        // Exclude 1px tracking pixels
        if (!isSmaller || img.naturalWidth <= 1) return;
        imagesResized.push({
            src: img.src,
            clientWidth: img.clientWidth,
            clientHeight: img.clientHeight,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
        });
    });
    return imagesResized;
}
