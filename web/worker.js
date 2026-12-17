// Runs only for the addresses in assets.run_worker_first (wrangler.jsonc); everything else is static.
// Addresses the wiki no longer links to, but Google and readers still know, move for good (301) to the page
// they show, with the detail in the #fragment: one page has one address.
//   /ru/minerva/h-отношения   -> /ru/minerva#h-отношения   (article sections and the tabs of a book)
//   /ru/map?p=faunterra       -> /ru/map#faunterra
//   /ru/relations?id=minerva  -> /ru/relations#minerva
const SECTION = /^(?:\/(ru|en))?\/([^/]+)\/(h-[^/]*)\/?$/;
const DETAIL = { map: 'p', relations: 'id' };

const move = (url) => new Response(null, { status: 301, headers: { Location: url } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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
