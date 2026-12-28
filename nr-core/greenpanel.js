/*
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

let har;
let resources;
let jsErrors = [];

function launchAnalyse() {
    const measuresAcquisition = new MeasuresAcquisition(rulesManager.getNewRulesChecker());
    measuresAcquisition.initializeMeasures();
    measuresAcquisition.aggregateFrameMeasures(start_analyse_core());
    measuresAcquisition.startMeasuring();
    let returnObj = measuresAcquisition.getMeasures();
    returnObj.bestPractices = measuresAcquisition.getBestPractices();
    return returnObj;
}

function MeasuresAcquisition(rules) {
    let measures;
    let localRulesChecker = rules;

    this.initializeMeasures = () => {
        measures = {
            url: '',
            domSize: 0,
            nbRequest: 0,
            responsesSize: 0,
            responsesSizeUncompress: 0,
            pluginsNumber: 0,
            printStyleSheetsNumber: 0,
            styleSheetsNumber: 0,
            inlineStyleSheetsNumber: 0,
            emptySrcTagNumber: 0,
            inlineJsScriptsNumber: 0,
            imagesResizedInBrowser: [],
            autoplayMediaCount: 0,
            lazyLoadStats: { total: 0, lazy: 0 },
            preloadCount: 0,
            renderBlockingScriptsCount: 0,
            externalIframesCount: 0,
            a11y: null,
            jsErrors,
        };
    };

    this.startMeasuring = function () {
        getNetworkMeasure();
        getResourcesMeasure();
    };

    this.getMeasures = () => measures;

    // Unchanged defaults live on the rule prototype, which the browser drops when it serialises the result.
    this.getBestPractices = () =>
        Object.fromEntries(
            [...localRulesChecker.getAllRules()].map(([id, { complianceLevel, comment, detailComment }]) => [
                id,
                { complianceLevel, comment, detailComment },
            ])
        );

    this.aggregateFrameMeasures = function (frameMeasures) {
        measures.domSize += frameMeasures.domSize;

        measures.pluginsNumber += frameMeasures.pluginsNumber;

        measures.printStyleSheetsNumber += frameMeasures.printStyleSheetsNumber;
        if (measures.inlineStyleSheetsNumber < frameMeasures.inlineStyleSheetsNumber)
            measures.inlineStyleSheetsNumber = frameMeasures.inlineStyleSheetsNumber;
        measures.emptySrcTagNumber += frameMeasures.emptySrcTagNumber;
        if (frameMeasures.inlineJsScript.length > 0) {
            const resourceContent = {
                url: 'inline js',
                type: 'script',
                content: frameMeasures.inlineJsScript,
            };
            localRulesChecker.sendEvent('resourceContentReceived', measures, resourceContent);
        }
        if (measures.inlineJsScriptsNumber < frameMeasures.inlineJsScriptsNumber)
            measures.inlineJsScriptsNumber = frameMeasures.inlineJsScriptsNumber;

        measures.imagesResizedInBrowser = frameMeasures.imagesResizedInBrowser;

        measures.autoplayMediaCount += frameMeasures.autoplayMediaCount || 0;
        measures.lazyLoadStats = frameMeasures.lazyLoadStats || { total: 0, lazy: 0 };
        measures.preloadCount += frameMeasures.preloadCount || 0;
        measures.renderBlockingScriptsCount += frameMeasures.renderBlockingScriptsCount || 0;
        measures.externalIframesCount += frameMeasures.externalIframesCount || 0;
        if (frameMeasures.a11y) measures.a11y = frameMeasures.a11y;

        localRulesChecker.sendEvent('frameMeasuresReceived', measures);
    };

    const getNetworkMeasure = () => {
        console.log('Start network measure...');
        // only account for network traffic, filtering resources embedded through data urls
        let entries = har.entries.filter((entry) => isNetworkResource(entry));

        // Get the "mother" url
        if (entries.length > 0) measures.url = entries[0].request.url;

        measures.entries = entries;
        measures.dataEntries = har.entries.filter((entry) => isDataResource(entry)); // embeded data urls

        if (entries.length) {
            measures.nbRequest = entries.length;
            const isCss = (entry) => css.some((type) => type.test(getResponseHeaderFromResource(entry, 'content-type')));
            measures.styleSheetsNumber = new Set(entries.filter(isCss).map((entry) => entry.request.url)).size;
            entries.forEach((entry) => {
                // If chromium :
                // _transferSize represent the real data volume transfert
                // while content.size represent the size of the page which is uncompress
                if (entry.response._transferSize) {
                    measures.responsesSize += entry.response._transferSize;
                    measures.responsesSizeUncompress += entry.response.content.size;
                } else if (entry.response.content.size) {
                    // In firefox, entry.response.content.size can sometimes be undefined
                    measures.responsesSize += entry.response.content.size;
                }
            });
            localRulesChecker.sendEvent('harReceived', measures);
        }
    };

    function getResourcesMeasure() {
        resources.forEach((resource) => localRulesChecker.sendEvent('resourceContentReceived', measures, resource));
    }
}
