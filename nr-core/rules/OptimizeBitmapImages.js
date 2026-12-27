rulesManager.registerRule({
    complianceLevel: 'A',
    id: "OptimizeBitmapImages",
    comment: "",
    detailComment: "",

    check: function (measures) {
        let nbImagesToOptimize = 0;
        let totalMinGains = 0;
        const displayed = new Map();
        for (const img of document.images) {
            // srcset makes naturalWidth depend on the screen density, so it is not the file's size in pixels.
            if (img.naturalWidth && !img.srcset && !img.closest('picture')) displayed.set(img.currentSrc, img);
        }
        measures.entries.forEach(entry => {
            const imageType = getImageTypeFromResource(entry);
            if (imageType === "") return;
            const url = entry.request.url;
            const size = entry.response.content.size;
            const img = displayed.get(url);
            // shortcut: CSS backgrounds and srcset images have unknown dimensions, only those over 500 KB are reported. Decode the file if that is not enough.
            const pixels = img ? img.naturalWidth * img.naturalHeight : Infinity;
            const minGains = getMinOptimisationGainsForImage(pixels, size, imageType);
            if (minGains <= 500) return; // exclude small gain
            nbImagesToOptimize++;
            totalMinGains += minGains;
            const dimensions = img ? img.naturalWidth + "x" + img.naturalHeight : "";
            this.detailComment += chrome.i18n.getMessage("rule_OptimizeBitmapImages_DetailComment", [url + " , " + Math.round(size / 1000), dimensions, String(Math.round(minGains / 1000))]) + "<br>";
        });
        if (nbImagesToOptimize > 0) {
            this.complianceLevel = totalMinGains < 50000 ? 'B' : 'C';
            this.comment = chrome.i18n.getMessage("rule_OptimizeBitmapImages_Comment", [String(nbImagesToOptimize), String(Math.round(totalMinGains / 1000))]);
        }
    }
}, "harReceived");
