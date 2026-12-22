import { CONFIG } from "../lib/config.mjs";
import { json, clean } from "../lib/util.mjs";
import { putJSON } from "../lib/store.mjs";
import { notifyOwner, orderAlertText } from "../lib/telegram.mjs";
import {
  buildItems,
  validateCustomer,
  shippingFor,
  newOrderId,
  saveOrder,
  UserError,
  PAYMENT_METHODS,
} from "../lib/orders.mjs";

async function createRazorpayOrder({ orderId, total }) {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new UserError("Online payment is not available right now. Please choose another payment option.");
  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64"),
    },
    body: JSON.stringify({ amount: total * 100, currency: "INR", receipt: orderId, notes: { order: orderId } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id) {
    console.error("Razorpay order creation failed:", res.status, data?.error?.description || "");
    throw new UserError("We could not start the online payment. Please try again or choose another payment option.");
  }
  return { razorpayOrderId: data.id, keyId };
}

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  try {
    const method = PAYMENT_METHODS.includes(body?.method) ? body.method : null;
    if (!method) throw new UserError("Please choose a payment option.");
    if (method === "cod" && !CONFIG.codEnabled) throw new UserError("Cash on delivery is not available.");
    if (method === "upi" && !CONFIG.upiEnabled) throw new UserError("UPI after confirmation is not available.");

    const customer = validateCustomer(body.customer);
    if (customer.errors.length) throw new UserError(customer.errors[0]);

    const items = await buildItems(body.items);
    const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
    const shipping = shippingFor(subtotal);
    const total = subtotal + shipping;

    const id = await newOrderId();
    const now = new Date().toISOString();
    const order = {
      id,
      createdAt: now,
      updatedAt: now,
      status: "new",
      paymentMethod: method,
      paymentStatus: method === "razorpay" ? "pending" : "unpaid",
      items,
      subtotal,
      shipping,
      total,
      customer: customer.value,
      note: clean(body.note, 500),
      ownerNote: "",
      razorpay: null,
    };

    let payment = null;
    if (method === "razorpay") {
      const rz = await createRazorpayOrder({ orderId: id, total });
      order.razorpay = { orderId: rz.razorpayOrderId };
      // Lets the webhook find our order from Razorpay's order id.
      await putJSON("meta", `rzp-${rz.razorpayOrderId}`, { orderId: id });
      payment = { keyId: rz.keyId, razorpayOrderId: rz.razorpayOrderId, amount: total * 100, currency: "INR" };
    }

    await saveOrder(order);
    await notifyOwner(orderAlertText(order));
    return json({
      ok: true,
      orderId: id,
      method,
      subtotal,
      shipping,
      total,
      payment,
      upiId: method === "upi" ? CONFIG.upiId || "" : "",
    });
  } catch (err) {
    if (err instanceof UserError) return json({ error: err.message }, 400);
    console.error("order failed:", err);
    return json({ error: "Something went wrong placing your order. Please try again, or contact us." }, 500);
  }
};

export const config = { path: "/api/order" };
