import { CONFIG } from "../lib/config.mjs";
import { getProduct } from "../lib/products.mjs";
import { getCategories } from "../lib/categories.mjs";
import { esc, siteUrl } from "../lib/util.mjs";
import { renderPage } from "../lib/layout.mjs";

const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");

// A real page for each product (good for Google). Built on the server so search
// engines see the product details without running any JavaScript.
export default async (req, context) => {
  const id = context?.params?.id || "";
  const p = /^[A-Za-z0-9_-]{1,40}$/.test(id) ? await getProduct(id) : null;
  if (!p || !p.active) {
    const html = renderPage({
      title: `Product not found | ${CONFIG.storeName}`,
      description: "This product is not available.",
      body: `<main class="page narrow"><h1>Product not found</h1><p class="muted">This item is no longer available.</p><p><a class="btn" href="/shop.html">Back to the shop</a></p></main>`,
    });
    return new Response(html, { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
  }

  const category = (await getCategories()).find((c) => c.slug === p.category) || null;
  const base = siteUrl(req);
  const url = `${base}/p/${p.id}`;
  const abs = (u) => (u.startsWith("/") ? base + u : u);
  const images = p.images || [];
  const desc = (p.description || `${p.title} from ${CONFIG.storeName}`).replace(/\s+/g, " ").slice(0, 300);

  const ld = {
    "@context": "https://schema.org/",
    "@type": "Product",
    name: p.title,
    description: desc,
    sku: p.id,
    ...(category ? { category: category.name } : {}),
    brand: { "@type": "Brand", name: CONFIG.storeName },
    ...(images.length ? { image: images.map(abs) } : {}),
    ...((p.details || []).length ? { additionalProperty: p.details.map((d) => ({ "@type": "PropertyValue", name: d.name, value: d.value })) } : {}),
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "INR",
      price: String(p.price),
      availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: "https://schema.org/NewCondition",
    },
  };

  const head = `
<meta property="og:type" content="product">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
${images[0] ? `<meta property="og:image" content="${esc(abs(images[0]))}">` : ""}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;

  const gallery = images.length
    ? `<div class="gallery">
        <img id="main-photo" class="main-photo" src="${esc(images[0])}" alt="${esc(p.title)}">
        ${images.length > 1 ? `<div class="thumbs">${images.map((u, i) => `<button type="button" class="thumb${i === 0 ? " on" : ""}" data-thumb="${esc(u)}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
      </div>`
    : `<div class="gallery"><div class="noimg big">No photo yet</div></div>`;

  const optionsHtml = (p.options || []).length && p.inStock
    ? `<div class="opts">${p.options
        .map(
          (g, gi) =>
            `<fieldset class="opt" data-opt="${esc(g.name)}"><legend>${esc(g.name)}</legend>${g.values
              .map((v) => `<label class="chip"><input type="radio" name="opt-${gi}" value="${esc(v)}"><span>${esc(v)}</span></label>`)
              .join("")}</fieldset>`
        )
        .join("")}</div>`
    : "";
  const detailsHtml = (p.details || []).length
    ? `<dl class="specs">${p.details.map((d) => `<div><dt>${esc(d.name)}</dt><dd>${esc(d.value)}</dd></div>`).join("")}</dl>`
    : "";

  const body = `
<main class="page product">
  <p class="crumbs"><a href="/shop.html">&larr; All products</a>${category ? ` &middot; <a href="/shop.html?cat=${esc(encodeURIComponent(category.slug))}">${esc(category.name)}</a>` : ""}</p>
  <div class="product-grid">
    ${gallery}
    <div class="product-info">
      <h1>${esc(p.title)}</h1>
      <p class="price big">${esc(inr(p.price))}</p>
      <p class="${p.inStock ? "stock in" : "stock out"}">${p.inStock ? "In stock" : "Sold out"}</p>
      ${optionsHtml}
      <div class="desc">${esc(p.description || "").replace(/\n/g, "<br>")}</div>
      ${detailsHtml}
      ${p.inStock ? `<button class="btn" type="button" data-add="${esc(p.id)}">Add to cart</button> <a class="btn ghost" href="/cart.html">View cart</a>` : `<a class="btn ghost" href="/shop.html">See other pieces</a>`}
      <p class="muted small">Free shipping above ${esc(inr(CONFIG.freeShippingAbove))}. Pay online, by UPI, or cash on delivery. <a href="/policies.html">Shipping &amp; returns</a></p>
      ${p.igPermalink ? `<p class="small"><a href="${esc(p.igPermalink)}" rel="noopener">See this post on Instagram</a></p>` : ""}
    </div>
  </div>
</main>`;

  const html = renderPage({ title: `${p.title} | ${CONFIG.storeName}`, description: desc, canonical: url, head, body });
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" } });
};

export const config = { path: "/p/:id" };
