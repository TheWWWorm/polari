// Runs only for the addresses in assets.run_worker_first (wrangler.jsonc); everything else is static.
// Addresses the wiki no longer links to, but Google and readers still know, move for good (301) to the page
// they show, with the detail in the #fragment: one page has one address.
//   /ru/minerva/h-отношения   -> /ru/minerva#h-отношения   (article sections and the tabs of a book)
//   /ru/map?p=faunterra       -> /ru/map#faunterra
//   /ru/relations?id=minerva  -> /ru/relations#minerva
const SECTION = /^(?:\/(ru|en))?\/([^/]+)\/(h-[^/]*)\/?$/;
const DETAIL = { map: 'p', relations: 'id' };

const move = (url) => new Response(null, { status: 301, headers: { Location: url } });

// The bare root has no language, so it is not a page: it sends each reader to their language's home (302,
// as the answer differs per reader). Were it a page, the app would turn it into the reader's language in the
// browser, and Google, which reads as an English browser, took `/` for the main copy of /en/ (and the old
// unprefixed article addresses for the main copies of the English articles).
// Order: the language the reader chose on the site (cookie), then the browser's languages, then Russian.
// Only page loads move: the app's service worker fetches /index.html for its offline copy and checks its hash,
// so its fetches (Sec-Fetch-Dest: empty) get the file itself. Crawlers send no Sec-Fetch-Dest.
const pageLoad = (request) => (request.headers.get('Sec-Fetch-Dest') ?? 'document') === 'document';

function home(request, url) {
  const chosen = /(?:^|;\s*)wiki\.language=(ru|en)\b/.exec(request.headers.get('Cookie') ?? '')?.[1];
  const asked = (request.headers.get('Accept-Language') ?? '').split(',')
    .map((part) => { const [tag, q] = part.trim().split(';q='); return [tag.toLowerCase().split('-')[0], q === undefined ? 1 : Number(q)]; })
    .filter(([tag, q]) => (tag === 'ru' || tag === 'en') && q > 0)
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  return new Response(null, {
    status: 302,
    headers: { Location: `/${chosen ?? asked ?? 'ru'}/${url.search}`, Vary: 'Accept-Language, Cookie, Sec-Fetch-Dest', 'Cache-Control': 'private, no-store' },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if ((url.pathname === '/' || url.pathname === '/index.html') && pageLoad(request)) return home(request, url);
    const name = DETAIL[/^\/(?:ru|en)\/(map|relations)\/?$/.exec(url.pathname)?.[1]];
    const detail = name && url.searchParams.get(name);
    if (detail) return move(`${url.origin}${url.pathname.replace(/\/$/, '')}#${encodeURIComponent(detail)}`);

    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404) return response;
    const old = SECTION.exec(url.pathname);
    if (!old) return response;
    const [, lang = 'ru', slug, anchor] = old;
    let path = `/${lang}/${slug}`;
    const article = await env.ASSETS.fetch(new Request(url.origin + path, { redirect: 'manual' }));
    // a renamed article (_redirects): go straight to its present address
    const moved = article.headers.get('Location');
    if (moved && article.status >= 300 && article.status < 400) path = new URL(moved, url).pathname;
    else if (!article.ok) return response;
    return move(`${url.origin}${path}${url.search}#${anchor}`);
  },
};
