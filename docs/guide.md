[English version](./guide.en.md) · [Retour au README](https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/blob/main/README.md)

# Guide d'utilisation détaillé

Manuel complet de `nr-analysis-cli` : installation, toutes les options, scénarios YAML, formats de rapport et référentiel des règles évaluées. Pour un démarrage rapide, voir le [README](https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/blob/main/README.md).

---

## Sommaire

- [Pour commencer](#pour-commencer)
  - [Démarrage rapide (5 min)](#démarrage-rapide-5-min)
  - [Prérequis](#prérequis)
  - [Installation détaillée](#installation-détaillée)
- [Usage](#usage)
  - [Analyse](#analyse)
    - [Analyse directe d'une URL](#analyse-directe-dune-url)
    - [Analyse multi-pages via fichier plat `urls.txt`](#analyse-multi-pages-via-fichier-plat-urlstxt)
    - [Analyse via fichier YAML (parcours utilisateur)](#analyse-via-fichier-yaml-parcours-utilisateur)
      - [Construction du fichier d'entrée](#construction-du-fichier-dentrée)
      - [Conditions d'attente](#conditions-dattente)
      - [Actions](#actions)
        - [click](#click)
        - [press](#press)
        - [scroll](#scroll)
        - [select](#select)
        - [text](#text)
    - [Analyse récursive (crawl)](#analyse-récursive-crawl)
    - [Commande complète](#commande-complète)
    - [Empreinte carbone — choix méthodologique](#empreinte-carbone--choix-méthodologique)
    - [Formats des rapports](#formats-des-rapports)
      - [Excel (xlsx)](#excel-xlsx)
      - [HTML](#html)
      - [InfluxDB/Grafana](#influxdbgrafana)
  - [ParseSiteMap](#parsesitemap)
  - [Flags généraux](#flags-généraux)
- [Référentiel des règles évaluées](#référentiel-des-règles-évaluées)
- [Licence et conditions d'utilisation](#licence-et-conditions-dutilisation)

---

## Pour commencer

### Démarrage rapide (5 min)

Si vous découvrez l'outil, voici les 4 étapes minimales pour produire votre premier rapport.

```bash
# 1. Installer Node.js (LTS) — https://nodejs.org/
# 2. Récupérer et installer le projet
git clone https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli.git
cd nr-analysis-cli
npm install
npm link

# 3. Auditer une URL
nr analyse --url https://isit-europe.org/fr/

# 4. Auditer plusieurs pages depuis urls.txt (fourni)
nr analyse urls.txt
```

Le rapport HTML s'ouvre dans n'importe quel navigateur (`open` sur macOS, `xdg-open` sur Linux, double-clic sur Windows).

#### Commande type — audit crawl complet d'un site français

Cas typique : crawler automatiquement un site grand public hébergé/consulté en France, avec la méthodologie calibrée ARCEP/ADEME.

```bash
nr analyse \
  --url https://www.bigben-connected.com/ \
  --recursive \
  --depth 2 \
  --max_pages 25 \
  --ci
```

| Flag             | Rôle |
| ---------------- | ---- |
| `--url <URL>`    | URL de départ (obligatoire pour `--recursive`) |
| `--recursive`    | Crawl automatique des liens internes |
| `--depth 2`      | Profondeur 2 (URL initiale + 2 niveaux) |
| `--max_pages 25` | Plafond à 25 pages analysées |
| `--ci`           | Désactive la barre de progression (sortie texte exploitable) |

Les flags `--country FRA`, `--language fr`, `--methodology negaoctet` et `--wait_until load` sont les valeurs par défaut.

Le rapport global sort dans `~/Downloads/<date>_<host>.html` (mode `--url`) ou `resultat/<date>_<host>_index.html` (mode fichier `urls.txt`).

#### Mémo — lancer une analyse sur un nouveau site

Remplacer l'URL par le site à auditer. Exemple avec `https://institutnr.org/` :

```bash
cd ~/nr-analysis-cli

nr analyse \
  --url https://institutnr.org/ \
  --recursive \
  --depth 2 \
  --max_pages 25 \
  --ci
```

Le rapport HTML est généré dans `~/Downloads/<date>_institutnr.org.html`.

Pour un audit plus large (site riche en contenu) :

```bash
nr analyse \
  --url https://institutnr.org/ \
  --recursive \
  --depth 3 \
  --max_pages 100 \
  --ci
```

**Si l'outil affiche `still loading`**, une ressource bloque le chargement. `--wait_until domcontentloaded` évite l'attente, mais les mesures varient d'un audit à l'autre :

```bash
nr analyse \
  --url https://institutnr.org/ \
  --recursive \
  --depth 2 \
  --max_pages 25 \
  --wait_until domcontentloaded \
  --ci
```

| `--wait_until`     | Quand l'utiliser |
| ------------------ | ---------------- |
| `load`             | **défaut** : attend toutes les ressources, 60 s au plus après l'arrivée du HTML |
| `domcontentloaded` | HTML seul : plus rapide, mais les pages lourdes sont mesurées avant la fin du chargement |
| `networkidle2`     | attend ≤ 2 connexions actives pendant 500 ms — bon compromis |
| `networkidle0`     | attend 0 connexion — strict, peut timeout sur sites avec polling |

---

#### Alias shell (optionnel)

Pour éviter de répéter les flags français, ajouter à `~/.zshrc` (ou `~/.bashrc`) :

```bash
alias nr-fr='nr analyse --ci'
alias nr-fr-crawl='nr analyse --ci --recursive --depth 2 --max_pages 25'
```

Puis :

```bash
nr-fr --url https://www.example.com           # audit page unique
nr-fr urls.txt                                # audit fichier de liste
nr-fr-crawl --url https://www.example.com     # crawl 25 pages depth 2
```

### Prérequis

- **[Node.js](https://nodejs.org/) 22.12 ou supérieur** (LTS recommandée). Vérifier avec `node -v`.
- **npm** (livré avec Node.js). Vérifier avec `npm -v`.
- **git** pour cloner le dépôt.
- Une connexion Internet (l'outil télécharge Chromium au premier `npm install`).

Pas besoin d'installer Chrome séparément : Puppeteer embarque sa propre version de Chromium.

### Installation détaillée

```bash
git clone https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli.git
cd nr-analysis-cli
npm install
npm link
```

- `npm install` installe les dépendances **et** Chromium (~150 Mo, premier lancement uniquement).
- `npm link` crée un lien symbolique global pour utiliser la commande `nr` depuis n'importe quel dossier.

#### Vérifier l'installation

```bash
nr --help
```

Vous devez voir la liste des commandes (`analyse`, `parseSitemap`).

#### Mettre à jour l'outil

Dans le dossier du projet :

```bash
node -v        # 22.12 ou plus récent
git pull
npm install    # met à jour les dépendances, Chromium et le bundle
```

Lisez ensuite le [journal des modifications](https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/blob/main/CHANGELOG.md). Sa rubrique
« Attention » signale ce qui change dans vos notes ou votre installation.

Pour passer de la version 1.x à la 2.0.0 :

1. Installez Node.js 22.12 ou plus récent, sur votre poste et dans votre CI.
2. Lancez les commandes ci-dessus. Les options et les fichiers YAML ne changent pas.
3. Refaites un audit de référence. La note de la règle `OptimizeBitmapImages` peut
   baisser : ne comparez pas vos nouveaux résultats aux anciens.

Pour passer à la 2.1.0, refaites aussi un audit de référence. Des notes changent
dans les deux sens, sans que votre site ait changé. L'outil refuse maintenant un
code pays ou un `--format` inconnu.

#### Résolution des problèmes courants

| Problème | Solution |
| -------- | -------- |
| `nr: command not found` après `npm link` | Sur Linux/macOS, ajouter `$(npm prefix -g)/bin` au `PATH`, ou relancer le terminal. Sur Windows, utiliser PowerShell en mode administrateur. |
| `EACCES` lors du `npm link` | `sudo npm link` (ou configurer un préfixe npm utilisateur — voir [npm docs](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally)). |
| Chromium ne se télécharge pas | Réessayer avec `PUPPETEER_DOWNLOAD_HOST=https://storage.googleapis.com npm install`. |
| Erreur `SSL` sur un site interne | Sans secret à envoyer, l'outil accepte tous les certificats. Avec `--login`, `--headers`, un mot de passe dans l'URL ou une action `text`, `select` ou `press`, il exige un certificat valide. |
| Erreur au lancement après une mise à jour | Vérifier `node -v` : il faut Node.js 22.12 ou plus récent. Relancer ensuite `npm install`. |

---

## Usage

### Analyse

#### Analyse directe d'une URL

La manière la plus rapide d'analyser un site :

```bash
nr analyse --url https://www.example.com
```

L'outil enregistre le rapport HTML dans `~/Downloads/<date>_<host>.html`, avec une page de détail `<date>_<host>_0.html`.

Options utiles en mode `--url` :

```bash
nr analyse --url https://www.example.com --output /tmp/rapport.html --format html
```

#### Analyse multi-pages via fichier plat `urls.txt`

C'est la manière la plus simple d'auditer un lot de pages : une URL par ligne dans un fichier texte. Le rapport global agrège les moyennes, les **classements meilleures/pires pages** (environnement et accessibilité) et conserve le détail de chaque page.

##### 1. Compléter `urls.txt`

Un fichier d'exemple est fourni à la racine du dépôt (`urls.txt`). Format :

```
# Les commentaires commencent par #
# Une URL par ligne, lignes vides ignorées

https://www.example.com/
https://www.example.com/produits
https://www.example.com/contact
```

Règles :
- 1 URL par ligne, sans guillemets ni séparateurs
- un `#` en début de ligne ou après un espace ouvre un commentaire ; dans une URL, il fait partie de l'adresse (`https://www.example.com/#/panier`)
- les lignes vides sont ignorées
- les URLs doivent inclure le protocole (`https://`)

##### 2. Lancer l'audit

```bash
nr analyse urls.txt
```

Sorties générées dans le dossier `resultat/` à la racine du dépôt :

Les fichiers sont préfixés par la date (`YYYYMMDDHHMM`) et le hostname du premier site afin de ne pas écraser les audits précédents.

| Fichier | Contenu |
| ------- | ------- |
| `resultat/<date>_<host>_index.html` | Rapport global : moyennes env + social + cyber + serveur, KPIs CO₂ / eau / énergie pour 1 M visites, classements top/flop, table des pages |
| `resultat/<date>_<host>_<n>.html` (`_<nom>` en plus si le scénario a un nom) | Rapport détaillé de chaque page auditée (a11y, bonnes pratiques, étapes, contrôles cyber + serveur) |

Exemple : `resultat/202605120945_isit-europe.org_index.html`

Ouvrir le rapport :

```bash
open resultat/index.html       # macOS
xdg-open resultat/index.html   # Linux
```

##### 3. Options utiles

```bash
# Ajuster le nombre de pages affichées dans les classements
nr analyse urls.txt --worst_pages 10

# Audit mobile
nr analyse urls.txt --mobile

# Rapport en anglais
nr analyse urls.txt --language en
```

#### Analyse via fichier YAML (parcours utilisateur)

Pour définir des **parcours utilisateur** (clic, saisie, login, scroll), créez un fichier YAML :

```bash
nr analyse url.yaml results.html
```

Un exemple de fichier est disponible dans le dossier `samples/`.

##### Construction du fichier d'entrée

Le fichier `<url_input_file>` liste les URL à analyser au format YAML.

| Paramètre           | Type    | Obligatoire | Description                                                         |
| ------------------- | ------- | ----------- | ------------------------------------------------------------------- |
| `url`               | string  | Oui         | URL de la page à analyser                                           |
| `name`              | string  | Non         | Nom affiché dans le rapport                                         |
| `waitForSelector`   | string  | Non         | Attend que l'élément HTML défini par le sélecteur CSS soit visible  |
| `waitForXPath`      | string  | Non         | Attend que l'élément HTML défini par le XPath soit visible          |
| `waitForNavigation` | string  | Non         | Attend la fin du chargement. Valeurs : `load`, `domcontentloaded`, `networkidle0`, `networkidle2` |
| `waitForTimeout`    | int     | Non         | Attend X ms                                                         |
| `screenshot`        | string  | Non         | Réalise une capture d'écran de la page (même en cas d'erreur)       |
| `actions`           | list    | Non         | Réalise une suite d'actions avant d'analyser la page                |

##### Conditions d'attente

Le paramètre `waitForNavigation` exploite les fonctionnalités de Puppeteer :

- `load` : navigation terminée quand l'événement `load` est déclenché.
- `domcontentloaded` : navigation terminée quand `DOMContentLoaded` est déclenché.
- `networkidle0` : pas plus de 0 connexion réseau pendant 500 ms.
- `networkidle2` : pas plus de 2 connexions réseau pendant 500 ms.

Par défaut (aucun `waitFor` défini), l'outil attend l'événement `load`.

Exemple de fichier `url.yaml` :

```yaml
- name: 'Page d'accueil'
  url: 'https://www.example.com/'

- name: 'À propos'
  url: 'https://www.example.com/about'
  waitForSelector: '#main-content'
  screenshot: 'results/screenshots/about.png'

- url: 'https://www.example.com/contact'
  waitForXPath: '//h1'
```

##### Actions

Les actions permettent de définir un parcours utilisateur avant l'analyse.

| Paramètre           | Type    | Obligatoire | Description                                                                 |
| ------------------- | ------- | ----------- | --------------------------------------------------------------------------- |
| `name`              | string  | Non         | Nom de l'action                                                             |
| `type`              | string  | Oui         | Type : `click`, `press`, `scroll`, `select`, `text`                         |
| `element`           | string  | Non         | Sélecteur CSS de l'élément DOM cible                                        |
| `pageChange`        | boolean | Non         | Si `true`, l'action déclenche un changement de page. Défaut : `false`       |
| `timeoutBefore`     | int     | Non         | Temps d'attente avant l'action (ms). Défaut : 1000                          |
| `waitForSelector`   | string  | Non         | Attend que le sélecteur CSS soit visible après l'action                     |
| `waitForXPath`      | string  | Non         | Attend que le XPath soit visible après l'action                             |
| `waitForNavigation` | string  | Non         | Attend la fin du chargement après l'action                                  |
| `waitForTimeout`    | int     | Non         | Attend X ms après l'action                                                  |
| `screenshot`        | string  | Non         | Capture d'écran après l'action (même en cas d'erreur)                       |

###### click

Simule un clic sur un élément de la page.

| Paramètre | Type   | Obligatoire | Description                            |
| --------- | ------ | ----------- | -------------------------------------- |
| `element` | string | Oui         | Sélecteur CSS de l'élément à cliquer   |

```yaml
- name: 'Exemple avec clic'
  url: 'https://www.example.com/'
  actions:
    - name: 'Ouvrir le menu'
      type: 'click'
      element: 'button[aria-label="Menu"]'
      pageChange: true
      waitForSelector: '#nav-menu'
```

###### press

Simule l'appui sur une touche du clavier.

| Paramètre | Type   | Obligatoire | Description                                             |
| --------- | ------ | ----------- | ------------------------------------------------------- |
| `key`     | string | Oui         | Touche clavier reconnue par Puppeteer (ex. `Enter`, `Tab`) |

```yaml
- name: 'Exemple avec touche'
  url: 'https://www.example.com/'
  actions:
    - name: 'Valider avec Entrée'
      type: 'press'
      key: 'Enter'
      waitForTimeout: 1500
```

###### scroll

Simule le défilement vers le bas de la page.

```yaml
- name: 'Page avec scroll'
  url: 'https://www.example.com/'
  actions:
    - name: 'Scroll automatique'
      type: 'scroll'
```

###### select

Simule la sélection de valeurs dans une liste déroulante.

| Paramètre | Type   | Obligatoire | Description                                              |
| --------- | ------ | ----------- | -------------------------------------------------------- |
| `element` | string | Oui         | Sélecteur CSS du `<select>`                              |
| `values`  | list   | Oui         | Liste des valeurs à sélectionner                         |

```yaml
- name: 'Exemple avec select'
  url: 'https://www.example.com/'
  actions:
    - name: 'Choisir une catégorie'
      type: 'select'
      element: '#category'
      values: ['technology']
```

###### text

Simule la saisie de texte dans un champ de formulaire.

| Paramètre | Type   | Obligatoire | Description                            |
| --------- | ------ | ----------- | -------------------------------------- |
| `element` | string | Oui         | Sélecteur CSS du champ                 |
| `content` | string | Oui         | Texte à saisir                         |

Avec les actions `text`, `select` et `press`, comme avec un mot de passe dans l'URL, l'outil exige un certificat HTTPS valide.

```yaml
- name: 'Formulaire de contact'
  url: 'https://www.example.com/contact'
  actions:
    - name: 'Saisir l'email'
      type: 'text'
      element: '#email'
      content: 'test@example.com'
      timeoutBefore: 1000
```

#### Analyse récursive (crawl)

L'outil peut crawler automatiquement les liens internes d'un site à partir d'une URL de départ :

```bash
nr analyse --url https://www.example.com --recursive --depth 3 --max_pages 50
```

| Option        | Description                                               | Défaut |
| ------------- | --------------------------------------------------------- | ------ |
| `--recursive` | Active le crawl des liens internes (nécessite `--url`)    | false  |
| `--depth`     | Profondeur maximale du crawl                              | 5      |
| `--max_pages` | Nombre maximum de pages à analyser                        | 200    |

Si l'URL de départ redirige vers le même site (avec ou sans `www`, ou de HTTP
vers HTTPS), le crawl continue à l'adresse d'arrivée. S'il s'agit d'un autre site,
le crawl s'arrête à cette page et affiche l'adresse à relancer : vos en-têtes ne
doivent pas partir vers un autre domaine.

Avec `--login`, le crawl ignore les liens dont l'adresse ou le texte annonce une
déconnexion ou une suppression, en français ou en anglais, et en affiche la
liste. Il ne reconnaît pas les autres formulations : utilisez un compte de test
sans droit de suppression.

#### Commande complète

```
nr analyse [url_input_file] [report_output_file] [options]
```

**Paramètres positionnels :**

| Paramètre            | Description                                      | Défaut          |
| -------------------- | ------------------------------------------------ | --------------- |
| `url_input_file`     | Chemin vers le fichier YAML listant les URL      | `url.yaml`      |
| `report_output_file` | Chemin du fichier de rapport généré              | `results.xlsx`  |

**Options :**

| Option                | Alias | Description                                                               | Défaut    |
| --------------------- | ----- | ------------------------------------------------------------------------- | --------- |
| `--url`               |       | URL à analyser directement (bypass du fichier YAML)                       |           |
| `--output`            | `-o`  | Chemin du rapport (utilisé avec `--url`)                                  |           |
| `--format`            | `-f`  | Format du rapport : `xlsx`, `html`, `influxdb`, `influxdbhtml`            |           |
| `--device`            | `-d`  | Terminal à émuler                                                         | `desktop` |
| `--headers`           | `-h`  | Chemin vers un fichier YAML de headers HTTP, envoyés au seul site audité (avec ou sans `www`). Certificat HTTPS valide exigé |           |
| `--headless`          |       | Mode headless du navigateur (`true`/`false`)                              | `true`    |
| `--language`          |       | Langue du rapport (`fr`, `en`)                                            | `fr`      |
| `--login`             | `-l`  | Chemin vers un fichier YAML de configuration de login. Certificat HTTPS valide exigé                     |           |
| `--max_tab`           |       | Nombre d'URL analysées en parallèle                                       | `40`      |
| `--mobile`            |       | Simule une connexion mobile (profil « Slow 4G » de Puppeteer)             | `false`   |
| `--proxy`             | `-p`  | Chemin vers un fichier YAML de configuration du proxy. Les axes sécurité et serveur affichent alors `NT` (non testé) |           |
| `--retry`             | `-r`  | Nombre d'essais supplémentaires en cas d'échec                            | `2`       |
| `--timeout`           | `-t`  | Timeout de chargement d'une URL (ms)                                      | `180000`  |
| `--worst_pages`       |       | Nombre de pages prioritaires dans le résumé                               | `5`       |
| `--worst_rules`       |       | Nombre de bonnes pratiques prioritaires dans le résumé                    | `5`       |
| `--recursive`         |       | Crawl récursif des liens internes (nécessite `--url`)                     | `false`   |
| `--depth`             |       | Profondeur maximale du crawl                                              | `5`       |
| `--max_pages`         |       | Nombre maximum de pages à crawler et analyser                             | `200`     |
| `--country`           |       | Pays du visiteur/terminal — ISO 3166-1, trois lettres (`FRA`, `USA`, `DEU`…) ou deux (`FR`). Un code inconnu arrête l'outil. Drive l'intensité carbone du segment device dans SWDM v4 | `FRA` |
| `--dc_country`        |       | Pays du datacenter/origine : ISO 3166-1, trois lettres (`FRA`) ou deux (`FR`). Un code inconnu arrête l'outil. Auto-détecté via `x-amz-cf-pop`, `cf-ray` puis IP geolocation (ipapi.co) si omis | auto |
| `--grid_device_gco2`  |       | Override intensité carbone terminal en gCO₂/kWh (plug une valeur Electricity Maps à jour). Prioritaire sur `--country`                       |           |
| `--grid_dc_gco2`      |       | Override intensité carbone datacenter en gCO₂/kWh                         |           |
| `--grid_network_gco2` |       | Override intensité carbone réseau en gCO₂/kWh                             |           |
| `--methodology`       |       | Modèle CO₂ : `negaoctet` (SWDM v4 + overhead ACV terminal calibré sur les études françaises) ou `swdm-v4` (octets transférés seuls) | `negaoctet` |
| `--grafana_link`      |       | URL du dashboard Grafana (format `influxdbhtml`)                          |           |
| `--influxdb_hostname` |       | URL de la base InfluxDB                                                   |           |
| `--influxdb_org`      |       | Nom de l'organisation InfluxDB                                            |           |
| `--influxdb_token`    |       | Token de connexion InfluxDB                                               |           |
| `--influxdb_bucket`   |       | Bucket InfluxDB                                                           |           |

#### Empreinte carbone — choix méthodologique

L'outil expose **trois indicateurs complémentaires** dans le rapport :

| Indicateur | Modèle | À quoi ça sert |
| ---------- | ------ | -------------- |
| **SWDM v4** | bytes × kWh/GB × gCO₂/kWh (Sustainable Web Design v4, Green Web Foundation) | Bilan GES, scope **livraison** (terminal + réseau + datacenter origine) |
| **EcoIndex** | formule officielle ecoindex.fr (DOM × 3, requêtes × 2, poids × 1) | Pilotage écoconception structurelle |
| **Score synthétique** | EcoIndex et SWD normalisés puis pondérés 50/50 + confidence | Score global d'une page |

Le flag `--methodology negaoctet` enrichit SWDM v4 avec un **overhead per-visit** calibré sur les études françaises (ARCEP/ADEME 2022, ADEME Base Empreinte 2024) pour capturer la part ACV terminal/lifecycle absente du modèle bytes-only. Recommandé pour un site grand public hébergé/consulté en France.

Le flag `--dc_country` (ou auto-détection via CDN/IP) dissocie l'intensité carbone du datacenter de celle du visiteur. Critique quand DC ≠ pays visiteur (ex. visiteur France + hébergement AWS Ireland).

**Terminaux supportés (`--device`) :**

`desktop`, `galaxyS9`, `galaxyS20`, `iPhone8`, `iPhone8Plus`, `iPhoneX`, `iPad`

**Exemple de `headers.yaml` :**

```yaml
accept: 'text/html,application/xhtml+xml,application/xml'
accept-encoding: 'gzip, deflate, br'
accept-language: 'fr-FR,fr;q=0.9'
```

**Exemple de `login.yaml` :**

```yaml
url: 'https://www.example.com/login'
fields:
  - selector: '#username'
    value: monlogin
  - selector: '#password'
    value: monmotdepasse
loginButtonSelector: '#btn-login'
waitForTimeout: 2000
```

L'outil attend la disparition du formulaire, dix secondes au plus après le délai
choisi. Si le formulaire reste affiché, il s'arrête avec le code 1.

**Exemple de `proxy.yaml` :**

```yaml
server: '<host>:<port>'
user: '<username>'
password: '<password>'
```

#### Formats des rapports

##### Excel (xlsx)

```bash
nr analyse url.yaml results.xlsx
# ou
nr analyse url.yaml results --format xlsx
```

Le rapport Excel contient :
- Un onglet global : moyenne de l'EcoIndex, pages et règles prioritaires à corriger.
- Un onglet par URL : EcoIndex, consommation eau/GES, tableau des bonnes pratiques.

<img src="rapport-xlsx-global.png" width="939" height="1037" loading="lazy" alt="Onglet global">

<img src="rapport-xlsx-detail-page.png" width="517" height="1042" loading="lazy" alt="Onglet page">

##### HTML

```bash
nr analyse url.yaml results.html
# ou
nr analyse --url https://www.example.com --format html
```

Le rapport HTML contient :
- Une page résumé : nombre de scénarios, erreurs, tableau récapitulatif, bonnes pratiques non respectées.
- Une page par scénario : détail des requêtes, poids, EcoIndex, eau, GES et bonnes pratiques.

<img src="report-fr.webp" width="1200" height="630" loading="lazy" alt="Page globale">

<img src="report-page-fr.webp" width="1200" height="630" loading="lazy" alt="Page scénario">

##### InfluxDB/Grafana

Envoie les données vers une instance InfluxDB pour visualisation dans Grafana :

```bash
nr analyse url.yaml --format influxdb \
  --influxdb_hostname http://localhost:8086 \
  --influxdb_org mon-org \
  --influxdb_token mon-token \
  --influxdb_bucket mon-bucket
```

Pour générer simultanément un rapport HTML avec lien Grafana :

```bash
nr analyse url.yaml results.html --format influxdbhtml \
  --influxdb_hostname http://localhost:8086 \
  --influxdb_org mon-org \
  --influxdb_token mon-token \
  --influxdb_bucket mon-bucket \
  --grafana_link http://localhost:3000/d/YoK0Xjb4k/nr-analysis
```

<img src="grafana-dashboard.webp" width="1400" height="875" loading="lazy" alt="Dashboard Grafana">

<img src="report-influxdb.webp" width="1200" height="1740" loading="lazy" alt="Rapport HTML avec InfluxDB">

---

### ParseSiteMap

Convertit une sitemap XML en fichier YAML utilisable par `nr analyse` :

```bash
nr parseSitemap https://www.example.com/sitemap.xml url.yaml
```

| Paramètre          | Description                                   | Défaut     |
| ------------------ | --------------------------------------------- | ---------- |
| `sitemap_url`      | URL de la sitemap à transformer               | *(requis)* |
| `yaml_output_file` | Chemin du fichier YAML généré                 | `url.yaml` |

### Flags généraux

| Flag   | Description                                                        |
| ------ | ------------------------------------------------------------------ |
| `--ci` | Désactive la barre de progression pour les environnements CI/CD    |

---

## Référentiel des règles évaluées

Chaque page auditée est notée sur 4 axes indépendants. Le grade global va de **A** (excellent) à **G** (très mauvais).

| Axe | Score | Source des règles |
| --- | ----- | ----------------- |
| **Environnement** | 0–100 | 37 règles d'éco-conception (RGESN, GR491, WSG) exécutées dans la page |
| **Social (a11y)** | 0–100 | 12 contrôles Tanaguru/RGAA + 5 contrôles complémentaires NR |
| **Sécurité (cyber)** | 0–100 | 14 contrôles serveur (TLS, en-têtes HTTP, cookies, DNSSEC…) |
| **Performance serveur** | 0–100 | 7 contrôles d'infrastructure (HTTP/2, compression, cache, CDN…) |

Chaque règle renvoie un **niveau de conformité** : `A` (règle respectée),
`B` (amélioration mineure) ou `C` (règle non respectée).

Le score d'un axe est la moyenne de ces niveaux, pondérée par la criticité de
chaque règle. La conversion en points diffère selon l'axe :

| Axe | A | B | C | Pondération | Fichier |
| --- | - | - | - | ----------- | ------- |
| Environnement | 1,0 | 0,6 | 0 | champ `impact` de `conf/rules.js`, de 1 à 9 | `cli-core/scoring.js` |
| Social | 1,0 | 0,5 | 0 | `CHECK_WEIGHTS`, de 2 à 5 selon la criticité WCAG | `cli-core/socialScoring.js` |
| Sécurité et performance | 1,0 | 0,5 | 0 | `SECURITY_WEIGHTS` et `SERVER_WEIGHTS`, de 1 à 5 | `cli-core/auditScoring.js` |

Les quatre axes partagent le même barème de grade :

| Score | 90+ | 75+ | 60+ | 45+ | 30+ | 15+ | < 15 |
| ----- | --- | --- | --- | --- | --- | --- | ---- |
| Grade | A | B | C | D | E | F | G |

Le grade `NT` (non testé) signale un serveur que l'outil n'a pas pu interroger.
Ces pages ne comptent pas dans la moyenne.

Le score de synthèse suit un barème plus sévère, décrit à la section 5.

L'axe environnement produit aussi un score par catégorie WSG (`Web Development`,
`UX Design`, `Hosting & Infrastructure`, `NR`), visible dans le rapport HTML.

---

### 1. Environnement — règles d'éco-conception (37)

#### 1.1 Optimisation du transfert (poids et requêtes)

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Limiter le nombre de domaines | `DomainsNumber` | Nombre de domaines contactés, celui du site compris | < 3 |
| Limiter le nombre de requêtes HTTP | `HttpRequests` | Nombre total de requêtes | < 27 |
| Compresser les ressources | `CompressHttp` | Taux de ressources servies en gzip/brotli | ≥ 95 % |
| Ajouter des en-têtes de cache | `AddExpiresOrCacheControlHeaders` | `Expires` ou `Cache-Control` sur les ressources statiques | ≥ 95 % |
| Utiliser des ETags | `UseETags` | Présence de l'en-tête `ETag` | ≥ 95 % |
| Pas de cookie pour les ressources statiques | `NoCookieForStaticRessources` | Absence de `Cookie` sur images, CSS, JS | 100 % |
| Limiter la taille des cookies | `MaxCookiesLength` | Poids par domaine | < 512 octets |
| Éviter les redirections | `NoRedirect` | Nombre de redirections HTTP rencontrées | 0 |
| Éviter les requêtes en erreur | `HttpError` | Nombre de réponses HTTP 4xx/5xx | 0 |

#### 1.2 Optimisation des assets

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Minifier les CSS | `MinifiedCss` | Taux de fichiers CSS minifiés | ≥ 95 % |
| Minifier les JS | `MinifiedJs` | Taux de fichiers JS minifiés | ≥ 95 % |
| Externaliser les CSS | `ExternalizeCss` | CSS dans un fichier `.css`, pas inline | présent |
| Externaliser les JS | `ExternalizeJs` | JS dans un fichier `.js`, pas inline | présent |
| Limiter le nombre de fichiers CSS | `StyleSheets` | Nombre de fichiers CSS chargés | < 3 |
| Valider le JavaScript | `JsValidate` | Erreurs JS détectées dans la console | 0 |

#### 1.3 Images

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Ne pas retailler dans le navigateur | `DontResizeImageInBrowser` | Images dont la taille rendue ≪ taille source | 0 |
| Ne pas télécharger des images inutilement | `ImageDownloadedNotDisplayed` | Images chargées mais non affichées | 0 |
| Éviter les `<img src="">` vides | `EmptySrcTag` | Tags `<img src="">` vides | 0 |
| Optimiser les images bitmap | `OptimizeBitmapImages` | Poids des PNG, JPEG, GIF, BMP et TIFF rapporté à leur taille en pixels, y compris les fonds CSS et `srcset` | voir ci-dessous |
| Optimiser les images SVG | `OptimizeSvg` | Compression et nettoyage des SVG | seuil interne |
| Utiliser des formats modernes | `ModernImageFormats` | Taux d'images bitmap servies en **AVIF / WebP / JPEG XL** | 100 % |
| Lazy-loading images & iframes | `LazyLoadImages` | `loading="lazy"` sur les `<img>` et `<iframe>` situés sous le premier écran ou masqués | ≥ 80 % |
| Images responsives (`srcset`) | `ResponsiveImages` | Attribut `srcset` / `sizes` ou `<picture><source>` parent, pour les images de 100 px ou plus | 100 % |

`OptimizeBitmapImages` accepte une image de moins de 10 Ko (50 Ko pour un PNG ou
un GIF). Au-delà, elle compare le poids en octets au nombre de pixels divisé
par 5, avec un minimum de 10 Ko, et signale un gain possible de plus de
500 octets. Elle signale aussi toute image de plus de 500 Ko. L'outil lit les
dimensions dans le fichier. Il ne les connaît pas pour un TIFF, ni pour une image
que Chrome n'a plus en mémoire : il ne signale alors que les fichiers de plus de
500 Ko.

#### 1.4 Polices

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Polices standards | `UseStandardTypefaces` | Poids des polices téléchargées | 0 |
| Optimiser le chargement des polices | `OptimizeFonts` | Nombre de fichiers ≤ 2 **et** poids total ≤ 100 Ko | les deux |
| Sous-ensemble (unicode-range) | `FontSubsetting` | Utilisation de `unicode-range` dans `@font-face` | 100 % |

#### 1.5 Performances de rendu

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Éviter les ressources bloquantes | `NoRenderBlockingResources` | `<script src>` classique dans `<head>` sans `async` / `defer` / `module`. Les données (`application/ld+json`) et les scripts en ligne ne comptent pas | 0 |
| Ne pas abuser des preload/prefetch | `NoExcessivePreload` | Nombre de `<link rel="preload"\|prefetch">` | ≤ 5 |
| Pas d'autoplay vidéo/audio | `NoAutoplayVideo` | Présence d'attributs `autoplay` | 0 |
| Pas de plugins navigateur | `Plugins` | `<object>`, `<embed>` (Flash, Java, Silverlight) | 0 |

#### 1.6 Confidentialité et empreinte indirecte

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Limiter les scripts de tracking | `TrackingScripts` | Domaines connus (Google, Meta, TikTok, Snap, Pinterest, Reddit, OneTrust, Cookiebot…) | 0 |
| Limiter les iframes tierces | `NoExternalIframes` | iframes vers des domaines tiers | 0 |
| Pas de widgets sociaux officiels | `SocialNetworkButton` | Présence X/Twitter, LinkedIn badges, Facebook Like, etc. | 0 |

#### 1.7 Adaptation à l'utilisateur

| Règle | ID | Ce qu'elle mesure | Critère de réussite |
| ----- | -- | ----------------- | ------------------- |
| Print CSS | `PrintStyleSheet` | Feuille de style avec l'attribut `media="print"`, ou règle `@media print` dans le CSS. Le contrôle ne lit pas les règles d'une feuille d'un autre domaine | présent |
| Respect `prefers-reduced-motion` | `ReducedMotion` | `@media (prefers-reduced-motion)` dans le CSS | présent |
| Support du mode sombre | `DarkModeSupport` | `<meta name="color-scheme">` **ou** `color-scheme` CSS sur `:root` | présent |
| Sous-titres vidéo | `VideoSubtitles` | `<track kind="captions\|subtitles">` sur chaque `<video>` | tous |

---

### 2. Social — accessibilité (17 contrôles)

#### 2.1 Tanaguru / RGAA (12)

| Contrôle | ID | Ce qu'il vérifie |
| -------- | -- | ---------------- |
| Alternatives textuelles | `ImgAlt` | Toutes les `<img>` non décoratives portent un attribut `alt` |
| Langue du document | `DocumentLanguage` | `<html lang="...">` présent et valide |
| Titre de page | `PageTitle` | `<title>` non vide, distinct entre pages |
| Structure des titres | `HeadingStructure` | Un seul `<h1>`, hiérarchie h1-h6 sans saut ; en échec à partir de trois sauts |
| Étiquettes de formulaire | `FormLabel` | Chaque champ a un `<label>` ou `aria-label` |
| Intitulés de liens | `LinkText` | Pas de « cliquez ici », « en savoir plus » seuls |
| Nom des boutons | `ButtonName` | Texte, `aria-label`, `aria-labelledby`, `title` ou image avec `alt` sur tout `<button>` |
| Landmarks ARIA | `Landmarks` | `<main>`, `<nav>`, `<header>`, `<footer>` ou rôles équivalents |
| En-têtes de tableau | `TableHeaders` | `<th>` dans les tableaux de données |
| Contraste des couleurs | `ColorContrast` | Ratio ≥ 4.5:1 (texte normal) / 3:1 (grand texte). Le contrôle ignore les textes posés sur une image ou un dégradé, et ceux réservés aux lecteurs d'écran |
| Titre des iframes | `IframeTitle` | Attribut `title` sur chaque `<iframe>` |
| Ordre de tabulation | `TabIndex` | Pas de `tabindex` > 0 |

#### 2.2 Contrôles NR complémentaires (5)

| Contrôle | ID | Ce qu'il vérifie |
| -------- | -- | ---------------- |
| `font-display: swap` | `FontDisplaySwap` | Évite le FOIT (texte invisible pendant le chargement) |
| Preload des polices critiques | `FontPreload` | `<link rel="preload" as="font">` pour polices `font-display: swap` |
| Sous-ensemble de polices | `FontSubset` | Présence d'`unicode-range` |
| Bandeau consentement | `ConsentBanner` | Bandeau de consentement connu, si la page appelle un domaine tiers |
| Domaines tiers | `ThirdPartyCookies` | Nombre de domaines tiers appelés : aucun (A), un à trois (B), plus (C). Le contrôle ne lit pas les cookies |

---

### 3. Cyber — sécurité serveur (14 contrôles)

| Contrôle | ID | Ce qu'il vérifie | Sévérité |
| -------- | -- | ---------------- | -------- |
| Version TLS | `Tls` | TLS 1.2 ou 1.3 et certificat valide | Critique |
| HSTS | `Hsts` | En-tête `Strict-Transport-Security` ≥ 6 mois | Important |
| CSP | `Csp` | En-tête `Content-Security-Policy` présent | Important |
| X-Content-Type-Options | `XContentTypeOptions` | `nosniff` | Important |
| X-Frame-Options | `XFrameOptions` | `DENY` ou `SAMEORIGIN` (anti-clickjacking) | Important |
| Referrer-Policy | `ReferrerPolicy` | Politique restrictive | Recommandé |
| Permissions-Policy | `PermissionsPolicy` | Restriction des APIs sensibles (caméra, micro…) | Recommandé |
| Drapeaux cookies | `CookieFlags` | `Secure`, `HttpOnly`, `SameSite` sur tous les `Set-Cookie` | Critique |
| Fuite serveur | `ServerLeak` | En-tête `Server` ne révèle pas la version | Recommandé |
| security.txt | `SecurityTxt` | `/.well-known/security.txt` présent, en texte brut (RFC 9116) | Recommandé |
| Redirection HTTP→HTTPS | `HttpToHttpsRedirect` | Redirection 301 du `http://` vers `https://` | Critique |
| Cross-Origin Isolation | `CrossOriginIsolation` | COOP + CORP (protection Spectre) | Recommandé |
| DNSSEC | `Dnssec` | Zone DNS signée | Recommandé |
| OCSP Stapling | `OcspStapling` | TLS handshake court, révocation pré-signée. Validé si le certificat ne donne aucune adresse OCSP (Let's Encrypt) | Recommandé |

---

### 4. Performance serveur (7 contrôles)

| Contrôle | ID | Ce qu'il vérifie | Sévérité |
| -------- | -- | ---------------- | -------- |
| Version HTTP | `HttpVersion` | HTTP/2 ou HTTP/3 (multiplexage) | Important |
| Cache-Control | `CacheControl` | Page gardée ≥ 24 h, ou revalidée par `ETag` / `Last-Modified` | Important |
| Compression | `Compression` | gzip ou Brotli activés (Brotli recommandé) | Important |
| IPv6 DNS | `DnsIpv6` | Au moins 1 enregistrement AAAA | Recommandé |
| Redondance DNS | `DnsRedundancy` | ≥ 2 adresses dans une même famille (A ou AAAA) | Recommandé |
| TLS Resumption | `TlsResumption` | Session tickets ou session ID actifs | Recommandé |
| CDN | `Cdn` | Signature CDN détectée (Cloudflare, Fastly, OVH CDN…). Hors note | Informatif |

---

### 5. Scores et métriques calculés

#### 5.1 Les six scores

| Score | Ce qu'il mesure | Échelle |
| ----- | --------------- | ------- |
| **Score de durabilité** | règles d'éco-conception pondérées par leur impact | 0–100 (A–G) |
| **Score social** | 17 contrôles d'accessibilité pondérés par criticité WCAG | 0–100 (A–G) |
| **Score sécurité** | 14 contrôles serveur pondérés | 0–100 (A–G) |
| **Score performance serveur** | 7 contrôles d'infrastructure pondérés | 0–100 (A–G) |
| **EcoIndex** | complexité structurelle : nœuds DOM, requêtes, poids, par quantiles | 0–100 (A–G) |
| **Score de synthèse** | moyenne 50/50 de l'EcoIndex normalisé et du CO₂ SWDM v4 normalisé | 0–100 (A–G) |

Le score de synthèse croise deux modèles complémentaires. L'EcoIndex pénalise la
complexité de la page sans regarder le mix électrique. SWDM v4 pondère les
octets transférés par l'intensité carbone du réseau, l'hébergement et le taux de
cache, sans le forfait fixe de `--methodology negaoctet`. Ce score a son propre barème de grade, plus sévère que celui des axes :

| Score | 75+ | 65+ | 50+ | 35+ | 20+ | 5+ | < 5 |
| ----- | --- | --- | --- | --- | -- | --- | --- |
| Grade | A | B | C | D | E | F | G |

Il est accompagné d'un **indice de confiance**, calculé sur l'écart entre les
deux modèles : `high` sous 15 points d'écart, `medium` sous 30, `low` au-delà.
Un indice `low` signale un diagnostic à lire avec prudence, par exemple une page
légère hébergée sur un mix carboné, et le rapport explique lequel des deux
modèles tire le score vers le bas.

#### 5.2 Métriques environnementales

| Métrique | Modèle | Unité |
| -------- | ------ | ----- |
| **CO₂ par visite** | Sustainable Web Design v4 + hébergement vert (Green Web Foundation) | g CO₂eq |
| **CO₂ pondéré par le cache** | SWDM v4, part de visiteurs récurrents prise en compte | g CO₂eq |
| **Eau par visite** | SWD v4 × WUE (1,8 L/kWh, moyenne UNESCO) | cL |
| **Énergie par visite** | SWD v4 (0,30 kWh/Go transféré) | Wh |
| **CO₂, eau et énergie pour 1 M visites** | extrapolation linéaire | kg CO₂eq, L, kWh |
| **Hébergement vert** | API Green Web Foundation | booléen (A/C) |
| **Intensité carbone du terminal, du réseau et du datacenter** | table par pays, ou valeurs forcées via `--grid_*_gco2` | gCO₂/kWh |
| **Pays du datacenter** | détection par en-têtes CDN puis géolocalisation IP, ou `--dc_country` | code ISO 3166-1 alpha-3 |
| **Poids transféré** | HAR, cache navigateur et service worker désactivés | Ko |

L'EcoIndex donne en plus sa propre estimation de CO₂ et d'eau, par visite et
pour 1 million de visites, calculée selon la formule ecoindex.fr. Les deux
estimations figurent côte à côte dans le rapport.

#### 5.3 Sorties d'analyse

Au-delà des chiffres, chaque rapport multi-pages contient :

| Sortie | Contenu |
| ------ | ------- |
| **Recommandations priorisées** | phrases générées à partir des mesures : DOM trop dense, requêtes à consolider, poids à réduire, hébergement à migrer, mix électrique carboné |
| **Pires pages** | classement environnement et classement accessibilité, longueur réglable par `--worst_pages` |
| **Meilleures pages** | mêmes classements, dans l'autre sens |
| **Pires règles** | règles les plus souvent en échec sur l'ensemble du site, longueur réglable par `--worst_rules` |
| **Exemples fautifs** | pour les contrôles d'accessibilité, les éléments concrets en cause, extraits du DOM |
| **Contexte d'exécution** | date, appareil simulé, type de connexion, nombre de scénarios, timeout, nombre d'onglets, erreurs rencontrées |

---

## Licence et conditions d'utilisation

Cet outil est distribué sous licence **GNU Affero General Public License v3.0 ou ultérieure (AGPL-3.0-or-later)** — voir `LICENSE`.

Il intègre des composants dérivés de l'extension Chrome [GreenIT-Analysis](https://github.com/cnumr/GreenIT-Analysis) (Copyright © 2019 didierfred) et du projet [EcoMeter](https://gitlab.com/ecoconceptionweb/ecometer) (Copyright © 2016), tous deux sous AGPL-3.0. Voir les en-têtes de fichiers dans `nr-core/`.

### Implications AGPL pour les utilisateurs

L'usage commercial, interne ou externe, est autorisé : l'AGPL n'interdit ni la vente ni l'usage à but lucratif. Un usage interne sans redistribution ne crée aucune obligation au-delà du respect des en-têtes de copyright.

Deux cas demandent plus d'attention. Si vous déployez l'outil (modifié ou non) comme service accessible en réseau, vous devez rendre le code source disponible, avec vos modifications, à toute personne qui interagit avec ce service (clause §13 de l'AGPL). Et toute œuvre dérivée que vous redistribuez doit rester sous AGPL-3.0.

En cas de doute, le [texte officiel de l'AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html) fait foi.

### Crédits

- Algorithme EcoIndex et règles d'éco-conception : [collectif GreenIT.fr](https://collectif.greenit.fr/), [ecoindex.fr](https://www.ecoindex.fr/).
- Extension GreenIT-Analysis : [cnumr / didierfred](https://github.com/cnumr/GreenIT-Analysis).
- Modèle Sustainable Web Design v4 : [Green Web Foundation](https://www.thegreenwebfoundation.org/).
- Intégration CLI, refonte 2026, modèle de synthèse et calibrage ARCEP / ADEME : Institut du Numérique Responsable.
