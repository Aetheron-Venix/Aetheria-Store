import { CONFIG } from "./config.mjs";
import { clean, randomCode } from "./util.mjs";
import { getJSON, putJSON, listJSON } from "./store.mjs";
import { getProduct } from "./products.mjs";

const NS = "orders";

export const ORDER_STATUSES = ["new", "confirmed", "packed", "shipped", "delivered", "cancelled"];
// pending = waiting for online payment, unpaid = cash on delivery / UPI not received yet
export const PAYMENT_STATUSES = ["pending", "unpaid", "paid", "failed", "refunded"];
export const PAYMENT_METHODS = ["razorpay", "cod", "upi"];

export function shippingFor(subtotal) {
  return subtotal >= CONFIG.freeShippingAbove ? 0 : CONFIG.shippingFee;
}

export async function newOrderId() {
  for (let i = 0; i < 6; i++) {
    const id = "AS-" + randomCode(6);
    if (!(await getJSON(NS, id))) return id;
  }
  throw new Error("Could not allocate an order id");
}

export async function getOrder(id) {
  return getJSON(NS, id);
}

export async function saveOrder(order) {
  order.updatedAt = new Date().toISOString();
  await putJSON(NS, order.id, order);
  return order;
}

export async function allOrders() {
  const rows = await listJSON(NS);
  return rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function normalizePhone(raw) {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function validateCustomer(input = {}) {
  const c = {
    name: clean(input.name, 100),
    phone: normalizePhone(input.phone),
    email: clean(input.email, 120),
    line1: clean(input.line1, 200),
    line2: clean(input.line2, 200),
    city: clean(input.city, 80),
    state: clean(input.state, 80),
    pincode: String(input.pincode ?? "").replace(/\s/g, ""),
  };
  const errors = [];
  if (c.name.length < 2) errors.push("Please enter your full name.");
  if (!c.phone) errors.push("Please enter a valid 10-digit mobile number.");
  if (c.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(c.email)) errors.push("That email address does not look right.");
  if (c.line1.length < 5) errors.push("Please enter your address.");
  if (c.city.length < 2) errors.push("Please enter your city.");
  if (c.state.length < 2) errors.push("Please enter your state.");
  if (!/^[1-9]\d{5}$/.test(c.pincode)) errors.push("Please enter a valid 6-digit PIN code.");
  return { errors, value: c };
}

// Builds order lines from the cart using the real prices in the database
// (never trusting prices sent by the browser).
export async function buildItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new UserError("Your cart is empty.");
  if (rawItems.length > 30) throw new UserError("Too many items in one order.");
  const merged = new Map();
  for (const it of rawItems) {
    const id = String(it?.id ?? "");
    const qty = Math.floor(Number(it?.qty));
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !(qty >= 1)) throw new UserError("Your cart has an invalid item. Please refresh and try again.");
    const opts = it?.opts && typeof it.opts === "object" && !Array.isArray(it.opts) ? it.opts : {};
    const key = id + "|" + JSON.stringify(Object.keys(opts).sort().map((k) => [k, String(opts[k])]));
    const prev = merged.get(key);
    merged.set(key, { id, opts, qty: Math.min((prev?.qty || 0) + qty, CONFIG.maxQtyPerItem) });
  }
  const items = [];
  for (const { id, opts, qty } of merged.values()) {
    const p = await getProduct(id);
    if (!p || !p.active) throw new UserError("One of the items is no longer available. Please refresh your cart.");
    if (!p.inStock) throw new UserError(`"${p.title}" is sold out. Please remove it from your cart.`);
    // Every choice the product offers must be picked, and only from the offered values.
    const chosen = {};
    for (const g of p.options || []) {
      const v = String(opts[g.name] ?? "");
      if (!g.values.includes(v)) throw new UserError(`Please choose a ${g.name} for "${p.title}".`);
      chosen[g.name] = v;
    }
    items.push({ id: p.id, title: p.title, price: p.price, qty, image: p.images?.[0] || "", options: chosen });
  }
  return items;
}

export class UserError extends Error {}

export async function markPaid(order, { paymentId, note } = {}) {
  if (order.paymentStatus === "paid") return order;
  order.paymentStatus = "paid";
  order.paidAt = new Date().toISOString();
  if (paymentId) order.razorpay = { ...(order.razorpay || {}), paymentId };
  if (note) order.paymentNote = note;
  return saveOrder(order);
}
