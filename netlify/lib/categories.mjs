import { getJSON, putJSON } from "./store.mjs";

// Product categories. The owner can add, rename and delete them in /owner/.
// Each category has a short `slug` (used in links like /shop.html?cat=watches) and a
// display `name`. Instagram posts are filed by a hashtag in the caption: #watches,
// #rccars, #dress and so on (see categoryFromCaption).

const NS = "meta";
const KEY = "categories";
const MAX_CATEGORIES = 30;

export const DEFAULT_CATEGORIES = [
  { slug: "watches", name: "Watches" },
  { slug: "dresses", name: "Dresses" },
  { slug: "shoes", name: "Shoes" },
  { slug: "rc-cars", name: "RC Cars" },
  { slug: "accessories", name: "Accessories" },
];

export function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export async function getCategories() {
  const saved = await getJSON(NS, KEY);
  if (saved && Array.isArray(saved.list)) return saved.list;
  return DEFAULT_CATEGORIES;
}

// Checks and tidies a list sent by the owner page. Returns { errors, value }.
export function normalizeCategories(input) {
  const errors = [];
  if (!Array.isArray(input)) return { errors: ["Categories must be a list."], value: [] };
  const out = [];
  const seen = new Set();
  for (const row of input.slice(0, MAX_CATEGORIES)) {
    const name = String(row?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) continue;
    let slug = slugify(row?.slug || name);
    if (!slug) {
      errors.push(`"${name}" needs at least one letter or number.`);
      continue;
    }
    if (seen.has(slug)) {
      errors.push(`Two categories are both called "${name}".`);
      continue;
    }
    seen.add(slug);
    out.push({ slug, name });
  }
  return { errors, value: out };
}

export async function saveCategories(list) {
  await putJSON(NS, KEY, { list, updatedAt: new Date().toISOString() });
  return list;
}

// The hashtag words that file a post into a category: the name with no spaces
// ("RC Cars" -> rccars), plus the singular ("watches" also accepts #watch).
function hashtagWords(cat) {
  const base = String(cat.name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  const words = new Set();
  if (base) words.add(base);
  const slugBase = String(cat.slug).replace(/[^a-z0-9]/g, "");
  if (slugBase) words.add(slugBase);
  for (const w of [...words]) {
    if (w.endsWith("es") && w.length > 4) words.add(w.slice(0, -2));
    if (w.endsWith("s") && w.length > 3) words.add(w.slice(0, -1));
  }
  return words;
}

// Returns the slug of the first category whose hashtag appears in the caption, or "".
export function categoryFromCaption(caption, categories) {
  const tags = [...String(caption || "").matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) =>
    m[1].toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "")
  );
  if (!tags.length) return "";
  for (const tag of tags) {
    for (const cat of categories) {
      if (hashtagWords(cat).has(tag)) return cat.slug;
    }
  }
  return "";
}
