// Storage for the store, on Cloudflare.
//  - JSON records (products, orders, settings) live in a D1 database (binding "DB"),
//    one table "kv" with columns ns, k, v.
//  - Photos live in Workers KV (binding "IMAGES").
// Setting AETHERIA_TEST=1 swaps in an in-memory copy, used only for local testing.

const memJSON = new Map(); // "ns\u0000key" -> string
const memBin = new Map(); // "ns\u0000key" -> { value, metadata }

const MAX_ROWS_PER_QUERY = 30; // D1 allows about 100 bound values per query, and each row uses 3

const testing = () => process.env.AETHERIA_TEST === "1";
const mk = (ns, k) => `${ns}\u0000${k}`;

async function bindings() {
  const { env } = await import("cloudflare:workers");
  return env;
}

let tableReady = false;
async function db() {
  const env = await bindings();
  if (!env.DB) throw new Error("The D1 database (DB) is not connected to this Worker.");
  if (!tableReady) {
    await env.DB.exec("CREATE TABLE IF NOT EXISTS kv (ns TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (ns, k))");
    tableReady = true;
  }
  return env.DB;
}

async function images() {
  const env = await bindings();
  if (!env.IMAGES) throw new Error("The photo storage (IMAGES) is not connected to this Worker.");
  return env.IMAGES;
}

export async function getJSON(name, key) {
  if (testing()) {
    const row = memJSON.get(mk(name, key));
    return row ? JSON.parse(row) : null;
  }
  const d = await db();
  const row = await d.prepare("SELECT v FROM kv WHERE ns = ?1 AND k = ?2").bind(name, key).first("v");
  return row ? JSON.parse(row) : null;
}

export async function putJSON(name, key, value) {
  if (testing()) {
    memJSON.set(mk(name, key), JSON.stringify(value));
    return;
  }
  const d = await db();
  await d
    .prepare("INSERT INTO kv (ns, k, v) VALUES (?1, ?2, ?3) ON CONFLICT(ns, k) DO UPDATE SET v = excluded.v")
    .bind(name, key, JSON.stringify(value))
    .run();
}

// Saves many records with few queries. entries: [[key, value], ...]
export async function putManyJSON(name, entries) {
  if (testing()) {
    for (const [k, v] of entries) memJSON.set(mk(name, k), JSON.stringify(v));
    return;
  }
  const d = await db();
  for (let i = 0; i < entries.length; i += MAX_ROWS_PER_QUERY) {
    const chunk = entries.slice(i, i + MAX_ROWS_PER_QUERY);
    const marks = chunk.map((_, j) => `(?${j * 3 + 1}, ?${j * 3 + 2}, ?${j * 3 + 3})`).join(", ");
    const values = chunk.flatMap(([k, v]) => [name, k, JSON.stringify(v)]);
    await d
      .prepare(`INSERT INTO kv (ns, k, v) VALUES ${marks} ON CONFLICT(ns, k) DO UPDATE SET v = excluded.v`)
      .bind(...values)
      .run();
  }
}

// One query for all records of a kind.
export async function listJSON(name) {
  if (testing()) {
    const prefix = name + "\u0000";
    return [...memJSON.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => JSON.parse(v));
  }
  const d = await db();
  const { results } = await d.prepare("SELECT v FROM kv WHERE ns = ?1").bind(name).all();
  return (results || []).map((r) => JSON.parse(r.v)).filter(Boolean);
}

// The keys of one kind that start with a prefix (no need to read every record).
export async function listKeys(name, prefix = "") {
  if (testing()) {
    const start = name + "\u0000" + prefix;
    return [...memJSON.keys()].filter((k) => k.startsWith(start)).map((k) => k.split("\u0000")[1]);
  }
  const d = await db();
  const like = prefix.replace(/[\\%_]/g, "\\$&") + "%";
  const { results } = await d.prepare("SELECT k FROM kv WHERE ns = ?1 AND k LIKE ?2 ESCAPE '\\'").bind(name, like).all();
  return (results || []).map((r) => r.k);
}

export async function putBinary(name, key, buffer, contentType) {
  if (testing()) {
    memBin.set(mk(name, key), { value: buffer, metadata: { contentType } });
    return;
  }
  const kv = await images();
  await kv.put(`${name}/${key}`, buffer, { metadata: { contentType } });
}

export async function getBinary(name, key) {
  if (testing()) {
    const row = memBin.get(mk(name, key));
    return row ? { data: row.value, contentType: row.metadata?.contentType || "application/octet-stream" } : null;
  }
  const kv = await images();
  const row = await kv.getWithMetadata(`${name}/${key}`, "arrayBuffer");
  if (!row || !row.value) return null;
  return { data: row.value, contentType: row.metadata?.contentType || "application/octet-stream" };
}

// Names of the photos already stored (one call, up to 1000).
export async function listBinaryKeys(name) {
  if (testing()) {
    const prefix = name + "\u0000";
    return [...memBin.keys()].filter((k) => k.startsWith(prefix)).map((k) => k.split("\u0000")[1]);
  }
  const kv = await images();
  const out = [];
  let cursor;
  for (let i = 0; i < 3; i++) {
    const page = await kv.list({ prefix: `${name}/`, cursor });
    out.push(...page.keys.map((k) => k.name.slice(name.length + 1)));
    if (page.list_complete) break;
    cursor = page.cursor;
  }
  return out;
}
