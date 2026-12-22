// Cloudflare Worker entry. It sends each request to the same handlers the store
// used on Netlify, and runs the hourly Instagram import.
import * as admin from "./netlify/functions/admin.mjs";
import * as config from "./netlify/functions/config.mjs";
import * as feed from "./netlify/functions/feed.mjs";
import * as image from "./netlify/functions/image.mjs";
import * as order from "./netlify/functions/order.mjs";
import * as productPage from "./netlify/functions/product-page.mjs";
import * as products from "./netlify/functions/products.mjs";
import * as razorpayVerify from "./netlify/functions/razorpay-verify.mjs";
import * as razorpayWebhook from "./netlify/functions/razorpay-webhook.mjs";
import * as robots from "./netlify/functions/robots.mjs";
import * as sitemap from "./netlify/functions/sitemap.mjs";
import * as telegram from "./netlify/functions/telegram.mjs";
import { runInstagramSync } from "./netlify/lib/instagram.mjs";

// "/api/admin/*" matches anything below it; ":id" matches one path piece.
function compile(path) {
  if (path.endsWith("/*")) return { prefix: path.slice(0, -1), params: [] };
  const names = [];
  const re = new RegExp(
    "^" +
      path
        .split("/")
        .map((part) => {
          if (part.startsWith(":")) {
            names.push(part.slice(1));
            return "([^/]+)";
          }
          return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        })
        .join("/") +
      "/?$"
  );
  return { re, names };
}

const routes = [admin, config, feed, image, order, productPage, products, razorpayVerify, razorpayWebhook, robots, sitemap, telegram]
  .filter((m) => m.config?.path)
  .map((m) => ({ handler: m.default, ...compile(m.config.path) }));

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    for (const r of routes) {
      if (r.prefix !== undefined) {
        if (pathname.startsWith(r.prefix)) return r.handler(request, { params: {} });
        continue;
      }
      const m = r.re.exec(pathname);
      if (m) {
        const params = {};
        r.names.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
        return r.handler(request, { params });
      }
    }
    // Everything else is a page or file in /public.
    return env.ASSETS.fetch(request);
  },

  async scheduled(_event, _env, ctx) {
    ctx.waitUntil(
      runInstagramSync({ pages: 1 }).then((r) => console.log("Instagram sync:", JSON.stringify({ ok: r.ok, imported: r.imported })))
    );
  },
};
