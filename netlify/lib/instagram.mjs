import { getJSON, putJSON, putBinary, listKeys } from "./store.mjs";
import { getCategories, categoryFromCaption } from "./categories.mjs";
import { CONFIG } from "./config.mjs";
import {
  allProducts,
  getProductIncludingDeleted,
  saveProduct,
  newProductId,
  parsePriceFromCaption,
  titleFromCaption,
  descriptionFromCaption,
} from "./products.mjs";

// Imports posts from the Instagram account into the store as products.
//  - Needs the INSTAGRAM_TOKEN environment variable (a long-lived token from a
//    Professional Instagram account, see README).
//  - Photos are copied into the store's own storage, because Instagram's photo
//    links expire after a while.
//  - A post that was already imported is never overwritten, so your edits stay.
//  - A post with a price in its caption (e.g. "₹1,299") goes live straight away.
//    A post with no price is imported hidden, ready for you to set a price.

const GRAPH = "https://graph.instagram.com";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const REFRESH_AFTER_DAYS = 14;

async function currentToken() {
  const saved = await getJSON("meta", "ig-token");
  return tidyToken(saved?.token || process.env.INSTAGRAM_TOKEN || "");
}

async function apiGet(url) {
  const res = await fetch(url);
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const message = data?.error?.message || `Instagram returned HTTP ${res.status}`;
    throw new Error(message);
  }
  return data;
}

// Meta has two token styles ("Instagram login" and "Unified login") that live on
// different addresses. We try the first, then the second, so either token works.
const HOSTS = [GRAPH, "https://graph.facebook.com/v26.0"];
async function apiGetAny(pathAndQuery) {
  const problems = [];
  for (const host of HOSTS) {
    try {
      return await apiGet(host + pathAndQuery);
    } catch (err) {
      problems.push(`${host.replace("https://", "").split("/")[0]}: ${err.message}`);
    }
  }
  throw new Error(problems.join("  |  "));
}

const MEDIA_FIELDS = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
const enc = encodeURIComponent;

// A token that starts with "EAA" comes from Facebook Login (for example the Graph API
// Explorer). It cannot read "/me/media", because "/me" is the Facebook user. We look up
// the Instagram account that is linked to the user's Facebook Pages and read that instead.
// Set INSTAGRAM_USER_ID in Netlify to skip the lookup.
async function facebookInstagramId(token) {
  const fixed = tidyToken(process.env.INSTAGRAM_USER_ID || "");
  if (/^\d+$/.test(fixed)) return fixed;
  const handle = String(CONFIG.instagramHandle || "").toLowerCase().replace(/^@/, "");
  const pick = (rows) => rows.find((r) => r?.username && String(r.username).toLowerCase() === handle) || rows[0];

  // Unified Login tokens: "/me" is a system user, and the Instagram accounts are assigned to it.
  let assigned = [];
  let assignedProblem = "";
  try {
    const d = await apiGet(`${HOSTS[1]}/me/assigned_instagram_accounts?fields=id,username&limit=50&access_token=${enc(token)}`);
    assigned = (d?.data || []).filter((r) => r?.id);
  } catch (err) {
    assignedProblem = err.message;
  }
  if (assigned.length) return pick(assigned).id;

  // Facebook Login tokens: the Instagram account hangs off one of the user's Pages.
  let pagesSeen = 0;
  let pagesProblem = "";
  try {
    const pages = await apiGet(`${HOSTS[1]}/me/accounts?fields=name,instagram_business_account{id,username}&limit=50&access_token=${enc(token)}`);
    pagesSeen = (pages?.data || []).length;
    const linked = (pages?.data || []).map((pg) => pg?.instagram_business_account).filter((a) => a?.id);
    if (linked.length) return pick(linked).id;
  } catch (err) {
    pagesProblem = err.message;
  }
  const short = (t) => String(t).replace(/\s+/g, " ").slice(0, 90);
  throw new Error(
    "no Instagram account is assigned to this token or linked to a Facebook Page it can see" +
      ` (assigned accounts: ${assignedProblem ? "error " + short(assignedProblem) : "0 found"}; Facebook Pages: ${pagesProblem ? "error " + short(pagesProblem) : pagesSeen + " visible, none with Instagram"})`
  );
}

async function fetchFirstPage(token, path) {
  try {
    return await apiGetAny(path);
  } catch (err) {
    if (/^IG/.test(token)) throw err;
    let igId;
    try {
      igId = await facebookInstagramId(token);
    } catch (err2) {
      throw new Error(`${err.message}  |  Facebook Page route: ${err2.message}`);
    }
    return apiGet(`${HOSTS[1]}/${igId}/media?fields=${MEDIA_FIELDS}&limit=25&access_token=${enc(token)}`);
  }
}

// Cleans up a pasted token (stray spaces, quotes or line breaks).
function tidyToken(raw) {
  return String(raw || "").replace(/\s+/g, "").replace(/^["'`]+|["'`]+$/g, "");
}

// Safe hint about the token: its first 4 characters and its length, never the rest.
function tokenHint(token) {
  return token ? `token starts with "${token.slice(0, 4)}", ${token.length} characters` : "no token";
}

// Long-lived tokens last 60 days; refreshing keeps ours alive indefinitely.
async function refreshTokenIfNeeded(token) {
  const saved = await getJSON("meta", "ig-token");
  const refreshedAt = saved?.refreshedAt ? Date.parse(saved.refreshedAt) : 0;
  if (Date.now() - refreshedAt < REFRESH_AFTER_DAYS * 86400 * 1000) return token;
  try {
    const data = await apiGet(`${GRAPH}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`);
    if (data?.access_token) {
      await putJSON("meta", "ig-token", { token: data.access_token, refreshedAt: new Date().toISOString() });
      return data.access_token;
    }
  } catch {
    // Not fatal. We still try the token we have; the status shows any real problem.
  }
  return token;
}

async function copyImage(url, key) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Image download failed (HTTP ${res.status})`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!type.startsWith("image/")) throw new Error("Not an image");
  const buffer = await res.arrayBuffer();
  if (buffer.byteLength > MAX_IMAGE_BYTES) throw new Error("Image too large");
  await putBinary("images", key, buffer, type);
  return `/img/${key}`;
}

async function imagesForPost(post, token) {
  const urls = [];
  if (post.media_type === "CAROUSEL_ALBUM") {
    try {
      const kids = await apiGetAny(`/${post.id}/children?fields=media_type,media_url,thumbnail_url&access_token=${encodeURIComponent(token)}`);
      for (const k of kids?.data || []) {
        const u = k.media_type === "VIDEO" ? k.thumbnail_url : k.media_url;
        if (u) urls.push(u);
      }
    } catch {
      /* fall back to the cover image below */
    }
  }
  if (!urls.length) {
    const u = post.media_type === "VIDEO" ? post.thumbnail_url : post.media_url;
    if (u) urls.push(u);
  }
  const out = [];
  for (const [i, u] of urls.slice(0, 5).entries()) {
    try {
      out.push(await copyImage(u, `ig-${post.id}-${i}`));
    } catch {
      /* skip a photo that fails; the product is still created */
    }
  }
  return out;
}

// Turns Meta's technical error into a plain next step for the owner page.
export function explainInstagramError(message) {
  const m = String(message || "").toLowerCase();
  if (m.includes('token starts with "eaa') && (m.includes("facebook page route") || m.includes("nonexisting field") || m.includes("cannot parse access token")))
    return "The token works, but no Instagram account is attached to it. In the Meta developer dashboard open your app > Instagram > API setup with Unified login, add your Instagram account as an Instagram Tester (accept the invite in Instagram on the web), then Generate token and paste it into INSTAGRAM_TOKEN in Netlify and redeploy. If it still fails, add INSTAGRAM_USER_ID (your Instagram account's numeric ID) in Netlify.";
  if (m.includes("not set")) return "Add INSTAGRAM_TOKEN in Netlify (Site configuration > Environment variables), then redeploy.";
  if (m.includes("cannot parse access token") || m.includes("invalid oauth") || m.includes("invalid access token") || m.includes("session has expired") || m.includes("error validating access token"))
    return "The token is wrong or has expired. Generate a new long-lived token in the Meta developer dashboard, paste it into INSTAGRAM_TOKEN in Netlify, and redeploy.";
  if (m.includes("permission") || m.includes("(#10)") || m.includes("(#200)") || m.includes("not authorized") || m.includes("tester"))
    return "Instagram refused access. Check that the account is a Professional (Business or Creator) account, that it is added as an Instagram tester and the invite is accepted, and that the token was created for that account.";
  if (m.includes("http 429") || m.includes("rate limit") || m.includes("too many calls"))
    return "Instagram is limiting requests for now. Wait an hour and try again.";
  if (m.includes("http 5") || m.includes("temporarily") || m.includes("unexpected error"))
    return "Instagram had a temporary problem. Try again in a few minutes.";
  return "";
}

export async function instagramStatus() {
  const status = (await getJSON("meta", "ig-status")) || null;
  return {
    tokenSet: Boolean(await currentToken()),
    last: status,
  };
}

export async function runInstagramSync({ pages = 1 } = {}) {
  const result = { ok: false, at: new Date().toISOString(), imported: 0, skipped: 0, needsPrice: 0, error: null };
  let hint = "no token";
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > 18000; // Netlify stops functions at about 30 s
  try {
    let token = await currentToken();
    hint = tokenHint(token);
    if (!token) throw new Error("INSTAGRAM_TOKEN is not set in Netlify yet.");
    token = await refreshTokenIfNeeded(token);
    const categories = await getCategories();
    // One query tells us which posts we already have, so skipped posts cost nothing.
    const have = new Set(await listKeys("products", "ig"));
    // Our own reposts carry the product link (or a saved media id), so they are not imported twice.
    const ids = new Set(await listKeys("products"));
    const reposted = new Set((await allProducts()).map((p) => p.igMediaId).filter(Boolean));
    // Cloudflare's free plan allows about 50 outside calls per run, so each run takes
    // only a few new posts. Tap "Import now" again to continue.
    let calls = 6;
    const CALL_BUDGET = 40;

    let url = null;
    let nextPath =
      `/me/media?fields=${MEDIA_FIELDS}&limit=25&access_token=` + enc(token);
    for (let page = 0; page < pages && (url || nextPath) && !result.partial; page++) {
      const data = url ? await apiGet(url) : await fetchFirstPage(token, nextPath);
      nextPath = null;
      for (const post of data?.data || []) {
        if (outOfTime() || calls >= CALL_BUDGET) {
          result.partial = true;
          break;
        }
        const linked = /\/p\/([A-Za-z0-9_-]+)/.exec(post.caption || "")?.[1];
        if (have.has("ig" + post.id) || reposted.has(post.id) || ids.has(linked)) {
          result.skipped++;
          continue;
        }
        const images = await imagesForPost(post, token);
        calls += 2 + images.length * 2 + (post.media_type === "CAROUSEL_ALBUM" ? 1 : 0);
        const price = parsePriceFromCaption(post.caption);
        const now = new Date().toISOString();
        await saveProduct({
          id: "ig" + post.id,
          title: titleFromCaption(post.caption),
          description: descriptionFromCaption(post.caption),
          price: price ?? 0,
          images,
          inStock: true,
          category: categoryFromCaption(post.caption, categories),
          active: Boolean(price) && images.length > 0,
          source: "instagram",
          igId: post.id,
          igPermalink: post.permalink || "",
          createdAt: post.timestamp ? new Date(post.timestamp).toISOString() : now,
          updatedAt: now,
        });
        result.imported++;
        if (!price) result.needsPrice++;
      }
      url = data?.paging?.next || null;
      calls += 1;
    }
    result.ok = true;
  } catch (err) {
    // Never leak the token in an error message.
    result.error =
      String(err.message || err).replace(/access_token=[^&\s]+/g, "access_token=***") + `  [${hint}]`;
  }
  if (result.error) {
    result.hint = explainInstagramError(result.error);
    // Short technical tail (what each lookup returned, and the token's first 4 letters and length).
    result.detail = String(result.error).split("|").slice(-1)[0].replace(/\s+/g, " ").trim().slice(-330);
  }
  await putJSON("meta", "ig-status", result);
  return result;
}

export async function countNeedingPrice() {
  return (await allProducts()).filter((p) => p.source === "instagram" && !p.price).length;
}

// ---- Publishing -----------------------------------------------------------------
// Instagram has no "drafts" in its API. A queued post is prepared in the owner page and
// only goes to Instagram when the owner approves it. Needs the instagram_content_publish
// permission on the token; without it Instagram refuses and nothing is posted.
async function apiPost(url, fields) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not json */
  }
  if (!res.ok) throw new Error(data?.error?.message || `Instagram returned HTTP ${res.status}`);
  return data;
}

export async function publishImageToInstagram({ imageUrl, caption }) {
  const token = await currentToken();
  if (!token) throw new Error("INSTAGRAM_TOKEN is not set in Netlify yet.");
  const base = /^IG/.test(token) ? `${GRAPH}/me` : `${HOSTS[1]}/${await facebookInstagramId(token)}`;
  try {
    const created = await apiPost(`${base}/media`, { image_url: imageUrl, caption, access_token: token });
    if (!created?.id) throw new Error("Instagram did not return a media id.");
    const published = await apiPost(`${base}/media_publish`, { creation_id: created.id, access_token: token });
    return { id: published?.id || created.id };
  } catch (err) {
    throw new Error(String(err.message || err).replace(/access_token=[^&\s]+/g, "access_token=***"));
  }
}
