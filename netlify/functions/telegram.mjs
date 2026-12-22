import { json } from "../lib/util.mjs";
import { webhookSecretOk, handleUpdate } from "../lib/telegram.mjs";

// Telegram calls this address whenever a channel the bot is in gets a new post.
// It is registered from the owner page (Telegram tab > Connect).
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!webhookSecretOk(req.headers.get("x-telegram-bot-api-secret-token"))) return json({ error: "Forbidden" }, 403);
  let update;
  try {
    update = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  try {
    const result = await handleUpdate(update);
    return json({ ok: true, ...result });
  } catch (err) {
    console.error("telegram update failed:", String(err.message || err).replace(/bot\d+:[\w-]+/g, "bot***"));
    // Answer 200 so Telegram does not keep re-sending the same post.
    return json({ ok: false });
  }
};

export const config = { path: "/api/telegram" };
