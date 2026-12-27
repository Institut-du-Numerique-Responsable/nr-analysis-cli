const fs = require('fs');
const YAML = require('yaml');
const path = require('path');

async function parseSitemap(options) {
    // sitemapper is an ES module: require() fails or returns a namespace, depending on the Node version
    const { default: Sitemapper } = await import('sitemapper');
    const { sites } = await new Sitemapper().fetch(options.sitemap_url);
    if (sites.length === 0) {
        throw ` sitemap_url : no URL found in "${options.sitemap_url}".`;
    }
    const outputFile = path.resolve(options.yaml_output_file);
    try {
        fs.writeFileSync(outputFile, YAML.stringify(sites.map((url) => ({ url }))));
    } catch (error) {
        throw ` yaml_output_file : Path "${outputFile}" cannot be reached.`;
    }
}

module.exports = (options) =>
    parseSitemap(options).catch((e) => {
        console.error('ERROR : \n', e);
        process.exitCode = 1;
    });
