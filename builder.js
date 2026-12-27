const fs = require('fs');

const listJs = (dir) =>
    fs
        .readdirSync(dir)
        .filter((file) => file.endsWith('.js'))
        .sort()
        .map((file) => `${dir}/${file}`);

const files = [
    './nr-core/analyseFrameCore.js',
    './nr-core/utils.js',
    './nr-core/rulesManager.js',
    ...listJs('./nr-core/rules'),
    ...listJs('./nr-core/rules/wsg'),
    ...listJs('./nr-core/a11y'),
    './nr-core/greenpanel.js',
];

fs.mkdirSync('./dist', { recursive: true });
fs.writeFileSync('./dist/nrBundle.js', files.map((file) => fs.readFileSync(file, 'utf8')).join('\n'));
console.log('build complete');
