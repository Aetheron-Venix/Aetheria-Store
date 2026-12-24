import crypto from "node:crypto";
import { json, clean } from "../lib/util.mjs";
import { adminConfigured, checkPassword, makeToken, isAdmin } from "../lib/auth.mjs";
import { allOrders, getOrder, saveOrder, ORDER_STATUSES, PAYMENT_STATUSES } from "../lib/orders.mjs";
import {
  allProducts,
  getProductIncludingDeleted,
  saveProduct,
  newProductId,
  normalizeProductInput,
} from "../lib/products.mjs";
import { getCategories, normalizeCategories, saveCategories } from "../lib/categories.mjs";
import { putBinary, putManyJSON, listKeys, listBinaryKeys } from "../lib/store.mjs";
import { runInstagramSync, instagramStatus, publishImageToInstagram } from "../lib/instagram.mjs";
import { getJSON } from "../lib/store.mjs";
import { tgApi, botToken, allowedChannels, instagramCaption, productFlags, stripPrices, recomputeActive } from "../lib/telegram.mjs";
import { siteUrl } from "../lib/util.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function csvCell(value) {
  let s = String(value ?? "");
  // Stops spreadsheet programs from running text such as "=1+1" typed by a customer.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}

function ordersToCsv(orders) {
  const head = [
    "Order ID", "Date", "Order status", "Payment method", "Payment status", "Items",
    "Subtotal", "Shipping", "Total", "Name", "Phone", "Email",
    "Address line 1", "Address line 2", "City", "State", "PIN code", "Customer note", "Owner note", "Razorpay payment ID",
  ];
  const rows = orders.map((o) => [
    o.id, o.createdAt, o.status, o.paymentMethod, o.paymentStatus,
    o.items.map((i) => `${i.qty} x ${i.title} (Rs ${i.price})`).join("; "),
    o.subtotal, o.shipping, o.total,
    o.customer.name, o.customer.phone, o.customer.email,
    o.customer.line1, o.customer.line2, o.customer.city, o.customer.state, o.customer.pincode,
    o.note, o.ownerNote, o.razorpay?.paymentId || "",
  ]);
  return "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const MIME_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/admin\/?/, "").replace(/\/+$/, "");
  const parts = path.split("/").filter(Boolean);
  const method = req.method;

  try {
    // ---- login (the only route that does not need a token) ----
    if (parts[0] === "login" && method === "POST") {
      if (!adminConfigured()) return json({ error: "ADMIN_PASSWORD is not set in Netlify (it needs at least 6 characters)." }, 503);
      let body = {};
      try {
        body = await req.json();
      } catch {
        /* empty */
      }
      await sleep(400); // slows down password guessing
      if (!checkPassword(body.password)) return json({ error: "Wrong password." }, 401);
      return json({ ok: true, token: makeToken() });
    }

    if (!isAdmin(req)) return json({ error: "Please log in." }, 401);

    // ---- orders ----
    if (parts[0] === "orders" && !parts[1] && method === "GET") {
      return json({ orders: await allOrders() });
    }
    if (parts[0] === "orders.csv" && method === "GET") {
      const csv = ordersToCsv(await allOrders());
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="aetheria-orders-${new Date().toISOString().slice(0, 10)}.csv"`,
          "cache-control": "no-store",
        },
      });
    }
    if (parts[0] === "orders" && parts[1] && method === "POST") {
      const order = await getOrder(parts[1]);
      if (!order) return json({ error: "Order not found." }, 404);
      const body = await req.json();
      if (body.status !== undefined) {
        if (!ORDER_STATUSES.includes(body.status)) return json({ error: "Invalid status." }, 400);
        order.status = body.status;
      }
      if (body.paymentStatus !== undefined) {
        if (!PAYMENT_STATUSES.includes(body.paymentStatus)) return json({ error: "Invalid payment status." }, 400);
        order.paymentStatus = body.paymentStatus;
        if (body.paymentStatus === "paid" && !order.paidAt) order.paidAt = new Date().toISOString();
      }
      if (body.ownerNote !== undefined) order.ownerNote = clean(body.ownerNote, 1000);
      await saveOrder(order);
      return json({ ok: true, order });
    }

    // ---- products ----
    if (parts[0] === "products" && !parts[1] && method === "GET") {
      return json({ products: await allProducts() });
    }
    if (parts[0] === "products" && !parts[1] && method === "POST") {
      const input = normalizeProductInput(await req.json());
      if (input.errors.length) return json({ error: input.errors[0] }, 400);
      const now = new Date().toISOString();
      const product = await saveProduct({
        id: await newProductId(),
        ...input.value,
        source: "manual",
        createdAt: now,
        updatedAt: now,
      });
      return json({ ok: true, product });
    }
    if (parts[0] === "products" && parts[1] && method === "PUT") {
      const existing = await getProductIncludingDeleted(parts[1]);
      if (!existing || existing.deleted) return json({ error: "Product not found." }, 404);
      const input = normalizeProductInput(await req.json(), existing);
      if (input.errors.length) return json({ error: input.errors[0] }, 400);
      const product = await saveProduct({ ...existing, ...input.value, updatedAt: new Date().toISOString() });
      return json({ ok: true, product });
    }
    if (parts[0] === "products" && parts[1] && method === "DELETE") {
      const existing = await getProductIncludingDeleted(parts[1]);
      if (!existing) return json({ error: "Product not found." }, 404);
      // Soft delete, so an Instagram post you removed is not re-imported next hour.
      await saveProduct({ ...existing, deleted: true, active: false, updatedAt: new Date().toISOString() });
      return json({ ok: true });
    }

    // ---- categories (the owner can add, rename and delete them) ----
    if (parts[0] === "categories" && !parts[1] && method === "GET") {
      return json({ categories: await getCategories() });
    }
    if (parts[0] === "categories" && !parts[1] && method === "PUT") {
      const body = await req.json();
      const input = normalizeCategories(body.categories);
      if (input.errors.length) return json({ error: input.errors[0] }, 400);
      await saveCategories(input.value);
      return json({ ok: true, categories: input.value });
    }

    // ---- photo upload (browser shrinks the photo first) ----
    if (parts[0] === "upload" && method === "POST") {
      const body = await req.json();
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl || ""));
      if (!m) return json({ error: "Please upload a JPG, PNG or WebP photo." }, 400);
      const buffer = Buffer.from(m[2], "base64");
      if (buffer.length > 4 * 1024 * 1024) return json({ error: "Photo is too large." }, 400);
      const key = `up-${Date.now().toString(36)}-${crypto.randomBytes(4).toString("hex")}`;
      await putBinary("images", key, buffer, m[1]);
      return json({ ok: true, url: `/img/${key}`, ext: MIME_EXT[m[1]] });
    }

    // ---- Instagram ----
    if (parts[0] === "instagram" && parts[1] === "status" && method === "GET") {
      return json(await instagramStatus());
    }
    if (parts[0] === "instagram" && parts[1] === "sync" && method === "POST") {
      let body = {};
      try {
        body = await req.json();
      } catch {
        /* empty */
      }
      const pages = Math.min(Math.max(Number(body.pages) || 4, 1), 8);
      return json(await runInstagramSync({ pages }));
    }

    // ---- Move everything over from the old Netlify site (safe to run again) ----
    if (parts[0] === "migrate" && method === "POST") {
      const body = await req.json().catch(() => ({}));
      const old = String(body.url || "").trim().replace(/\/+$/, "");
      if (!/^https:\/\/[a-z0-9.-]+$/i.test(old)) return json({ error: "Type the old site address, like https://aetheria-studio-shop.netlify.app" }, 400);
      const login = await fetch(old + "/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: String(body.password || "") }),
      });
      const auth = await login.json().catch(() => ({}));
      if (!login.ok || !auth.token) return json({ error: auth.error || "The old site refused that password." }, 400);
      const readOld = async (path) => {
        const r = await fetch(old + "/api/admin/" + path, { headers: { authorization: "Bearer " + auth.token } });
        if (!r.ok) throw new Error("Could not read " + path + " from the old site.");
        return r.json();
      };
      const [oldProducts, oldOrders, oldCategories] = await Promise.all([readOld("products"), readOld("orders"), readOld("categories")]);

      // Records: only the ones not here yet, so nothing you changed in the new shop is overwritten.
      const haveProducts = new Set(await listKeys("products"));
      const haveOrders = new Set(await listKeys("orders"));
      const newProducts = (oldProducts.products || []).filter((p) => p?.id && !haveProducts.has(p.id));
      const newOrders = (oldOrders.orders || []).filter((o) => o?.id && !haveOrders.has(o.id));
      await putManyJSON("products", newProducts.map((p) => [p.id, p]));
      await putManyJSON("orders", newOrders.map((o) => [o.id, o]));
      if (!(await getJSON("meta", "categories")) && Array.isArray(oldCategories.categories) && oldCategories.categories.length) {
        await saveCategories(oldCategories.categories);
      }

      // Photos: a limited number per tap, because Cloudflare's free plan limits outside calls per request.
      const wanted = new Set();
      for (const p of oldProducts.products || []) for (const u of p.images || []) if (/^\/img\/[A-Za-z0-9_-]{1,80}$/.test(u)) wanted.add(u.slice(5));
      const haveImages = new Set(await listBinaryKeys("images"));
      const missing = [...wanted].filter((k) => !haveImages.has(k));
      let copied = 0;
      for (const key of missing.slice(0, 18)) {
        try {
          const r = await fetch(old + "/img/" + key);
          if (!r.ok) continue;
          const type = (r.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
          await putBinary("images", key, await r.arrayBuffer(), type);
          copied++;
        } catch {
          /* try again on the next tap */
        }
      }
      return json({
        ok: true,
        products: newProducts.length,
        orders: newOrders.length,
        photosCopied: copied,
        photosLeft: Math.max(missing.length - copied, 0),
      });
    }

    // ---- Telegram: connect, and the approval queue for Instagram ----
    if (parts[0] === "telegram" && parts[1] === "status" && method === "GET") {
      return json({
        tokenSet: Boolean(botToken()),
        secretSet: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
        channels: allowedChannels(),
        unknownChat: await getJSON("meta", "tg-unknown-chat"),
        lastUpdate: await getJSON("meta", "tg-last-update"),
      });
    }
    if (parts[0] === "telegram" && parts[1] === "setup" && method === "POST") {
      if (!process.env.TELEGRAM_WEBHOOK_SECRET) return json({ error: "Add TELEGRAM_WEBHOOK_SECRET in Netlify first (any long random text), then redeploy." }, 400);
      await tgApi("setWebhook", {
        url: siteUrl(req) + "/api/telegram",
        secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
        allowed_updates: ["channel_post", "message"],
        // One update at a time, so photos of an album cannot overwrite each other's caption.
        max_connections: 1,
      });
      return json({ ok: true });
    }
    // ---- Posts: every product, ready to share or post to Instagram ----
    if (parts[0] === "queue" && !parts[1] && method === "GET") {
      const base = siteUrl(req);
      const rows = (await allProducts())
        .filter((p) => (p.images || []).length && p.igStatus !== "rejected" && !p.queueHidden)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return json({
        items: rows.map((p) => ({
          id: p.id,
          title: p.title,
          images: p.images,
          kind: p.kind || "photo",
          posted: p.igStatus === "posted",
          error: p.igStatus === "failed" ? p.igError : "",
          rightsConfirmed: Boolean(p.rightsConfirmed),
          caption: p.queueCaption || instagramCaption(p, base),
          ...productFlags(p),
        })),
      });
    }
    if (parts[0] === "queue" && parts[1] && method === "POST") {
      const p = await getProductIncludingDeleted(parts[1]);
      if (!p || p.deleted) return json({ error: "Item not found." }, 404);
      const body = await req.json().catch(() => ({}));
      const next = { ...p, updatedAt: new Date().toISOString() };
      if (typeof body.caption === "string") next.queueCaption = stripPrices(body.caption).slice(0, 2200);

      // Removing from the queue never changes what the shop shows.
      if (body.action === "remove") {
        next.queueHidden = true;
        await saveProduct(next);
        return json({ ok: true });
      }
      const flags = productFlags(p);
      if (flags.blocked) return json({ error: "This item uses replica or quality-grade wording, so it cannot be posted." }, 400);
      next.rightsConfirmed = Boolean(body.rights) || Boolean(p.rightsConfirmed);
      if (flags.brandFound && !next.rightsConfirmed) return json({ error: "A brand name was found. Tick \"I have the rights to sell and post this\" first." }, 400);
      // Telegram items stay off the website until their brand rights are confirmed.
      if (p.source === "telegram") next.active = recomputeActive(next);

      if (body.action === "posted") {
        next.igStatus = "posted";
        await saveProduct(next);
        return json({ ok: true });
      }
      if (body.action === "save") {
        await saveProduct(next);
        return json({ ok: true });
      }
      if (body.action !== "publish") return json({ error: "Unknown action." }, 400);
      if (p.igStatus === "posted") return json({ error: "Already posted." }, 400);
      if (p.kind === "video" || !(p.images || []).length) return json({ error: "Reels cannot be posted from here. Use Share or upload it in the Instagram app." }, 400);
      const base = siteUrl(req);
      const first = p.images[0];
      try {
        const out = await publishImageToInstagram({
          imageUrl: first.startsWith("/") ? base + first : first,
          caption: next.queueCaption || instagramCaption(p, base),
        });
        next.igStatus = "posted";
        next.igMediaId = out.id;
        await saveProduct(next);
        return json({ ok: true });
      } catch (err) {
        next.igStatus = "failed";
        next.igError = String(err.message || err).slice(0, 300);
        await saveProduct(next);
        return json({ error: "Instagram refused the post: " + next.igError + " You can still use Share." }, 400);
      }
    }

    return json({ error: "Not found." }, 404);
  } catch (err) {
    console.error("admin error:", err);
    return json({ error: "Something went wrong." }, 500);
  }
};

export const config = { path: "/api/admin/*" };
