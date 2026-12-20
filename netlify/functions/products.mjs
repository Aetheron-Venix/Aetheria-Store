import { publicProducts } from "../lib/products.mjs";
import { getCategories } from "../lib/categories.mjs";
import { json } from "../lib/util.mjs";

export default async () => {
  try {
    const [products, categories] = await Promise.all([publicProducts(), getCategories()]);
    return json({ products, categories }, 200, { "cache-control": "public, max-age=30", "x-robots-tag": "all" });
  } catch (err) {
    console.error("products failed:", err);
    return json({ error: "Could not load products." }, 500);
  }
};

export const config = { path: "/api/products" };
