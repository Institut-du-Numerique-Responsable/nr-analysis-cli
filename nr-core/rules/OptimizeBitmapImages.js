rulesManager.registerRule({
    complianceLevel: 'A',
    id: "OptimizeBitmapImages",
    comment: "",
    detailComment: "",

    check: function (measures) {
        let nbImagesToOptimize = 0;
        let totalMinGains = 0;
        measures.entries.forEach(entry => {
            const imageType = getImageTypeFromResource(entry);
            if (imageType === "") return;
            const url = entry.request.url;
            const size = entry.response.content.size;
            // shortcut: without dimensions (TIFF, image dropped by the browser), only files over 500 KB are reported
            const { width, height } = entry.dimensions || { width: Infinity, height: Infinity };
            const minGains = getMinOptimisationGainsForImage(width * height, size, imageType);
            if (minGains <= 500) return; // exclude small gain
            nbImagesToOptimize++;
            totalMinGains += minGains;
            const dimensions = entry.dimensions ? width + "x" + height : "";
            this.detailComment += chrome.i18n.getMessage("rule_OptimizeBitmapImages_DetailComment", [url + " , " + Math.round(size / 1000), dimensions, String(Math.round(minGains / 1000))]) + "<br>";
        });
        if (nbImagesToOptimize > 0) {
            this.complianceLevel = totalMinGains < 50000 ? 'B' : 'C';
            this.comment = chrome.i18n.getMessage("rule_OptimizeBitmapImages_Comment", [String(nbImagesToOptimize), String(Math.round(totalMinGains / 1000))]);
        }
    }
}, "harReceived");
