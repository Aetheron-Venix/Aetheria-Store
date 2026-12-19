import { json, hmacHex, safeEqual } from "../lib/util.mjs";
import { getOrder, markPaid } from "../lib/orders.mjs";

// The browser calls this after a successful Razorpay payment. We recompute the
// signature with our secret key, so a customer cannot fake a "paid" order.
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return json({ error: "Online payment is not set up." }, 400);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const { orderId, razorpay_order_id: rzOrderId, razorpay_payment_id: rzPaymentId, razorpay_signature: signature } = body || {};
  if (![orderId, rzOrderId, rzPaymentId, signature].every((v) => typeof v === "string" && v.length > 0 && v.length < 100)) {
    return json({ error: "Missing payment details." }, 400);
  }

  const order = await getOrder(orderId);
  if (!order || order.paymentMethod !== "razorpay" || order.razorpay?.orderId !== rzOrderId) {
    return json({ error: "Order not found." }, 404);
  }

  const expected = hmacHex(secret, `${rzOrderId}|${rzPaymentId}`);
  if (!safeEqual(expected, signature)) {
    console.warn("Razorpay signature mismatch for", orderId);
    return json({ error: "Payment could not be verified." }, 400);
  }

  await markPaid(order, { paymentId: rzPaymentId });
  return json({ ok: true, orderId });
};

export const config = { path: "/api/razorpay-verify" };
