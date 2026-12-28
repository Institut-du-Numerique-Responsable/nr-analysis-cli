#!/usr/bin/env node
'use strict';
const yargs = require('yargs');
const { hideBin } = require('yargs/helpers');
const sizes = require('./sizes.js');

yargs(hideBin(process.argv))
    .command(
        'analyse [url_input_file] [report_output_file]',
        'Run the analysis',
        (yargs) => {
            yargs
                .positional('url_input_file', {
                    describe: 'YAML file path listing all URL',
                    default: 'url.yaml',
                })
                .positional('report_output_file', {
                    describe: 'Report output file path',
                    default: 'results.xlsx',
                })
                .option('url', {
                    type: 'string',
                    description: 'URL to analyse directly (bypasses url_input_file)',
                })
                .option('output', {
                    alias: 'o',
                    type: 'string',
                    description: 'Report output file path (used with --url)',
                })
                .option('grafana_link', {
                    description: 'Grafana link to display in HTML report when using influxdbhtml format',
                    type: 'string',
                    default: '',
                })
                .option('device', {
                    alias: 'd',
                    description: 'Hardware to simulate',
                    choices: Object.keys(sizes),
                    default: 'desktop',
                })
                .option('format', {
                    alias: 'f',
                    type: 'string',
                    description: 'Report format',
                    choices: ['xlsx', 'html', 'influxdb', 'influxdbhtml'],
                    coerce: (format) => format?.toLowerCase(),
                })
                .option('headers', {
                    alias: 'h',
                    type: 'string',
                    description: 'Headers HTTP to configure to analyze url',
                })
                .option('headless', {
                    type: 'boolean',
                    description: 'Option to enable or disable web browser headless mode',
                    default: true,
                })
                .option('influxdb_bucket', {
                    type: 'string',
                })
                .option('influxdb_hostname', {
                    type: 'string',
                })
                .option('influxdb_org', {
                    type: 'string',
                })
                .option('influxdb_token', {
                    type: 'string',
                })
                .option('language', {
                    type: 'string',
                    description: 'Report language : Possible choices: fr, en',
                    choices: ['fr', 'en'],
                    default: 'fr',
                })
                .option('login', {
                    type: 'string',
                    alias: 'l',
                    description: 'Path to YAML file with login informations',
                })
                .option('max_tab', {
                    type: 'number',
                    description: 'Number of concurrent analysis',
                    default: 40,
                })
                .option('mobile', {
                    type: 'boolean',
                    description: 'Connection type : mobile or wired',
                    default: false,
                })
                .option('proxy', {
                    alias: 'p',
                    type: 'string',
                    description: 'Path to YAML file with proxy configuration to apply in Chromium',
                })
                .option('retry', {
                    alias: 'r',
                    type: 'number',
                    description: 'Number of retry when an analysis of a URL fail',
                    default: 2,
                })
                .option('timeout', {
                    alias: 't',
                    type: 'number',
                    description: 'Timeout for an analysis of a URL in ms',
                    default: 180000,
                })
                .option('wait_until', {
                    type: 'string',
                    choices: ['load', 'domcontentloaded', 'networkidle0', 'networkidle2'],
                    description: "When to start the audit: 'load' (default, all resources loaded, 60 s at most), 'domcontentloaded' (HTML only, faster but measures vary), 'networkidle2' (≤2 connections)",
                    default: 'load',
                })
                .option('worst_pages', {
                    type: 'number',
                    description: 'Number of displayed worst pages',
                    default: 5,
                })
                .option('worst_rules', {
                    type: 'number',
                    description: 'Number of displayed worst rules',
                    default: 5,
                })
                .option('recursive', {
                    type: 'boolean',
                    description: 'Crawl internal links recursively from --url (requires --url)',
                    default: false,
                })
                .option('depth', {
                    type: 'number',
                    description: 'Maximum crawl depth (used with --recursive)',
                    default: 5,
                })
                .option('max_pages', {
                    type: 'number',
                    description: 'Maximum number of pages to crawl and analyse (used with --recursive)',
                    default: 200,
                })
                .option('country', {
                    type: 'string',
                    description: 'ISO 3166-1 alpha-3 country code for visitor/terminal grid intensity (e.g. FRA, USA, DEU)',
                    default: 'FRA',
                })
                .option('dc_country', {
                    type: 'string',
                    description: 'ISO 3166-1 alpha-3 country for datacenter/origin grid intensity. Auto-detected via CDN headers + IP geolocation when omitted.',
                })
                .option('grid_device_gco2', {
                    type: 'number',
                    description: 'Override device grid intensity in gCO₂/kWh (e.g. plug an Electricity Maps yearly value). Takes precedence over country lookup.',
                })
                .option('grid_dc_gco2', {
                    type: 'number',
                    description: 'Override datacenter grid intensity in gCO₂/kWh.',
                })
                .option('grid_network_gco2', {
                    type: 'number',
                    description: 'Override network grid intensity in gCO₂/kWh.',
                })
                .option('methodology', {
                    type: 'string',
                    choices: ['swdm-v4', 'negaoctet'],
                    description: 'Methodology: negaoctet (default, SWDM v4 + NegaOctet/ARCEP/ADEME French LCA overhead for terminal lifecycle) or swdm-v4 (bytes-only)',
                    default: 'negaoctet',
                });
        },
        (argv) => {
            require('./commands/analyse.js')(argv);
        }
    )
    .command(
        'parseSitemap <sitemap_url> [yaml_output_file]',
        'Parse sitemap to a YAML file',
        (yargs) => {
            yargs
                .positional('sitemap_url', {
                    describe: 'URL to the sitemap.xml file',
                })
                .positional('yaml_output_file', {
                    describe: 'Output file path',
                    default: 'url.yaml',
                });
        },
        (argv) => {
            require('./commands/sitemapParser.js')(argv);
        }
    )
    .option('ci', {
        type: 'boolean',
        description: 'Disable progress bar to work with GitLab CI',
    })
    .strict()
    .demandCommand()
    .help().argv;
