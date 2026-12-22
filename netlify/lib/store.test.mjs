// Self-check for the KV storage wrapper: node netlify/lib/store.test.mjs
// store.mjs reads bindings from globalThis.__aetheriaEnv when plain node has no "cloudflare:workers",
// so a mock namespace lets us exercise the real KV code path, including list() pagination.
import assert from "node:assert/strict";

const data = new Map([["products/p0", JSON.stringify({ id: "p0" })]]); // seed so page 1 is not empty
globalThis.__aetheriaEnv = {
  AETHERIA_STORE: {
    get: async (key) => data.get(key) ?? null,
    put: async (key, value) => void data.set(key, value),
    list: async ({ prefix, cursor }) => {
      const names = [...data.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = names.slice(start, start + 2);
      const next = start + 2;
      return next < names.length
        ? { keys: page.map((name) => ({ name })), list_complete: false, cursor: String(next) }
        : { keys: page.map((name) => ({ name })), list_complete: true };
    },
  },
};

const { putJSON, getJSON, listJSON, putBinary, getBinary } = await import("./store.mjs");

await putJSON("products", "p1", { id: "p1", price: 1200 });
await putJSON("products", "p2", { id: "p2", price: 1800 });
assert.deepEqual(await getJSON("products", "p1"), { id: "p1", price: 1200 });
assert.equal(await getJSON("products", "nope"), null);
// 4 keys under "products/", mock pages 2 at a time -> proves the cursor loop is not truncated.
assert.deepEqual((await listJSON("products")).map((p) => p.id), ["p0", "p1", "p2"], "all pages listed");

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x80]);
await putBinary("images", "up-abc", png.buffer, "image/png");
const file = await getBinary("images", "up-abc");
assert.deepEqual([...file.data], [...png], "base64 round-trip preserves every byte");
assert.equal(file.contentType, "image/png");
assert.equal(await getBinary("images", "missing"), null);
// The "images/up-abc/type" side key and the base64 body must not turn into records.
await putJSON("images", "meta", { note: "ok" });
assert.deepEqual(await listJSON("images"), [{ note: "ok" }], "only JSON records listed");

console.log("store self-check passed");
