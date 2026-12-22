// Cloudflare Worker entry: routes every request to the matching Netlify function handler,
// so the per-function `export const config = { path }` routing moves here in one place.
// Static files in /public are served by the Workers Assets binding before this runs.

import configFn from "./netlify/functions/config.mjs";
import productsFn from "./netlify/functions/products.mjs";
import orderFn from "./netlify/functions/order.mjs";
import adminFn from "./netlify/functions/admin.mjs";
import telegramFn from "./netlify/functions/telegram.mjs";
import razorpayVerify from "./netlify/functions/razorpay-verify.mjs";
import razorpayWebhook from "./netlify/functions/razorpay-webhook.mjs";
import imageFn from "./netlify/functions/image.mjs";
import productPage from "./netlify/functions/product-page.mjs";
import feedFn from "./netlify/functions/feed.mjs";
import robotsFn from "./netlify/functions/robots.mjs";
import sitemapFn from "./netlify/functions/sitemap.mjs";
import instagramSync from "./netlify/functions/instagram-sync.mjs";

// path -> handler, in order. The two /:id routes also get a Netlify-like context.params.
const ROUTES = [
  { pattern: /^\/api\/config$/, handler: configFn },
  { pattern: /^\/api\/products$/, handler: productsFn },
  { pattern: /^\/api\/order$/, handler: orderFn },
  { pattern: /^\/api\/admin(\/|$)/, handler: adminFn },
  { pattern: /^\/api\/telegram$/, handler: telegramFn },
  { pattern: /^\/api\/razorpay-verify$/, handler: razorpayVerify },
  { pattern: /^\/api\/razorpay-webhook$/, handler: razorpayWebhook },
  { pattern: /^\/img\/([A-Za-z0-9_-]{1,80})$/, handler: imageFn, param: "id" },
  { pattern: /^\/p\/([A-Za-z0-9_-]{1,40})$/, handler: productPage, param: "id" },
  { pattern: /^\/feed\.xml$/, handler: feedFn },
  { pattern: /^\/robots\.txt$/, handler: robotsFn },
  { pattern: /^\/sitemap\.xml$/, handler: sitemapFn },
];

// public/_headers only reaches static asset responses, so function responses carry
// the same headers here (netlify.toml applied them to every response).
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
};

function secured(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    for (const route of ROUTES) {
      const match = url.pathname.match(route.pattern);
      if (!match) continue;
      const context = route.param ? { params: { [route.param]: match[1] } } : {};
      try {
        return secured(await route.handler(request, context));
      } catch (err) {
        // Handlers expect to be called with a request; a thrown error here is a 500.
        return secured(new Response(JSON.stringify({ error: "Internal error." }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }));
      }
    }
    // Assets serves /public before this runs and only hands unmatched paths to us, so this is the 404.
    return secured(new Response("Not found", { status: 404 }));
  },

  async scheduled(event, env, ctx) {
    await instagramSync();
  },
};
