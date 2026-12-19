import { publicProducts } from "../lib/products.mjs";
import { siteUrl, xmlSafe } from "../lib/util.mjs";

export default async (req) => {
  const base = siteUrl(req);
  const products = await publicProducts();
  const urls = [
    { loc: `${base}/` },
    { loc: `${base}/shop.html` },
    { loc: `${base}/policies.html` },
    ...products.map((p) => ({ loc: `${base}/p/${p.id}`, lastmod: p.createdAt ? String(p.createdAt).slice(0, 10) : undefined })),
  ];
  const body = urls
    .map((u) => `  <url><loc>${xmlSafe(u.loc)}</loc>${u.lastmod ? `<lastmod>${xmlSafe(u.lastmod)}</lastmod>` : ""}</url>`)
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=900" } });
};

export const config = { path: "/sitemap.xml" };
