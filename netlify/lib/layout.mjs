import { CONFIG } from "./config.mjs";
import { esc } from "./util.mjs";

// Header/footer for pages that the server builds (product pages).
// The static pages in /public contain the same markup.
export function renderPage({ title, description, canonical, head = "", body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#07070d">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/css/style.css">
${head}
</head>
<body>
<header class="site-header">
  <a class="brand" href="/"><span class="mark" aria-hidden="true"></span><span>${esc(CONFIG.storeName)}</span></a>
  <nav aria-label="Main">
    <a href="/shop.html">Shop</a>
    <a href="/policies.html">Policies</a>
    <a class="cart-link" href="/cart.html">Cart <span class="count" data-cart-count>0</span></a>
  </nav>
</header>
${body}
<footer class="site-footer">
  <div>
    <strong>${esc(CONFIG.storeName)}</strong>
    <p class="muted">${esc(CONFIG.tagline)}</p>
  </div>
  <div>
    <p><a href="tel:+${esc(CONFIG.phoneDigits)}" data-phone-link><span data-phone>${esc(CONFIG.phoneDisplay)}</span></a></p>
    <p><a href="https://instagram.com/${esc(CONFIG.instagramHandle)}" rel="noopener" data-ig-link>@<span data-handle>${esc(CONFIG.instagramHandle)}</span></a></p>
  </div>
  <div>
    <p><a href="/shop.html">Shop</a> · <a href="/cart.html">Cart</a> · <a href="/policies.html">Shipping &amp; returns</a></p>
  </div>
</footer>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
<script src="/js/app.js" defer></script>
</body>
</html>`;
}
