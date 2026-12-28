const ProgressBar = require('progress');

/**
 * Initialize new progress bar
 */
function createProgressBar(options, total, progressText, defaultText) {
    let progressBar;
    if (!options.ci) {
        progressBar = new ProgressBar(
            ` ${progressText}       [:bar] :percent     Remaining: :etas     Time: :elapseds`,
            {
                complete: '=',
                incomplete: ' ',
                width: 40,
                total: total,
            }
        );
        progressBar.tick();
    } else {
        console.log(`${defaultText}`);
    }

    return progressBar;
}

function scoreToGrade(score) {
    if (score >= 90) return 'A';
    if (score >= 75) return 'B';
    if (score >= 60) return 'C';
    if (score >= 45) return 'D';
    if (score >= 30) return 'E';
    if (score >= 15) return 'F';
    return 'G';
}

// Run `fn` once per key and share its answer. A null answer (no reply) is not kept.
function once(cache, key, fn) {
    if (!cache.has(key)) {
        cache.set(key, fn().then((result) => {
            if (result === null) cache.delete(key);
            return result;
        }));
    }
    return cache.get(key);
}

module.exports = {
    once,
    createProgressBar,
    scoreToGrade,
};
