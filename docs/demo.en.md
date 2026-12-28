[Version française](./demo.md) · [Detailed guide](./guide.en.md) · [Back to README](https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/blob/main/README_EN.md)

# Demo: audit three pages of a website

In this example, you audit three pages of [institutnr.org](https://institutnr.org/),
the website of the Institut du Numérique Responsable. The images come from a real
audit run on 28 December 2026 with version 2.1.0.

<video controls preload="none" width="1280" height="720" style="max-width:100%;height:auto" poster="demo.jpg" src="demo.mp4">Demo video, with French captions.</video>

[Watch the video](https://institut-du-numerique-responsable.github.io/nr-analysis-cli/demo.mp4) (1 minute, 1.4 MB, no sound, captions in French)

## Run the demo yourself

First install the tool: [prerequisites and installation](./guide.en.md#prerequisites).

**1. List the pages** in a `pages.txt` file, one URL per line:

```text
https://institutnr.org/
https://institutnr.org/inr-tous-les-articles
https://institutnr.org/chartes-numerique-responsable-ia-responsable-inr
```

You can find this list in [`docs/demo-pages.txt`](./demo-pages.txt).

**2. Run the audit**, with the report in English:

```bash
nr analyse pages.txt --language en
```

The audit in the video took 6 seconds. The time depends on the site and on your
connection.

**3. Open the report.** The tool writes it to the `resultat/` folder of the project.
The file that ends with `_index.html` sums up the audit.

## Read the report

| Step in the video | What you see | What you do with it |
| ----------------- | ------------ | ------------------- |
| Four scores out of 100 | 69 for environment, 81 for accessibility, 75 for security, 63 for server performance | Find the weakest axis |
| Page ranking | The home page has the lowest environmental score: 66 | Start with this page |
| Footprint | 1.56 g of CO₂e per visit, about 1,556 kg for one million visits | Follow the trend from one audit to the next |
| Home page details | 32 requests, 1,045 KB, 467 DOM elements | Compare before and after a change |
| Recommendations | Convert the images to AVIF or WebP | Plan the fix |
| Accessibility findings | The links and texts at fault, taken from the page | Check, then fix each element |
| Best practices | The priority, effort and impact of each rule | Choose the order of the fixes |

The footprint is an estimate from a model. Automated checks do not replace a full
accessibility audit. Your figures will differ if the site has changed since.

## On your own site

```bash
nr analyse --url https://your-site.com --language en
```

The [detailed guide](./guide.en.md) covers the other uses: crawling a whole site,
journeys with a login, Excel reports, tracking in Grafana.
