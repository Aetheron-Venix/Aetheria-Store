// Storage wrapper. On Cloudflare Workers this is the AETHERIA_STORE KV namespace;
// AETHERIA_TEST=1 swaps in an in-memory copy, used only for local testing.
//
// Netlify Blobs gave us several named stores inside one namespace and let a value carry metadata.
// KV gives us one namespace, plain values and no metadata, so keys are prefixed with the store
// name ("products/p123") and a binary's content type is kept in a side key ("images/up123/type").

// Loaded only when we actually go to KV, so test mode runs under plain node too.
let cloudEnv;
async function cloudflareEnv() {
  // plain node has no "cloudflare:workers", so the self-check injects bindings via this global.
  if (!cloudEnv) cloudEnv = globalThis.__aetheriaEnv ?? (await import("cloudflare:workers")).env;
  return cloudEnv;
}

function isTest() {
  return process.env.AETHERIA_TEST === "1";
}

function testStore() {
  if (!globalThis.__aetheriaMem) globalThis.__aetheriaMem = new Map();
  return globalThis.__aetheriaMem;
}

// The KV namespace, bound in wrangler.jsonc. Referenced lazily so test mode never needs it.
async function kv() {
  const env = await cloudflareEnv();
  if (!env.AETHERIA_STORE) throw new Error("AETHERIA_STORE KV namespace is not bound to this Worker.");
  return env.AETHERIA_STORE;
}

async function itemOf(key) {
  return isTest() ? testStore().get(key) ?? null : await (await kv()).get(key);
}

async function putItem(key, value) {
  if (isTest()) testStore().set(key, value);
  else await (await kv()).put(key, value);
}

// ---- JSON records ---------------------------------------------------------

export async function getJSON(name, key) {
  const raw = await itemOf(`${name}/${key}`);
  return raw == null ? null : JSON.parse(raw);
}

export async function putJSON(name, key, value) {
  await putItem(`${name}/${key}`, JSON.stringify(value));
}

// Lists every record in a store. KV's list() has no metadata so we re-read each key; the
// "/type" side keys are skipped because they are not JSON records.
export async function listJSON(name) {
  const prefix = `${name}/`;
  const keys = isTest()
    ? [...testStore().keys()].filter((k) => k.startsWith(prefix))
    : await listKeys(prefix);
  const rows = [];
  for (const key of keys) {
    if (key.endsWith("/type")) continue;
    const raw = await itemOf(key);
    if (raw == null) continue;
    try {
      rows.push(JSON.parse(raw));
    } catch {
      /* non-JSON value under this store; ignore */
    }
  }
  return rows;
}

async function listKeys(prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await (await kv()).list({ prefix, cursor });
    keys.push(...page.keys.map((entry) => entry.name));
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

// ---- Binary blobs ---------------------------------------------------------
// KV values are text or bytes, never both. Every caller here hands us an ArrayBuffer; we keep the
// bytes as a base64 string so they survive KV's text path, and the content type in a side key.
// shortcut: base64 costs ~33% storage; move images to R2 if the library outgrows KV's 25 MiB/value cap.

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2];
    out += B64[b0 >> 2];
    out += B64[((b0 & 3) << 4) | (b1 >> 4)];
    out += b1 === undefined ? "=" : B64[((b1 & 15) << 2) | (b2 >> 6)];
    out += b2 === undefined ? "=" : B64[b2 & 63];
  }
  return out;
}

function fromBase64(str) {
  const lookup = new Uint8Array(128).fill(0xff);
  for (let i = 0; i < B64.length; i++) lookup[B64.charCodeAt(i)] = i;
  const bytes = [];
  let buffer = 0, bits = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c === 61) break; // '='
    const v = lookup[c];
    if (v === 0xff) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

export async function putBinary(name, key, buffer, contentType) {
  await putItem(`${name}/${key}`, toBase64(buffer));
  await putItem(`${name}/${key}/type`, contentType || "application/octet-stream");
}

export async function getBinary(name, key) {
  const raw = await itemOf(`${name}/${key}`);
  if (raw == null) return null;
  const contentType = (await itemOf(`${name}/${key}/type`)) || "application/octet-stream";
  return { data: fromBase64(raw), contentType };
}
