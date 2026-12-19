// Thin wrapper around Netlify Blobs (Netlify's built-in storage).
// Setting AETHERIA_TEST=1 swaps in an in-memory copy, used only for local testing.

const memory = new Map();

function memStore(name) {
  if (!memory.has(name)) memory.set(name, new Map());
  const data = memory.get(name);
  return {
    async get(key, opts = {}) {
      const row = data.get(key);
      if (!row) return null;
      if (opts.type === "json") return JSON.parse(row.value);
      return row.value;
    },
    async getWithMetadata(key) {
      const row = data.get(key);
      if (!row) return null;
      return { data: row.value, metadata: row.metadata || {} };
    },
    async setJSON(key, value) {
      data.set(key, { value: JSON.stringify(value) });
    },
    async set(key, value, opts = {}) {
      data.set(key, { value, metadata: opts.metadata });
    },
    async delete(key) {
      data.delete(key);
    },
    async list() {
      return { blobs: [...data.keys()].map((key) => ({ key })) };
    },
  };
}

export async function store(name) {
  if (process.env.AETHERIA_TEST === "1") return memStore(name);
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name, consistency: "strong" });
}

export async function getJSON(name, key) {
  const s = await store(name);
  return (await s.get(key, { type: "json" })) ?? null;
}

export async function putJSON(name, key, value) {
  const s = await store(name);
  await s.setJSON(key, value);
}

export async function listJSON(name) {
  const s = await store(name);
  const { blobs } = await s.list();
  const rows = await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" }).catch(() => null)));
  return rows.filter(Boolean);
}

export async function putBinary(name, key, buffer, contentType) {
  const s = await store(name);
  await s.set(key, buffer, { metadata: { contentType } });
}

export async function getBinary(name, key) {
  const s = await store(name);
  const row = await s.getWithMetadata(key, { type: "arrayBuffer" });
  if (!row) return null;
  return { data: row.data, contentType: row.metadata?.contentType || "application/octet-stream" };
}
