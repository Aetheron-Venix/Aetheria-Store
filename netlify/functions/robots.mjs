import { siteUrl } from "../lib/util.mjs";

export default async (req) =>
  new Response(
    `User-agent: *\nAllow: /\nDisallow: /owner/\nDisallow: /api/\nDisallow: /cart.html\n\nSitemap: ${siteUrl(req)}/sitemap.xml\n`,
    { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } }
  );

export const config = { path: "/robots.txt" };
