rulesManager.registerRule({
    complianceLevel: 'A',
    id: "JsValidate",
    comment: "",
    detailComment: "",

    check: function (measures) {
        if (measures.jsErrors.length > 0) {
            this.complianceLevel = 'C';
            this.comment = chrome.i18n.getMessage("rule_JsValidate_Comment", String(measures.jsErrors.length));
            this.detailComment = measures.jsErrors.join('<br>');
        }
    }
}, "frameMeasuresReceived");
