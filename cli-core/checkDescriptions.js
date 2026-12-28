/*
 * Why each criterion is evaluated. Plain-language sentences shown next to
 * the result in the HTML report. Keep < 200 chars per entry.
 */

const DESCRIPTIONS = {
    // ----- Cyber security -----
    Tls: "Protocole de chiffrement entre navigateur et serveur. TLS 1.3 supprime des aller-retours, ferme des failles connues (POODLE, BEAST) et économise du calcul.",
    Hsts: "Strict-Transport-Security force le navigateur à utiliser HTTPS et bloque les attaques de rétrogradation (SSL stripping) lors de la première connexion.",
    Csp: "Content-Security-Policy déclare les sources autorisées pour scripts/styles/images. Première ligne de défense contre les injections XSS et le vol de session.",
    XContentTypeOptions: "X-Content-Type-Options: nosniff empêche le navigateur de deviner un type MIME, évitant qu'un fichier malveillant soit exécuté comme script.",
    XFrameOptions: "X-Frame-Options (ou CSP frame-ancestors) bloque l'inclusion du site dans une iframe tierce, protégeant du clickjacking.",
    ReferrerPolicy: "Referrer-Policy limite les informations sur la page d'origine envoyées aux sites tiers, protégeant la vie privée et la confidentialité d'URLs internes.",
    PermissionsPolicy: "Permissions-Policy restreint l'accès des scripts tiers aux APIs sensibles (caméra, micro, géolocalisation, paiement).",
    CookieFlags: "Les flags Secure, HttpOnly et SameSite empêchent respectivement l'envoi en clair, la lecture JS et les attaques CSRF.",
    ServerLeak: "Les en-têtes Server/X-Powered-By divulguent la pile technique exacte, facilitant la recherche de CVE pour un attaquant.",
    SecurityTxt: "/.well-known/security.txt (RFC 9116) fournit un canal de signalement pour les chercheurs en sécurité — bonne hygiène de gestion des vulnérabilités.",
    HttpToHttpsRedirect: "Toute requête HTTP doit être redirigée vers HTTPS, sinon le contenu peut être intercepté et modifié sur des réseaux non sécurisés.",
    CrossOriginIsolation: "COOP/CORP isolent l'origine en mémoire, protégeant contre les attaques Spectre et permettant des APIs avancées (SharedArrayBuffer).",
    OcspStapling: "OCSP stapling permet au serveur de fournir la preuve de non-révocation du certificat. Évite un aller-retour vers l'autorité de certification (privacy + sobriété).",
    Dnssec: "DNSSEC signe cryptographiquement les réponses DNS et empêche le cache poisoning / spoofing — base d'une infra de confiance.",

    // ----- Server NR perf -----
    Compression: "La compression Brotli/Zstd/gzip réduit jusqu'à 80% le poids transféré : moins d'énergie, moins d'eau, moins de bande passante.",
    HttpVersion: "HTTP/2 et HTTP/3 multiplexent les requêtes sur une seule connexion, suppriment les handshakes redondants et accélèrent l'affichage.",
    CacheControl: "Les en-têtes Cache-Control / ETag évitent de retélécharger les ressources statiques à chaque visite — gain énergétique majeur pour les visiteurs récurrents.",
    DnsIpv6: "Un enregistrement AAAA permet la connexion IPv6, évite le double-stack NAT et prépare la fin de l'IPv4 publique (raréfaction des ressources).",
    DnsRedundancy: "Plusieurs adresses dans une même famille (IPv4 ou IPv6) gardent le site disponible si un serveur tombe. Une adresse unique peut cacher un répartiteur : le contrôle ne le voit pas.",
    TlsResumption: "Le session ticket TLS permet de reprendre une session chiffrée sans relancer un handshake complet — économie CPU et latence.",
    Cdn: "Un CDN sert les contenus depuis le point de présence le plus proche : moins de distance parcourue par les paquets = moins d'énergie réseau. Utile pour un public dispersé ; ce contrôle ne compte pas dans la note.",

    // ----- Accessibility (Tanaguru) -----
    ImgAlt: "L'attribut alt décrit l'image aux lecteurs d'écran et s'affiche si l'image ne charge pas. RGAA 1.1 / WCAG 1.1.1.",
    DocumentLanguage: "L'attribut lang sur <html> indique aux lecteurs d'écran la bonne prononciation et améliore le SEO multilingue.",
    PageTitle: "Le <title> est le premier élément lu par un lecteur d'écran et identifie l'onglet — repère essentiel pour la navigation.",
    HeadingStructure: "Une hiérarchie h1→h6 sans saut permet la navigation au clavier et la table des matières des lecteurs d'écran.",
    FormLabel: "Chaque champ de formulaire doit être associé à un <label> pour que les lecteurs d'écran annoncent sa fonction.",
    LinkText: "Le texte d'un lien doit être explicite hors contexte. Les lecteurs d'écran proposent une liste de liens : « cliquez ici » devient illisible.",
    ButtonName: "Un bouton sans nom accessible est invisible pour les technologies d'assistance.",
    Landmarks: "Les balises <main>, <nav>, <header>, <footer> permettent aux lecteurs d'écran de sauter directement à une section.",
    TableHeaders: "Les <th> identifient les en-têtes de colonnes/lignes, permettant aux lecteurs d'écran d'annoncer la correspondance dans un tableau.",
    ColorContrast: "Un contraste insuffisant exclut les personnes malvoyantes ou en environnement lumineux fort. Seuil WCAG AA : 4.5:1.",
    IframeTitle: "L'attribut title d'une iframe annonce son contenu aux lecteurs d'écran avant qu'ils entrent dedans.",
    TabIndex: "Un tabindex positif perturbe l'ordre naturel de tabulation et désoriente les utilisateurs au clavier.",

    // ----- NR / privacy extras -----
    FontDisplaySwap: "font-display: swap affiche d'abord la police système puis remplace : évite la FOIT (texte invisible) et améliore la perception de vitesse.",
    FontPreload: "Précharger les polices critiques évite un flash de texte non stylé et accélère le rendu visuel.",
    FontSubset: "Un subset unicode-range ne charge que les caractères réellement utilisés — fichier divisé par 10 sur certaines langues.",
    ConsentBanner: "Le RGPD impose un consentement explicite avant tout cookie ou traceur non essentiel. Cette page appelle des domaines tiers : vérifiez qu'ils n'en déposent pas sans accord.",
    ThirdPartyCookies: "Chaque domaine tiers représente une fuite potentielle de données personnelles et un point de défaillance (performance + privacy).",
};

const DESCRIPTIONS_EN = {
    Tls: "Encryption protocol between browser and server. TLS 1.3 removes round trips, closes known flaws (POODLE, BEAST) and saves computation.",
    Hsts: "Strict-Transport-Security makes the browser use HTTPS and blocks downgrade attacks (SSL stripping).",
    Csp: "Content-Security-Policy lists the allowed sources for scripts, styles and images. First line of defence against XSS injection and session theft.",
    XContentTypeOptions: "X-Content-Type-Options: nosniff stops the browser from guessing a MIME type, so a malicious file does not run as a script.",
    XFrameOptions: "X-Frame-Options (or CSP frame-ancestors) stops third parties from embedding the site in an iframe and protects against clickjacking.",
    ReferrerPolicy: "Referrer-Policy limits what third-party sites learn about the page of origin. It protects privacy and internal URLs.",
    PermissionsPolicy: "Permissions-Policy restricts third-party access to sensitive APIs (camera, microphone, location, payment).",
    CookieFlags: "The Secure, HttpOnly and SameSite flags prevent, in that order, sending in clear text, reading from JS and CSRF attacks.",
    ServerLeak: "The Server and X-Powered-By headers reveal the exact technical stack and help an attacker look for CVEs.",
    SecurityTxt: "/.well-known/security.txt (RFC 9116) tells security researchers how to report a vulnerability.",
    HttpToHttpsRedirect: "Redirect all HTTP requests to HTTPS. Otherwise, others can intercept and change the content on unsecured networks.",
    CrossOriginIsolation: "COOP/CORP isolate the origin in memory, protect against Spectre attacks and allow advanced APIs (SharedArrayBuffer).",
    OcspStapling: "With OCSP stapling, the server proves that its certificate is not revoked. It saves a round trip to the certificate authority (privacy and sobriety).",
    Dnssec: "DNSSEC signs DNS answers and prevents cache poisoning and spoofing.",
    Compression: "Brotli, Zstd or gzip compression cuts the transferred weight by up to 80%: less energy, water and bandwidth.",
    HttpVersion: "HTTP/2 and HTTP/3 send many requests over one connection, remove redundant handshakes and speed up display.",
    CacheControl: "The Cache-Control and ETag headers avoid downloading static resources again on each visit: a major energy gain for returning visitors.",
    DnsIpv6: "An AAAA record allows IPv6 connections, avoids NAT and prepares for the end of public IPv4 addresses.",
    DnsRedundancy: "Several addresses in one family (IPv4 or IPv6) keep the site available when a server fails. A single address may hide a load balancer: the check cannot see it.",
    TlsResumption: "A TLS session ticket resumes an encrypted session without a full handshake: less CPU and latency.",
    Cdn: "A CDN serves content from the nearest point of presence: packets travel less, so the network uses less energy. Useful for a scattered audience; this check does not count in the score.",
    ImgAlt: "The alt attribute describes the image to screen readers and shows when the image does not load. RGAA 1.1 / WCAG 1.1.1.",
    DocumentLanguage: "The lang attribute on <html> gives screen readers the right pronunciation and improves multilingual SEO.",
    PageTitle: "The <title> is the first thing a screen reader reads. It identifies the tab and helps navigation.",
    HeadingStructure: "An h1 to h6 hierarchy without gaps allows keyboard navigation and gives screen readers a table of contents.",
    FormLabel: "Link each form field to a <label> so that screen readers announce its purpose.",
    LinkText: "The text of a link must make sense out of context. Screen readers offer a list of links, where \"click here\" means nothing.",
    ButtonName: "Assistive technologies cannot see a button without an accessible name.",
    Landmarks: "The <main>, <nav>, <header> and <footer> tags let screen readers jump straight to a section.",
    TableHeaders: "<th> cells identify the column and row headers, so screen readers can announce them in a table.",
    ColorContrast: "Low contrast excludes people with low vision or in bright light. WCAG AA threshold: 4.5:1.",
    IframeTitle: "The title attribute of an iframe tells screen readers what it contains before they enter it.",
    TabIndex: "A positive tabindex breaks the natural tab order and confuses keyboard users.",
    FontDisplaySwap: "font-display: swap shows the system font first, then replaces it. It avoids invisible text (FOIT) and feels faster.",
    FontPreload: "Preloading critical fonts avoids a flash of unstyled text and speeds up rendering.",
    FontSubset: "A unicode-range subset loads only the characters in use. The file can be 10 times smaller in some languages.",
    ConsentBanner: "The GDPR requires explicit consent before any non-essential cookie or tracker. This page calls third-party domains: check that they set none without consent.",
    ThirdPartyCookies: "Each third-party domain can leak personal data and is a point of failure (performance and privacy).",
};

function describe(id, language = 'fr') {
    return (language === 'en' ? DESCRIPTIONS_EN : DESCRIPTIONS)[id] || '';
}

module.exports = { describe, DESCRIPTIONS, DESCRIPTIONS_EN };
