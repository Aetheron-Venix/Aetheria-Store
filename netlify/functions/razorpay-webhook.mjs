import { json, hmacHex, safeEqual } from "../lib/util.mjs";
import { getJSON } from "../lib/store.mjs";
import { getOrder, markPaid, saveOrder } from "../lib/orders.mjs";

// Razorpay calls this by itself when a payment succeeds or fails. It is the safety
// net for customers who pay and then close the browser before we hear back.
// In the Razorpay dashboard: Settings > Webhooks > add
//   URL:    https://YOUR-SITE/api/razorpay-webhook
//   Secret: the same value you put in RAZORPAY_WEBHOOK_SECRET
//   Events: payment.captured, order.paid, payment.failed
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return json({ error: "Webhook is not configured." }, 400);

  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature") || "";
  if (!signature || !safeEqual(hmacHex(secret, raw), signature)) {
    return json({ error: "Invalid signature." }, 400);
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid body." }, 400);
  }

  const payment = event?.payload?.payment?.entity;
  const rzOrderId = payment?.order_id || event?.payload?.order?.entity?.id;
  if (!rzOrderId) return json({ ok: true, ignored: true });

  const link = await getJSON("meta", `rzp-${rzOrderId}`);
  const order = link ? await getOrder(link.orderId) : null;
  if (!order) return json({ ok: true, ignored: true });

  if (event.event === "payment.captured" || event.event === "order.paid") {
    if (payment?.amount != null && payment.amount !== order.total * 100) {
      // Amount does not match what we asked for: do not auto-mark as paid.
      order.paymentNote = `Razorpay reported ${payment.amount / 100} but the order total is ${order.total}. Check before shipping.`;
      await saveOrder(order);
    } else {
      await markPaid(order, { paymentId: payment?.id });
    }
  } else if (event.event === "payment.failed") {
    if (order.paymentStatus !== "paid") {
      order.paymentStatus = "failed";
      await saveOrder(order);
    }
  }
  return json({ ok: true });
};

export const config = { path: "/api/razorpay-webhook" };
