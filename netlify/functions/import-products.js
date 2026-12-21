import { sanitizeProductTitle } from "../../lib/sanitizeTitle.js";

export async function handler(event) {
  try {
    const { items = [], source = "instagram" } = JSON.parse(event.body || "{}");

    const sanitized = items.map((item) => {
      const result = sanitizeProductTitle({
        rawTitle: item.title || item.caption || "",
        caption: item.caption || "",
        category: item.category || "Accessories",
        specs: item.specs || {}
      });

      const basePrice = Number(item.price || 0);
      const markup = source === "telegram"
        ? (basePrice >= 10 && basePrice <= 300 ? 60 : basePrice <= 2000 ? 200 : basePrice > 2000 ? 250 : 0)
        : 0;

      return {
        ...item,
        title: result.title,
        price: basePrice > 0 ? basePrice + markup : null,
        needsReview: result.flagged,
        detectedBrands: result.detectedBrands,
        hidden: result.needsPrice || !basePrice
      };
    });

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ok: true, count: sanitized.length, items: sanitized })
    };
  } catch (err) {
    return {
      statusCode: 400,
      body: JSON.stringify({ ok: false, error: err.message })
    };
  }
}
