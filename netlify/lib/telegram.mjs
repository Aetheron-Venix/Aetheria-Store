import crypto from "node:crypto";
import { getJSON, putJSON, putBinary } from "./store.mjs";
import { getCategories, categoryFromCaption } from "./categories.mjs";
import {
  getProductIncludingDeleted,
  saveProduct,
  parsePriceFromCaption,
  withMarkup,
  titleFromCaption,
  descriptionFromCaption,
} from "./products.mjs";
import { sanitizeProductTitle } from "./sanitizeTitle.js";

// Telegram bot helpers: order alerts for the owner, and import of channel posts.
// Environment variables (set in Netlify):
//   TELEGRAM_BOT_TOKEN       from @BotFather
//   TELEGRAM_CHAT_ID         your own chat id, for order alerts
//   TELEGRAM_CHANNEL_IDS     comma-separated ids of the channels to import from (channels you own or may use)
//   TELEGRAM_WEBHOOK_SECRET  any long random text; Telegram sends it back with every update

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function botToken() {
  return String(process.env.TELEGRAM_BOT_TOKEN || "").replace(/\s+/g, "");
}

export async function tgApi(method, body = {}) {
  const token = botToken();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set in Netlify yet.");
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.description || `Telegram returned HTTP ${res.status}`);
  return data.result;
}

// Sends a message to the owner. Never throws, so a Telegram problem cannot break an order.
export async function notifyOwner(text) {
  try {
    const chat = String(process.env.TELEGRAM_CHAT_ID || "").trim();
    if (!botToken() || !chat) return false;
    await tgApi("sendMessage", { chat_id: chat, text: String(text).slice(0, 3900), disable_web_page_preview: true });
    return true;
  } catch (err) {
    console.error("telegram notify failed:", String(err.message || err).replace(/bot\d+:[\w-]+/g, "bot***"));
    return false;
  }
}

export function orderAlertText(order) {
  const items = order.items.map((i) => `${i.qty} x ${i.title} (Rs ${i.price})`).join("\n");
  const c = order.customer || {};
  return [
    `New order ${order.id}`,
    `Total: Rs ${order.total} (${order.paymentMethod})`,
    items,
    `${c.name || ""}, ${c.phone || ""}`,
    `${c.line1 || ""} ${c.city || ""} ${c.state || ""} ${c.pincode || ""}`.trim(),
  ]
    .filter(Boolean)
    .join("\n");
}

export function allowedChannels() {
  return String(process.env.TELEGRAM_CHANNEL_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function webhookSecretOk(headerValue) {
  const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || "");
  if (!secret || !headerValue) return false;
  const a = crypto.createHash("sha256").update(secret).digest();
  const b = crypto.createHash("sha256").update(String(headerValue)).digest();
  return crypto.timingSafeEqual(a, b);
}

async function copyTelegramFile(fileId, key) {
  const info = await tgApi("getFile", { file_id: fileId });
  if (!info?.file_path) throw new Error("No file path");
  const res = await fetch(`https://api.telegram.org/file/bot${botToken()}/${info.file_path}`);
  if (!res.ok) throw new Error(`File download failed (HTTP ${res.status})`);
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MAX_IMAGE_BYTES) throw new Error("Image too large");
  const ext = String(info.file_path).split(".").pop().toLowerCase();
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  await putBinary("images", key, buffer, type);
  return `/img/${key}`;
}

// ---- Safety checks for the Instagram queue ---------------------------------
// Replica / grade wording is never queued for Instagram.
const REPLICA_WORDS = /\b(7a{1,3}|8a|replica|clone|first copy|master copy|mirror quality|1:1|super ?copy)\b/i;

export function queueFlags(text, titleResult) {
  const blocked = REPLICA_WORDS.test(String(text || ""));
  const brandFound = Boolean(titleResult?.flagged);
  return { blocked, brandFound };
}

// Removes rupee amounts so a caption never shows a price.
export function stripPrices(text) {
  return String(text || "")
    // A line that is only about the price goes away completely.
    .replace(/^[^\p{L}\p{N}\n]*(?:price|mrp|rate)\b[^\n]*\d[^\n]*$/gimu, "")
    .replace(/\b(?:price|mrp|rate)\b\s*[:\-=]?\s*(?:₹|rs\.?|inr)?\s*[:\-]?\s*\d[\d,]*(?:\.\d+)?(?:\s*\/-)?/gi, "")
    .replace(/(?:₹|rs\.?|inr)\s*[:\-]?\s*\d[\d,]*(?:\.\d+)?(?:\s*\/-)?/gi, "")
    .replace(/\bprice\s*[:\-]?\s*\d[\d,]*(?:\.\d+)?/gi, "")
    .replace(/\d[\d,]*\s*\/-/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The Instagram caption: title and details, no price, and a pointer to DMs and the website.
export function instagramCaption(product, baseUrl) {
  const link = baseUrl ? `${baseUrl.replace(/\/+$/, "")}/p/${product.id}` : "";
  const title = stripPrices(product.title);
  let details = stripPrices(product.description);
  if (details.startsWith(title)) details = details.slice(title.length).trim();
  details = details.slice(0, 1500).trim();
  return [title, details, "DM us now, or check our website for details.", link].filter(Boolean).join("\n\n");
}

// Safety flags for any product, wherever it was imported from.
export function productFlags(p) {
  const text = [p.title, p.description, ...(p.details || [])].join("\n");
  const title = sanitizeProductTitle({ rawTitle: p.title || "", caption: text, category: "Accessories" });
  const flags = queueFlags(text, title);
  return { blocked: Boolean(p.blocked) || flags.blocked, brandFound: Boolean(p.brandFound) || flags.brandFound };
}

// Adds a separate text message to the photos just before it, if they arrived without a caption.
async function attachText(chatId, msg) {
  const text = String(msg.text || "").trim();
  if (!text || text.startsWith("/")) return { ignored: "no media" };
  const last = await getJSON("meta", "tg-last-post");
  if (!last || last.chat !== chatId || (msg.date || 0) - last.date > 120) return { ignored: "no media" };
  const existing = await getProductIncludingDeleted(last.id);
  if (!existing || existing.deleted || existing.title !== "Untitled post") return { ignored: "no media" };
  const next = { ...existing, ...(await fieldsFromCaption(text)), updatedAt: new Date().toISOString() };
  if (next.blocked) next.igStatus = "blocked";
  next.active = recomputeActive(next);
  await saveProduct(next);
  return { updated: last.id };
}

// ---- Import of one Telegram post ------------------------------------------
async function seen(update) {
  await putJSON("meta", "tg-last-update", { at: new Date().toISOString(), keys: Object.keys(update || {}) });
}

export async function handleUpdate(update) {
  const msg = update?.channel_post || update?.message;
  if (!msg) return { ignored: "no post" };
  const chatId = String(msg.chat?.id ?? "");
  const allowed = allowedChannels();
  if (!allowed.includes(chatId)) {
    // Remember the unknown chat so the owner page can show its id for TELEGRAM_CHANNEL_IDS.
    await putJSON("meta", "tg-unknown-chat", { id: chatId, title: String(msg.chat?.title || msg.chat?.username || "").slice(0, 80), at: new Date().toISOString() });
    return { ignored: "channel not allowed" };
  }
  await seen(update);

  const photo = Array.isArray(msg.photo) && msg.photo.length ? msg.photo[msg.photo.length - 1] : null;
  const video = msg.video || null;
  // Some channels send the caption as its own message right after the photos.
  if (!photo && !video) return attachText(chatId, msg);

  const groupKey = msg.media_group_id ? `g${msg.media_group_id}` : `m${msg.message_id}`;
  const id = `tg${chatId.replace(/[^0-9]/g, "")}-${groupKey}`.slice(0, 60);
  const caption = String(msg.caption || msg.text || "");
  const now = new Date().toISOString();

  const fileId = photo ? photo.file_id : video?.thumbnail?.file_id || video?.thumb?.file_id || "";
  let image = "";
  if (fileId) {
    try {
      image = await copyTelegramFile(fileId, `${id}-${msg.message_id}`);
    } catch (err) {
      console.error("telegram image copy failed:", String(err.message || err).replace(/bot\d+:[\w-]+/g, "bot***"));
    }
  }

  await putJSON("meta", "tg-last-post", { id, chat: chatId, date: msg.date || 0 });
  const existing = await getProductIncludingDeleted(id);
  if (existing) {
    // Further photos of the same album are added to the same product.
    if (existing.deleted) return { ignored: "deleted" };
    const images = [...(existing.images || [])];
    if (image && images.length < 5 && !images.includes(image)) images.push(image);
    const patch = { images, updatedAt: now };
    if (caption && !existing.description) {
      Object.assign(patch, await fieldsFromCaption(caption));
    }
    await saveProduct({ ...existing, ...patch, active: recomputeActive({ ...existing, ...patch }) });
    return { updated: id };
  }

  const fields = await fieldsFromCaption(caption);
  const product = {
    id,
    ...fields,
    images: image ? [image] : [],
    inStock: true,
    source: "telegram",
    tgChat: chatId,
    tgMessage: msg.message_id,
    kind: video && !photo ? "video" : "photo",
    igStatus: fields.blocked ? "blocked" : "pending", // pending, ready, posted, failed, rejected, blocked
    rightsConfirmed: false,
    createdAt: msg.date ? new Date(msg.date * 1000).toISOString() : now,
    updatedAt: now,
  };
  product.active = recomputeActive(product);
  await saveProduct(product);
  return { created: id };
}

async function fieldsFromCaption(caption) {
  const categories = await getCategories();
  const category = categoryFromCaption(caption, categories);
  const rawTitle = titleFromCaption(caption);
  const catName = (categories.find((c) => c.slug === category) || {}).name || "Accessories";
  const titleResult = sanitizeProductTitle({ rawTitle, caption, category: catName });
  const flags = queueFlags(caption, titleResult);
  const rawPrice = parsePriceFromCaption(caption);
  return {
    title: titleResult.title,
    description: stripPrices(descriptionFromCaption(caption)).slice(0, 5000),
    rawPrice: rawPrice || 0, // the price in the post; only the owner page sees it
    price: rawPrice ? withMarkup(rawPrice) : 0, // the website price, with the markup table applied
    category,
    brandFound: flags.brandFound,
    blocked: flags.blocked,
  };
}

// A product goes live on the website only when it has a price and a photo,
// is not held back by the checks, and (if a brand name was found) the owner confirmed the rights.
export function recomputeActive(p) {
  if (p.blocked || p.igStatus === "rejected") return false;
  if (p.brandFound && !p.rightsConfirmed) return false;
  return Boolean(p.price) && Array.isArray(p.images) && p.images.length > 0;
}
