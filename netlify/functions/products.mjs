import { publicProducts } from "../lib/products.mjs";
import { json } from "../lib/util.mjs";

export default async () => {
  try {
    const products = await publicProducts();
    return json({ products }, 200, { "cache-control": "public, max-age=30", "x-robots-tag": "all" });
  } catch (err) {
    console.error("products failed:", err);
    return json({ error: "Could not load products." }, 500);
  }
};

export const config = { path: "/api/products" };
