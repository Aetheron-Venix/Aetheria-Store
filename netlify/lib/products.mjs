import { clean, randomCode } from "./util.mjs";
import { getJSON, putJSON, listJSON } from "./store.mjs";

const NS = "products";

export async function allProducts() {
  const rows = await listJSON(NS);
  return rows.filter((p) => p && !p.deleted).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function publicProducts() {
  return (await allProducts()).filter((p) => p.active).map(toPublic);
}

export function toPublic(p) {
  return {
    id: p.id,
    title: p.title,
    description: p.description || "",
    price: p.price,
    images: p.images || [],
    inStock: Boolean(p.inStock),
    category: p.category || "",
    options: p.options || [],
    details: p.details || [],
    createdAt: p.createdAt,
  };
}

export async function getProduct(id) {
  const p = await getJSON(NS, id);
  return p && !p.deleted ? p : null;
}

export async function getProductIncludingDeleted(id) {
  return getJSON(NS, id);
}

export async function saveProduct(product) {
  await putJSON(NS, product.id, product);
  return product;
}

export async function newProductId() {
  for (let i = 0; i < 5; i++) {
    const id = "p" + randomCode(7).toLowerCase();
    if (!(await getJSON(NS, id))) return id;
  }
  throw new Error("Could not allocate a product id");
}

function cleanImages(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((u) => String(u || "").trim())
    .filter((u) => /^\/img\/[A-Za-z0-9_-]{1,80}$/.test(u) || /^https:\/\/[^\s"'<>]{1,500}$/.test(u))
    .slice(0, 8);
}

// A category is stored as its short slug (see categories.mjs). Empty means none.
function cleanCategory(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
}

// Choices the customer picks, e.g. Size: S, M, L. Up to 4 groups of 12 values.
export function cleanOptions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const g of list) {
    const name = clean(g?.name, 30);
    const seen = new Set();
    const values = (Array.isArray(g?.values) ? g.values : [])
      .map((v) => clean(v, 30))
      .filter((v) => v && !seen.has(v.toLowerCase()) && seen.add(v.toLowerCase()))
      .slice(0, 12);
    if (name && values.length && !out.some((o) => o.name.toLowerCase() === name.toLowerCase())) out.push({ name, values });
    if (out.length >= 4) break;
  }
  return out;
}

// Facts shown on the product page, e.g. Movement: Automatic.
export function cleanDetails(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((d) => ({ name: clean(d?.name, 30), value: clean(d?.value, 120) }))
    .filter((d) => d.name && d.value)
    .slice(0, 12);
}

// Validates owner input. `existing` supplies defaults when editing.
export function normalizeProductInput(input = {}, existing = {}) {
  const errors = [];
  const title = clean(input.title ?? existing.title, 120);
  if (!title) errors.push("Title is required.");
  const price = Math.round(Number(input.price ?? existing.price));
  if (!Number.isFinite(price) || price < 1 || price > 500000) errors.push("Price must be a whole number of rupees between 1 and 500000.");
  const description = clean(input.description ?? existing.description ?? "", 5000);
  const images = input.images !== undefined ? cleanImages(input.images) : existing.images || [];
  const inStock = input.inStock !== undefined ? Boolean(input.inStock) : existing.inStock ?? true;
  const active = input.active !== undefined ? Boolean(input.active) : existing.active ?? true;
  const category = input.category !== undefined ? cleanCategory(input.category) : existing.category || "";
  const options = input.options !== undefined ? cleanOptions(input.options) : existing.options || [];
  const details = input.details !== undefined ? cleanDetails(input.details) : existing.details || [];
  return { errors, value: { title, price, description, images, inStock, active, category, options, details } };
}

// ---- Price markup ------------------------------------------------------------
// Added on top of the price found in a caption (Instagram now, Telegram later).
// Up to 300: +60. 301 to 2000: +200. Above 2000: +250.
export const PRICE_MARKUPS = [
  { upTo: 300, add: 60 },
  { upTo: 2000, add: 200 },
  { upTo: Infinity, add: 250 },
];

export function markupFor(price) {
  const n = Math.round(Number(price));
  if (!Number.isFinite(n) || n < 1) return 0;
  return PRICE_MARKUPS.find((r) => n <= r.upTo).add;
}

export function withMarkup(price) {
  const n = Math.round(Number(price));
  return Number.isFinite(n) && n >= 1 ? n + markupFor(n) : n;
}

// ---- Instagram caption helpers --------------------------------------------

const MONEY_WORD = String.raw`(?:₹|rs\.?|inr)`;

// Finds a selling price in a caption. Understands "₹1,299", "Rs. 999", "INR 450",
// "Price: 799", "799/-". If several prices appear (for example MRP and offer price)
// the lowest is used. Shipping/delivery/COD amounts are ignored.
export function parsePriceFromCaption(caption) {
  if (!caption) return null;
  let text = String(caption)
    .replace(new RegExp(String.raw`(?:shipping|delivery|courier|cod|packing)[^\n.]{0,30}?${MONEY_WORD}\s*\d[\d,]*`, "gi"), " ")
    .replace(new RegExp(String.raw`${MONEY_WORD}\s*\d[\d,]*[^\n.]{0,12}?(?:shipping|delivery|courier)`, "gi"), " ");
  const found = [];
  const patterns = [
    new RegExp(String.raw`${MONEY_WORD}\s*[:\-]?\s*(\d[\d,]*(?:\.\d{1,2})?)`, "gi"),
    /\bprice\s*[:\-]?\s*(\d[\d,]*(?:\.\d{1,2})?)/gi,
    /(\d[\d,]*)\s*\/-/g,
    new RegExp(String.raw`(\d[\d,]*)\s*${MONEY_WORD}(?![a-z])`, "gi"),
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const n = Number(m[1].replace(/,/g, ""));
      if (Number.isFinite(n) && n >= 1 && n <= 500000) found.push(Math.round(n));
    }
  }
  if (!found.length) return null;
  return Math.min(...found);
}

export function titleFromCaption(caption) {
  const lines = String(caption || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  let title = lines[0] || "Untitled post";
  title = title.replace(new RegExp(String.raw`\s*[-–:|]?\s*${MONEY_WORD}\s*\d[\d,]*(?:\.\d+)?(?:\s*\/-)?`, "gi"), "").trim();
  if (title.length > 80) title = title.slice(0, 77).trimEnd() + "...";
  return title || "Untitled post";
}

export function descriptionFromCaption(caption) {
  return String(caption || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+/g, " ").trim())
    .filter((l, i, arr) => l || (arr[i - 1] && arr[i + 1] !== undefined))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 5000);
}
