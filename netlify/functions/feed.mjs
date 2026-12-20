import { CONFIG } from "../lib/config.mjs";
import { publicProducts } from "../lib/products.mjs";
import { getCategories } from "../lib/categories.mjs";
import { siteUrl, xmlSafe } from "../lib/util.mjs";

// Google Merchant Center product feed (RSS 2.0 with Google's "g:" fields).
// In Merchant Center: Products > Feeds > add feed > "Scheduled fetch" and use
//   https://YOUR-SITE/feed.xml
// Set shipping and returns in Merchant Center settings (match /policies.html).
export default async (req) => {
  const base = siteUrl(req);
  const abs = (u) => (u.startsWith("/") ? base + u : u);
  const catNames = Object.fromEntries((await getCategories()).map((c) => [c.slug, c.name]));
  const products = (await publicProducts()).filter((p) => p.price > 0 && p.images.length > 0);

  const items = products
    .map((p) => {
      const extra = p.images
        .slice(1, 10)
        .map((u) => `      <g:additional_image_link>${xmlSafe(abs(u))}</g:additional_image_link>`)
        .join("\n");
      return `    <item>
      <g:id>${xmlSafe(p.id)}</g:id>
      <g:title>${xmlSafe(p.title.slice(0, 150))}</g:title>
      <g:description>${xmlSafe((p.description || p.title).slice(0, 5000))}</g:description>
      <g:link>${xmlSafe(`${base}/p/${p.id}`)}</g:link>
      <g:image_link>${xmlSafe(abs(p.images[0]))}</g:image_link>
${extra}
      <g:availability>${p.inStock ? "in_stock" : "out_of_stock"}</g:availability>
      <g:price>${p.price.toFixed(2)} INR</g:price>
      <g:condition>new</g:condition>${catNames[p.category] ? `\n      <g:product_type>${xmlSafe(catNames[p.category])}</g:product_type>` : ""}
      <g:brand>${xmlSafe(CONFIG.storeName)}</g:brand>
      <g:identifier_exists>no</g:identifier_exists>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${xmlSafe(CONFIG.storeName)}</title>
    <link>${xmlSafe(base)}</link>
    <description>${xmlSafe(CONFIG.tagline)}</description>
${items}
  </channel>
</rss>
`;
  return new Response(xml, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=900" },
  });
};

export const config = { path: "/feed.xml" };
