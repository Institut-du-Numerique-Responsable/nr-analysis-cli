# Journal des modifications

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).
Le projet suit le [versionnage sémantique](https://semver.org/lang/fr/).

## [Non publié]

## [2.3.0] - 2026-12-29

### Retiré

- Règle `DarkModeSupport` (mode sombre). Elle demandait une déclaration
  `color-scheme` sans mesurer un gain sur la page. L'axe environnement compte
  36 règles. Les notes montent sur les sites sans thème sombre : refaites un
  audit de référence avant de comparer.

### Corrigé

- CSS d'impression : l'outil reconnaît une règle `@media print` placée dans une
  feuille de style. Il ne cherchait que l'attribut `media="print"` et
  signalait à tort son absence. Les pages concernées gagnent des points.

## [2.2.0] - 2026-12-28

### Attention

- Des notes changent sans que le site ait changé. Sécurité, serveur et
  accessibilité montent. L'environnement monte aussi, sauf sur les pages qui
  intègrent une iframe d'un autre site. Refaites un audit de référence avant de
  comparer.

### Corrigé

- Poids et requêtes : l'outil compte ce qu'une iframe d'un autre site
  télécharge (vidéo, carte, widget). Il ne voyait que la page elle-même : un
  comparateur tiers de 677 Ko comptait pour zéro. Les pages qui intègrent un
  tel contenu perdent des points.
- Contraste : l'outil ignore les textes réservés aux lecteurs d'écran et juge
  chaque texte sur l'élément qui le porte. Il signalait un contraste de 1,00
  sur des textes que personne ne voit.
- Ressources bloquantes : seuls comptent les scripts classiques chargés par
  `src` dans `<head>`. Les données `application/ld+json` et les scripts en
  ligne ne comptent plus.
- Cache du serveur : une page en `no-cache` avec `ETag` ou `Last-Modified` est
  validée. Le navigateur demande au serveur si elle a changé et reçoit une
  réponse 304 sans contenu.
- OCSP : le contrôle est validé quand le certificat ne donne aucune adresse
  OCSP, comme ceux de Let's Encrypt. Le serveur n'a rien à agrafer.
- Fuite serveur : `Server: nginx` sans numéro de version ne compte plus comme
  une fuite.
- Redondance : une adresse IPv4 et une adresse IPv6 ne comptent plus pour deux
  serveurs. Il faut deux adresses dans la même famille.

### Modifié

- CDN : le contrôle reste affiché, mais ne compte plus dans la note du
  serveur. Un site lu dans un seul pays n'en a pas besoin.

## [2.1.1] - 2026-12-28

### Corrigé

- `--recursive` avertit quand l'adresse de départ redirige vers un autre site,
  et donne l'adresse à relancer. L'audit s'arrêtait à une page sans explication.

## [2.1.0] - 2026-12-28

### Attention

- Des notes changent, dans les deux sens, sans que le site ait changé. Refaites
  un audit de référence avant de comparer.

### Corrigé

- Les règles de cache, d'ETag, de cookies et de polices contrôlent aussi WebP,
  AVIF, JPEG XL, WOFF, TTF et OTF. Un `Expires` futur suffit pour la règle de
  cache.
- L'outil reconnaît un traceur à son nom de domaine. Il prenait `microsoft.com`
  pour `t.co` et comptait Facebook deux fois.
- Accessibilité : un bouton nommé par une image ou par `aria-labelledby` est
  accepté, le contraste tient compte des fonds transparents et ignore les
  images, et trois sauts de titre donnent toujours C.
- Un certificat invalide donne C au contrôle TLS. Il donnait A.
- `--country FR` vaut `FRA`, et un code inconnu arrête l'outil. Le calcul
  prenait la moyenne mondiale.
- Une page sans domaine tiers n'a plus besoin de bandeau de consentement.
- `LazyLoadImages` ignore les images du premier écran et demande 80 % des
  autres, comme le guide l'annonce.
- `security.txt` doit être un fichier texte, et l'outil le cherche sur le bon
  port.
- Le résumé des bonnes pratiques montre la note B. Il l'affichait en vert.
- Excel : le nombre de fichiers CSS est juste, et une page en échec n'affiche
  plus `NaN`.
- `NoRedirect` compte les redirections 308.
- `--format` refuse une valeur inconnue. Un fichier YAML vide, absent ou sans
  `url` donne un message clair, et un mot de passe numérique est accepté.

### Modifié

- L'outil interroge une seule fois par site le DNS, le certificat, la
  géolocalisation et l'hébergement vert.

## [2.0.2] - 2026-12-28

### Corrigé

- Avec `--login`, le crawl n'ouvre plus les liens de déconnexion ou de
  suppression qu'il reconnaît. Il fermait la session et auditait ensuite les
  pages publiques.
- Le crawl suit une URL de départ redirigée vers le même site, par exemple vers
  `www`. Il s'arrêtait à une page.
- Une liste d'URL garde les routes `#/`. L'outil auditait l'accueil à leur place.
- `waitForNavigation` fonctionne sur une URL, une action et un login. L'attente
  commençait après le chargement et finissait en erreur.
- L'outil s'arrête avec le code 1 si le formulaire de login reste affiché. Il
  auditait les pages publiques sans le dire.
- Les « Pages prioritaires » du rapport Excel sont les moins bien notées. Le
  tableau montrait les meilleures.

## [2.0.1] - 2026-12-28

### Corrigé

- L'outil rend la main dès que le rapport est écrit. Après un audit de plus de
  vingt secondes environ, il pouvait rester ouvert et bloquer une CI.
- L'outil crée le dossier du rapport s'il n'existe pas. Il échouait à la fin de
  l'audit.

## [2.0.0] - 2026-12-28

### Attention

- L'outil demande Node.js 22.12 ou plus récent. Puppeteer 26 l'impose, et
  Node.js 18 et 20 ne reçoivent plus de correctifs.
- La note « Optimiser les images » peut baisser : l'outil mesure maintenant les
  images de fond CSS et celles de `srcset`. Il ne signalait que celles de plus
  de 500 Ko.
- Le guide décrit le passage de la version 1.x à la 2.0.0, rubrique « Mettre à
  jour l'outil ».

### Ajouté

- Démo pas à pas avec une vidéo d'une minute : l'audit réel de trois pages.

### Corrigé

- Avec `--language en`, le rapport HTML est entièrement en anglais. Les
  contrôles de sécurité et de serveur, la synthèse et les recommandations
  restaient en français.
- Les libellés de la note environnementale et du CO₂ par visite manquaient dans
  le fichier Excel et dans un tableau du rapport HTML.
- L'outil ne perd plus les dernières ressources d'une page qui finit de charger
  au moment de l'audit.

### Sécurité

- Mise à jour de Puppeteer, `sitemapper`, `chrome-har` et des dépendances
  d'`exceljs`. `npm audit` signalait 17 vulnérabilités ; il n'en signale plus.
- Retrait de `puppeteer-har`, que son auteur ne met plus à jour.

## [1.3.1] - 2026-12-27

### Sécurité

- L'outil masque aussi le mot de passe d'une URL illisible, par exemple avec un
  `#` non encodé. Il vous indique comment encoder ces caractères.

## [1.3.0] - 2026-12-27

### Modifié

- L'outil attend par défaut le chargement complet de la page (`--wait_until
  load`). Il mesurait les pages lourdes avant la fin, et leurs notes variaient
  d'un audit à l'autre. Les poids mesurés peuvent donc augmenter.
- Si une ressource bloque le chargement plus de 60 secondes, l'outil audite la
  page en l'état et affiche un avertissement.

### Sécurité

- Les messages de l'outil n'affichent plus le mot de passe ni les paramètres
  d'une URL. Ils pouvaient finir dans vos journaux de CI.
- Les rapports HTML, Excel et InfluxDB ne contiennent plus l'identifiant ni le
  mot de passe d'une URL. Si vous avez partagé un tel rapport, changez le mot de
  passe.

## [1.2.0] - 2026-12-27

### Attention

- Vos notes environnement et de synthèse vont monter sur la plupart des pages :
  nous avons corrigé deux erreurs de calcul. Ne les comparez pas à celles des
  versions 1.1.1 et antérieures.
- Les pages de détail changent de nom : `<rapport>_<n>.html`, ou
  `<rapport>_<n>_<nom>.html` pour un scénario nommé.

### Sécurité

- `--headers` envoie les en-têtes au seul site audité. Les domaines tiers
  recevaient aussi les jetons d'accès.
- Un site audité qui demande un mot de passe ne reçoit plus celui du proxy.
- L'audit tourne dans un contexte isolé. Les scripts de la page ne peuvent ni
  lire ses données ni fausser ses résultats.
- Nous avons mis à jour les dépendances vulnérables qui ont un correctif
  compatible.

### Corrigé

- Une règle restée à sa note par défaut compte dans le score environnement.
  Elle valait 0.
- `MinifiedJs`, `MinifiedCss`, `OptimizeSvg` et `FontSubsetting` lisent les
  fichiers externes.
- `JsValidate` compte les erreurs JavaScript que Chrome signale.
- `OptimizeBitmapImages` figure dans le rapport. Son résultat arrivait après la
  fin de l'analyse.
- Le score de synthèse exclut le forfait fixe de 1,5 g de CO₂.
- L'audit serveur porte sur l'URL finale, après redirection. Il utilise la
  session de `--login` et les en-têtes de `--headers`.
- Un serveur injoignable ou derrière un proxy reçoit la mention `NT` (non
  testé).
- DNSSEC : l'outil vérifie le nom audité, y compris sous `.co.uk` ou `.gouv.fr`.
- Le crawl ignore les ancres et s'authentifie auprès du proxy.
- L'outil applique `--wait_until`. Il ignorait sa valeur.
- `--mobile` simule une connexion mobile.
- L'outil signale une erreur quand le proxy refuse le mot de passe. Il auditait
  la page d'erreur de Chrome.
- L'outil accepte les certificats auto-signés, sauf quand vos secrets peuvent
  circuler : `--login`, `--headers`, mot de passe dans l'URL ou action
  `text`, `select` ou `press` dans un scénario.
- Vous pouvez lancer deux audits en parallèle. Chacun garde ses fichiers
  temporaires dans son propre dossier.
- Les exports InfluxDB et la commande `parseSitemap` fonctionnent de nouveau.
  Le champ InfluxDB `url` contient l'adresse de la page. Il contenait son nom.
- Le rapport Excel accepte les noms d'étape longs ou avec `/`, et indique le
  nombre de pages.
- `--url` avec `--output rapport.xlsx` produit un fichier Excel sans `--format`.
- La commande renvoie le code 1 quand elle échoue ou qu'elle n'a pu auditer
  aucune page.

### Supprimé

- Six dépendances sans usage direct et le script `npm start`, qui visait un
  fichier absent.

## [1.1.1] - 2026-11-11

### Corrigé

- `nr analyse urls.txt --format xlsx` écrit le rapport Excel dans un fichier
  `.xlsx`, et non plus dans un fichier nommé `_index.html`.

## [1.1.0] - 2026-11-11

### Corrigé

- L'analyse n'échoue plus sur les pages protégées par une CSP stricte
  (`launchAnalyse is not defined`), sans modifier leur politique (#2).
- Une ressource servie en zstd est comptée comme compressée (#3).
- La règle `Co2PerVisit` peut être satisfaite avec la méthode par
  défaut (#4).
- La sonde serveur détecte HTTP/2 et HTTP/3 au lieu d'annoncer HTTP/1.1 (#5).
- `ReducedMotion` n'échoue plus sur un site sans animation, et l'opt-in au
  mouvement est respecté (#6).

### Ajouté

- Tests de non-régression (`tests/`) lancés par `npm test` et en intégration
  continue (GitHub Actions).

### Documentation

- README français et anglais réécrits : présentation, installation et usage
  simple. Le manuel complet passe dans `docs/guide.md` et `docs/guide.en.md`.
- Guide d'architecture et de contribution, en français et en anglais
  (`docs/architecture.md`, `docs/architecture.en.md`) : découpage du code entre
  navigateur et Node, chemin d'une analyse, marche à suivre pour ajouter une
  règle ou un contrôle.
- Section « Contribuer » dans les deux README, sommaire français remis à jour.
- Ajout de ce journal des modifications et d'une politique de sécurité.
- Correction du nombre de règles d'éco-conception annoncé : 37 et non 38, dans
  les README et sur la page projet.
- Métadonnées du paquet complétées dans `package.json` (description, dépôt,
  auteur, mots-clés, version de Node requise).

## [1.0.0] - 2026-07-21

Première version publiée sous le nom nr-analysis-cli, à l'Institut du Numérique
Responsable. Le projet dérive de l'extension Chrome GreenIT-Analysis, dont il
reprend le moteur de règles exécuté dans la page.

### Ajouté

- Quatre axes d'évaluation notés indépendamment : environnement, accessibilité,
  sécurité serveur et performance serveur.
- Analyse directe d'une URL avec `--url`, sans fichier YAML, et rapport HTML
  généré dans `~/Downloads/`.
- Crawl récursif des liens internes avec `--recursive`, `--depth` et
  `--max_pages`.
- Listes d'URL en fichier plat `.txt` ou `.list`, en plus des scénarios YAML.
- 5 règles issues des Web Sustainability Guidelines : `ReducedMotion`,
  `DarkModeSupport`, `VideoSubtitles`, `ResponsiveImages`, `FontSubsetting`.
- 8 règles d'éco-conception couvrant des pratiques récentes : formats d'image
  modernes, lazy loading, scripts de tracking, autoplay, optimisation des
  polices, ressources bloquant le rendu, iframes externes, preload excessif.
- 12 contrôles d'accessibilité Tanaguru et RGAA, plus 5 contrôles
  complémentaires INR.
- Audit serveur : TLS, HSTS, CSP, HTTP/2 et HTTP/3, DNSSEC, IPv6, compression,
  politique de cache.
- Estimation carbone à deux modèles : Sustainable Web Design v4 et EcoIndex,
  avec score de synthèse et recommandations classées.
- Dissociation des intensités carbone terminal, réseau et centre de données,
  avec détection automatique du pays d'hébergement par en-têtes CDN et
  géolocalisation IP.
- Options `--country`, `--dc_country`, `--grid_device_gco2`, `--grid_dc_gco2`,
  `--grid_network_gco2` et `--methodology`.
- Option `--wait_until` pour choisir la condition de navigation Puppeteer.
- Rapports en français et en anglais avec `--language`.
- Indicateurs CO₂, eau et énergie ramenés à 1 million de visites, classements
  des pires pages et des pires règles.
- Horodatage des rapports au format `YYYYMMDDHHMM`.
- Page projet publiée sur GitHub Pages, métadonnées de citation `CITATION.cff`,
  fichiers d'indexation `llms.txt`, `robots.txt` et `sitemap.xml`.

### Modifié

- La méthodologie carbone par défaut passe à `negaoctet` : SWDM v4 complété par
  une surcouche ACV terminal calibrée sur les études ARCEP et ADEME.
- Le score de durabilité remplace l'EcoIndex comme note principale de l'axe
  environnement, l'EcoIndex restant calculé et affiché.
- Détection élargie des bonnes pratiques modernes : widgets X.com et LinkedIn,
  Brotli recommandé avant gzip, balises `<object>` et `<embed>` prises en compte
  dans la règle sur les plugins.

### Corrigé

- Cohérence de la licence AGPL-3.0-or-later entre `package.json` et les README.
- Propagation du drapeau `isGreen` dans `computeCo2`, pour un calcul correct sur
  les sites hébergés en vert.

## Avant 2026

Le dépôt reprend l'historique de GreenIT-Analysis-cli, dont la première version
remonte à mars 2021. Les évolutions antérieures à la refonte INR d'avril 2026
sont consultables dans l'historique Git.

[Non publié]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.3.0...main
[2.3.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.1.1...v2.2.0
[2.1.1]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.0.2...v2.1.0
[2.0.2]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.0.1...v2.0.2
[2.0.1]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.3.1...v2.0.0
[1.3.1]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/releases/tag/v1.0.0
