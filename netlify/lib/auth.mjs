import { hmacHex, safeEqual } from "./util.mjs";

// The owner password is the ADMIN_PASSWORD environment variable in Netlify.
// Logging in returns a signed token that expires after 12 hours.
// Changing ADMIN_PASSWORD (or SESSION_SECRET) logs everyone out.

const TOKEN_HOURS = 12;

function secret() {
  return "aetheria-session:" + (process.env.SESSION_SECRET || "") + ":" + (process.env.ADMIN_PASSWORD || "");
}

export function adminConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length >= 6);
}

export function checkPassword(candidate) {
  if (!adminConfigured()) return false;
  return safeEqual(candidate ?? "", process.env.ADMIN_PASSWORD);
}

export function makeToken() {
  const expires = String(Date.now() + TOKEN_HOURS * 3600 * 1000);
  return expires + "." + hmacHex(secret(), expires);
}

export function verifyToken(token) {
  if (!adminConfigured() || typeof token !== "string") return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || !/^\d+$/.test(expires)) return false;
  if (Number(expires) < Date.now()) return false;
  return safeEqual(sig, hmacHex(secret(), expires));
}

export function isAdmin(req) {
  const header = req.headers.get("authorization") || "";
  return verifyToken(header.replace(/^Bearer\s+/i, ""));
}
