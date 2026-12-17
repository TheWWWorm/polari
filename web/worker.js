// Runs only for /<slug>/h-… addresses (assets.run_worker_first in wrangler.jsonc); everything else is static.
// Article sections used to be addresses of their own (/ru/minerva/h-отношения) and are now #fragments. Google
// still knows hundreds of the old ones, so they move for good (301) to their article instead of answering 404.
// Book tabs (/ru/fantazii/h-about) are real prerendered pages and are served as they are.
const SECTION = /^(?:\/(ru|en))?\/([^/]+)\/(h-[^/]*)\/?$/;

export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404) return response;
    const url = new URL(request.url);
    const old = SECTION.exec(url.pathname);
    if (!old) return response;
    const [, lang = 'ru', slug, anchor] = old;
    let path = `/${lang}/${slug}`;
    const article = await env.ASSETS.fetch(new Request(url.origin + path, { redirect: 'manual' }));
    // a renamed article (_redirects): go straight to its present address
    const moved = article.headers.get('Location');
    if (moved && article.status >= 300 && article.status < 400) path = new URL(moved, url).pathname;
    else if (!article.ok) return response;
    return new Response(null, { status: 301, headers: { Location: `${url.origin}${path}${url.search}#${anchor}` } });
  },
};
