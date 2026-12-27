rulesManager.registerRule({
    complianceLevel: 'A',
    id: "OptimizeSvg",
    comment: "",
    detailComment: "",
    totalSizeToOptimize: 0,
    totalResourcesToOptimize: 0,
  
    check: function (measures, resourceContent) {
      if ((resourceContent.type === 'image') && isSvgUrl(resourceContent.url)) {
        if (!isSvgOptimized(resourceContent.content))
        {
          this.detailComment += chrome.i18n.getMessage("rule_OptimizeSvg_DetailComment",[resourceContent.url,String(Math.round(resourceContent.content.length / 100) / 10)]) + '<br>';
          this.totalSizeToOptimize += resourceContent.content.length;
          this.totalResourcesToOptimize++;
        }
        if (this.totalSizeToOptimize > 0) {
          if (this.totalSizeToOptimize < 20000) this.complianceLevel = 'B';
          else this.complianceLevel = 'C';
          this.comment = chrome.i18n.getMessage("rule_OptimizeSvg_Comment", String(this.totalResourcesToOptimize));
        }
      }
    }
  }, "resourceContentReceived");