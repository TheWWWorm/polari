// After ng build, generate article HTML and discovery metadata for each language.
// Unprefixed article and section addresses redirect (301) to their Russian page; only the home page `/`
// stays unprefixed and resolves the reader's language on startup. It is not a page of its own for search:
// its canonical is the language home it shows (/ru/ as prerendered), so it never competes with /en/.
// Old /slug/h-section addresses move to their article (worker.js), map-only places to the map (below).
// Every other address without a page of its own (/search/…, mistyped slugs) gets 404.html:
// the same app with a 404 status, so readers still land on the right page and Google drops the address.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'web', 'browser');
const read = (base, ...path) => JSON.parse(readFileSync(join(base, ...path), 'utf8'));
const ru = read(ROOT, 'src', 'site.json');
const configs = { ru, en: { ...ru, ...read(ROOT, 'src', 'site.en.json') } };
const index = {
  ru: read(OUT, 'data', 'index.json'),
  en: read(OUT, 'data', 'en', 'index.json'),
};
const shell = readFileSync(join(OUT, 'index.html'), 'utf8');
const russianDescription = shell.match(/<meta\s+name="description"\s+content="([^"]*)"/)[1];
const pathLocale = (p) => /^\/(ru|en)(?=\/|$)/.test(p);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const href = (lang, path) => `/${lang}/${path}`;
const url = (lang, path) => ru.url + href(lang, path);
// x-default is the Russian page, the home page included (`/` canonicalises to a language home)
const xDefault = (path) => url('ru', path);
// the timeline is the event category under its own name: c/event is not a separate page
const typePath = (type) => (type === 'event' ? 'chronology' : 'c/' + type);
// <lastmod> tells crawlers which pages to fetch again: the article's own date from «Что нового», or the last
// change to every page's HTML if that is later. Move PAGES_CHANGED when the prerendered pages change for search.
const PAGES_CHANGED = '2026-12-17';
const changed = new Map();
for (const { slug, date } of read(OUT, 'data', 'changes.json')) if (!(changed.get(slug) > date)) changed.set(slug, date);
const lastmod = (path) => (changed.get(path) > PAGES_CHANGED ? changed.get(path) : PAGES_CHANGED);
const urls = [];
const redirects = [];

// Site name for Google results (shown above the address instead of the bare domain).
// It is read from the home page of the subdomain, so every copy of the home page carries it.
function websiteJson(lang) {
  const names = [configs[lang].name, configs[lang === 'ru' ? 'en' : 'ru'].name].map((n) => n.replace(' · ', ' '));
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: names[0], alternateName: names.slice(1), url: ru.url + '/', inLanguage: lang })
    .replace(/</g, '\\u003c');
}

function page(lang, { path, title, description, image, type = 'website', body = '', translated = true }) {
  const name = configs[lang].name;
  const canonical = url(translated || lang === 'ru' ? lang : 'ru', path);
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${esc(canonical)}" />`,
    `<link rel="alternate" hreflang="ru" href="${esc(url('ru', path))}" />`,
    translated ? `<link rel="alternate" hreflang="en" href="${esc(url('en', path))}" />` : '',
    `<link rel="alternate" hreflang="x-default" href="${esc(xDefault(path))}" />`,
    `<meta property="og:site_name" content="${esc(name)}" />`,
    `<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'ru_RU'}" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:url" content="${esc(canonical)}" />`,
    `<meta property="og:title" content="${esc(title.replace(` · ${name}`, ''))}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    path === '' ? `<script type="application/ld+json">${websiteJson(lang)}</script>` : '',
    image ? `<meta property="og:image" content="${esc(ru.url + '/' + image)}" />` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
  ].filter(Boolean).join('\n    ');
  return shell
    .replace(/(<html\s+lang=")ru"/, `$1${lang}"`)
    .replace(/<title>[^<]*<\/title>/, '')
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, '')
    .replace(/<link rel="canonical"[^>]*>/, '')
    .replace('</head>', `    ${head}\n  </head>`)
    .replace(/<div class="boot">[^<]*<\/div>/, () => body || (lang === 'en'
      ? '<div class="boot">Loading the wiki…</div>'
      : '<div class="boot">Вики загружается…</div>'));
}

// The header switches language with a <select>, which crawlers cannot follow: prerendered pages carry a plain link too.
const otherLanguage = (lang, path) => lang === 'ru'
  ? `<a href="${href('en', path)}" hreflang="en" lang="en">English</a>`
  : `<a href="${href('ru', path)}" hreflang="ru" lang="ru">Русский</a>`;
const links = (items) => `<ul>${items.map(([path, text]) => `<li><a href="${href(...path)}">${esc(text)}</a></li>`).join('')}</ul>`;

function write(path, html) {
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

const translatedSlugs = new Set(index.en.articles.filter((a) => !a.language).map((a) => a.slug));
for (const lang of ['ru', 'en']) {
  const config = configs[lang];
  const { articles, images } = index[lang];
  const dataDir = lang === 'en' ? 'data/en' : 'data';
  const sections = [
    ...config.sections,
    ...Object.entries(config.types).filter(([t]) => t !== 'event').map(([t, l]) => [`c/${t}`, l.many, l.about]),
  ];
  // Prerendered pages carry plain links, so crawlers find every article without running the app.
  const titled = (list) => list.map((a) => [[lang, a.slug], a.title]).sort((a, b) => a[1].localeCompare(b[1], lang));
  const lists = {
    all: titled(articles),
    chronology: titled(articles.filter((a) => a.type === 'event')),
    ...Object.fromEntries(Object.keys(config.types).map((t) => [`c/${t}`, titled(articles.filter((a) => a.type === t))])),
  };
  function render(options) {
    const { path, translated } = options;
    const file = path ? path + '.html' : 'index.html';
    write(`${lang}/${file}`, page(lang, options));
    if (lang === 'ru') path ? redirects.push(`/${path} /ru/${path} 301`) : write(file, page(lang, options));
    if (lang === 'ru' || translated !== false) urls.push([url(lang, path), lastmod(path)]);
  }
  for (const a of articles) {
    const { html, infobox } = read(OUT, dataDir, 'a', a.slug + '.json');
    const { many, about } = config.types[a.type];
    const description = a.summary || about;
    const facts = infobox.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('');
    const crumbs = `<nav><a href="${href(lang, '')}">${esc(config.name)}</a> › <a href="${href(lang, typePath(a.type))}">${esc(many)}</a>${translatedSlugs.has(a.slug) ? ' · ' + otherLanguage(lang, a.slug) : ''}</nav>`;
    const body = `<main class="boot">${crumbs}<article lang="${a.language ?? lang}"><h1>${esc(a.title)}</h1><p>${esc(description)}</p>${facts ? `<dl>${facts}</dl>` : ''}${html}</article></main>`;
    const options = { path: a.slug, title: `${a.title} · ${config.name}`, description, image: images[a.image]?.src, type: 'article', body, translated: translatedSlugs.has(a.slug) };
    render(options);
    // book tabs (/slug/h-about …) are real routes: give them the book's own preview and canonical address
    if (a.type === 'book') for (const tab of ['h-glavy', 'h-about', 'h-pov', 'h-art']) {
      const html = page(lang, options);
      write(`${lang}/${a.slug}/${tab}.html`, html);
      if (lang === 'ru') redirects.push(`/${a.slug}/${tab} /ru/${a.slug}/${tab} 301`);
    }
  }
  const box = (path, title, description, list) => `<main class="boot"><nav>${otherLanguage(lang, path)}</nav><h1>${esc(title)}</h1><p>${esc(description)}</p>${list ? links(list) : ''}</main>`;
  for (const [path, title, description] of sections) {
    render({ path, title: `${title} · ${config.name}`, description, body: box(path, title, description, lists[path]) });
  }
  const about = lang === 'ru' ? russianDescription : config.about;
  const home = [...sections.map(([path, title]) => [[lang, path], title])];
  render({ path: '', title: config.name, description: about, image: images.find((i) => /map/.test(i.src))?.src, body: box('', config.name, about, home) });
  // places that exist only on the map were once linked as if they had articles (/ru/grejs)
  const slugs = new Set(articles.map((a) => a.slug));
  for (const key of Object.keys(index.ru.data.map.places)) if (!slugs.has(key)) {
    redirects.push(`/${lang}/${key} /${lang}/map?p=${key} 301`);
    if (lang === 'ru') redirects.push(`/${key} /ru/map?p=${key} 301`);
  }
  redirects.push(`/${lang}/c/event /${lang}/chronology 301`);
  if (lang === 'ru') redirects.push('/c/event /ru/chronology 301');
}

// Any other address: the app itself (it shows the page or its own "not found"), but with a 404 status and
// without a canonical address, so search engines do not take it for a copy of the home page.
write('404.html', shell
  .replace(/<link rel="canonical"[^>]*>/, '')
  .replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>'));

// Old article names (public/_redirects) go straight to the language page, without a second hop.
const aliases = readFileSync(join(OUT, '_redirects'), 'utf8').split('\n').map((l) => l.trim().split(/\s+/))
  .filter(([from, to]) => from?.startsWith('/') && to?.startsWith('/') && !pathLocale(from))
  .flatMap(([from, to, code = '301']) => ['ru', 'en'].map((lang) => `${lang === 'ru' ? from : '/en' + from} /${lang}${to} ${code}`)
    .concat(`/ru${from} /ru${to} ${code}`));
writeFileSync(join(OUT, '_redirects'), [...aliases, ...redirects].join('\n') + '\n');

write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, date]) => `  <url><loc>${esc(u)}</loc><lastmod>${date}</lastmod></url>`).join('\n')}
</urlset>
`);
write('robots.txt', `User-agent: *
Allow: /
Disallow: /search/
Disallow: /ru/search/
Disallow: /en/search/
Disallow: /random$
Disallow: /ru/random$
Disallow: /en/random$

Sitemap: ${ru.url}/sitemap.xml
`);
console.log(`pages: ${index.ru.articles.length} Russian articles, ${translatedSlugs.size} English translations, sitemap with ${urls.length} addresses, ${aliases.length + redirects.length} redirects`);
