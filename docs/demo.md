[English version](./demo.en.md) · [Guide détaillé](./guide.md) · [Retour au README](https://github.com/Institut-du-Numerique-Responsable/nr-analysis-cli/blob/main/README.md)

# Démo : auditer trois pages d'un site

Dans cet exemple, vous auditez trois pages de [institutnr.org](https://institutnr.org/),
le site de l'Institut du Numérique Responsable. Les captures viennent d'un audit
réel du 28 décembre 2026, avec la version 2.1.0.

<video controls preload="none" width="1280" height="720" style="max-width:100%;height:auto" poster="demo.jpg" src="demo.mp4">Vidéo de démonstration.</video>

[Voir la vidéo](https://institut-du-numerique-responsable.github.io/nr-analysis-cli/demo.mp4) (1 minute, 1,4 Mo, sans son, légendes à l'image)

## Refaire la démo

Installez d'abord l'outil : [prérequis et installation](./guide.md#prérequis).

**1. Listez les pages** dans un fichier `pages.txt`, une URL par ligne :

```text
# Pages clés du site de l'INR
https://institutnr.org/
https://institutnr.org/inr-tous-les-articles
https://institutnr.org/chartes-numerique-responsable-ia-responsable-inr
```

Vous trouverez cette liste dans [`docs/demo-pages.txt`](./demo-pages.txt).

**2. Lancez l'audit** :

```bash
nr analyse pages.txt
```

L'audit de la vidéo a duré 6 secondes. La durée dépend du site et de votre
connexion.

**3. Ouvrez le rapport.** L'outil l'écrit dans le dossier `resultat/` du projet. Le
fichier qui finit par `_index.html` résume l'audit.

## Lire le rapport

| Étape de la vidéo | Ce que vous voyez | Ce que vous en faites |
| ----------------- | ----------------- | --------------------- |
| Quatre notes sur 100 | 69 en environnement, 81 en accessibilité, 75 en sécurité, 63 en performance serveur | Repérer l'axe le plus faible |
| Classement des pages | La page d'accueil a la note environnementale la plus basse : 66 | Commencer par cette page |
| Empreinte | 1,56 g de CO₂e par visite, soit environ 1 556 kg pour un million de visites | Suivre l'évolution d'un audit à l'autre |
| Détail de la page d'accueil | 32 requêtes, 1 045 Ko, 467 éléments dans le DOM | Comparer avant et après une modification |
| Recommandations | Passer les images en AVIF ou WebP | Planifier la correction |
| Constats d'accessibilité | Les liens et les textes en cause, extraits de la page | Vérifier puis corriger chaque élément |
| Bonnes pratiques | La priorité, l'effort et l'impact de chaque règle | Choisir l'ordre des corrections |

L'empreinte est une estimation, calculée par un modèle. Les contrôles automatiques
ne remplacent pas un audit RGAA complet. Vos chiffres seront différents si le site a changé depuis.

## Et sur votre site ?

```bash
nr analyse --url https://votre-site.fr
```

Le [guide détaillé](./guide.md) décrit les autres usages : crawl d'un site entier,
parcours avec connexion, rapport Excel, suivi dans Grafana.
