const BLOCKED_BRANDS = [
  "rolex", "omega", "cartier", "patek", "audemars", "ap", "hublot",
  "tag heuer", "gucci", "lv", "louis vuitton", "prada", "dior", "chanel", "nike", "adidas"
];

const BANNED_MODIFIERS = [
  /\b(replica|clone|copy|1:1|first copy|master copy|mirror|aaa\+?|super ?clone)\b/gi,
  /\b(original|authentic|genuine|real)\s+(?=(watch|shoe|bag|dress|rc)\b)/gi,
  /\b(decent|high|best|top|premium)\s+quality(\s+clothes)?\b/gi
];

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function sanitizeProductTitle({ rawTitle = "", caption = "", category = "Accessories", specs = {} }) {
  const source = `${rawTitle} ${caption}`.trim();
  const lower = source.toLowerCase();

  const detectedBrands = BLOCKED_BRANDS.filter((b) =>
    new RegExp(`(^|[^a-z0-9])${escapeRegex(b)}([^a-z0-9]|$)`, "i").test(lower)
  );

  let cleaned = rawTitle;
  for (const brand of detectedBrands) {
    cleaned = cleaned.replace(new RegExp(`\\b${escapeRegex(brand)}\\b`, "gi"), " ");
  }
  for (const pattern of BANNED_MODIFIERS) {
    cleaned = cleaned.replace(pattern, " ");
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  const dialMatch = source.match(/\b(3[6-9]|4[0-6])\s*mm\b/i);
  const scaleMatch = source.match(/\b1:\d+\b/);
  const movement = specs.movement || (/automatic/i.test(source) ? "Automatic" : /skeleton/i.test(source) ? "Skeleton" : "");
  const fabric = specs.fabric || (/cotton|linen|silk|denim|waffle/i.test(source) ? source.match(/\b(cotton|linen|silk|denim|waffle)\b/i)[0] : "");

  const parts = [];
  if (category === "Watches") {
    if (dialMatch) parts.push(`${dialMatch[0].replace(/\s+/g, "")}`);
    if (movement) parts.push(titleCase(movement));
    parts.push("Watch");
  } else if (category === "RC Cars") {
    if (scaleMatch) parts.push(scaleMatch[0]);
    parts.push("RC Car");
  } else if (category === "Dresses") {
    if (fabric) parts.push(titleCase(fabric));
    parts.push("Dress");
  } else {
    if (cleaned) parts.push(cleaned);
  }

  const finalTitle = (parts.length ? parts.join(" ") : cleaned || `${category} Item`).slice(0, 120);

  return {
    title: finalTitle,
    flagged: detectedBrands.length > 0,
    detectedBrands,
    needsPrice: !/(₹|rs\.?|inr)\s*\d+/i.test(caption) && !specs.price
  };
}

function titleCase(str) {
  return str.charAt(0).toUpperCase() + str.slice(1).toLowerCase();
}
