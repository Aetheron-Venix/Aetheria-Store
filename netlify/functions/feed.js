import { sanitizeProductTitle } from "../../lib/sanitizeTitle.js";

const escapeXml = (s = "") =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

export async function handler() {
  const products = []; // Replace with your loaded/stored catalog array

  const entries = products
    .filter((p) => Number(p.price) > 0 && p.image)
    .map((p) => {
      const clean = sanitizeProductTitle({
        rawTitle: p.title || "",
        caption: p.caption || "",
        category: p.category || "Accessories",
        specs: p.specs || {}
      });

      return `
        <item>
          <g:id>${escapeXml(p.id)}</g:id>
          <g:title>${escapeXml(clean.title)}</g:title>
          <g:link>${escapeXml(`https://aetheria-studio-shop.netlify.app/p/${p.id}`)}</g:link>
          <g:image_link>${escapeXml(p.image)}</g:image_link>
          <g:price>${Number(p.price).toFixed(2)} INR</g:price>
          <g:availability>in_stock</g:availability>
          <g:condition>new</g:condition>
        </item>`;
    })
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>Aetheria Studio Shop</title>
    <link>https://aetheria-studio-shop.netlify.app</link>
    <description>Product feed</description>${entries}
  </channel>
</rss>`;

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
    body: xml
  };
}
