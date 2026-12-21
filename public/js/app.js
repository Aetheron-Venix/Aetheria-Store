/* Aetheria Studio storefront: settings, cart, shop, search, checkout, payments.
   Plain JavaScript, no build step. Each page only runs the parts it needs. */
(function () {
  "use strict";

  var CART_KEY = "aetheria-cart-v1";
  var cfg = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function inr(n) { return "\u20B9" + Number(n).toLocaleString("en-IN"); }
  function toast(msg) {
    var t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("show"); }, 2200);
  }

  // ---------- cart (stored in this browser only) ----------
  function readCart() {
    try {
      var v = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (i) { return i && typeof i.id === "string" && i.qty >= 1; }) : [];
    } catch (e) { return []; }
  }
  function writeCart(items) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch (e) { /* private mode */ }
    updateCount();
  }
  function cartCount() { return readCart().reduce(function (s, i) { return s + i.qty; }, 0); }
  function updateCount() {
    var n = cartCount();
    $all("[data-cart-count]").forEach(function (e) { e.textContent = n; e.classList.toggle("zero", n === 0); });
  }
  // A cart line is a product plus the choices made (for example Size: M).
  function lineKey(i) {
    var o = i.opts || {};
    return i.id + "|" + Object.keys(o).sort().map(function (k) { return k + "=" + o[k]; }).join(";");
  }
  function addToCart(id, opts) {
    var max = (cfg && cfg.maxQtyPerItem) || 10;
    var items = readCart();
    var line = { id: id, qty: 1, opts: opts || {} };
    var found = items.filter(function (i) { return lineKey(i) === lineKey(line); })[0];
    if (found) found.qty = Math.min(found.qty + 1, max); else items.push(line);
    writeCart(items);
    toast("Added to cart");
  }

  // ---------- data ----------
  function getJSON(url, opts) {
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || "Something went wrong.");
        return d;
      });
    });
  }
  function loadConfig() {
    return getJSON("/api/config").then(function (c) { cfg = c; return c; }).catch(function () { cfg = {}; return cfg; });
  }
  var productsCache = null, categoriesCache = [];
  function loadProducts() {
    if (productsCache) return Promise.resolve(productsCache);
    return getJSON("/api/products").then(function (d) {
      productsCache = d.products || [];
      categoriesCache = d.categories || [];
      return productsCache;
    });
  }

  function applyConfig(c) {
    if (!c || !c.storeName) return;
    $all("[data-phone]").forEach(function (e) { e.textContent = c.phoneDisplay; });
    $all("[data-phone-link]").forEach(function (e) { e.setAttribute("href", "tel:+" + c.phoneDigits); });
    $all("[data-handle]").forEach(function (e) { e.textContent = c.instagramHandle; });
    $all("[data-ig-link]").forEach(function (e) { e.setAttribute("href", "https://instagram.com/" + c.instagramHandle); });
    $all("[data-tagline]").forEach(function (e) { e.textContent = c.tagline; });
  }

  // ---------- product card ----------
  function productCard(p) {
    var href = "/p/" + encodeURIComponent(p.id);
    var media = el("a", { class: "card-media", href: href, "aria-label": p.title });
    if (p.images && p.images[0]) media.appendChild(el("img", { src: p.images[0], alt: p.title, loading: "lazy" }));
    else media.appendChild(el("div", { class: "noimg", text: "No photo yet" }));
    if (!p.inStock) media.appendChild(el("span", { class: "badge", text: "Sold out" }));
    var body = el("div", { class: "card-body" }, [
      el("h3", {}, [el("a", { href: href, text: p.title })]),
      el("p", { class: "price", text: inr(p.price) }),
      p.inStock && p.options && p.options.length
        ? el("a", { class: "btn small", href: href, text: "Choose " + p.options.map(function (g) { return g.name.toLowerCase(); }).join(" & ") })
        : p.inStock
        ? el("button", { class: "btn small", type: "button", text: "Add to cart", onclick: function () { addToCart(p.id); } })
        : el("span", { class: "muted small", text: "Currently unavailable" })
    ]);
    return el("article", { class: "card" }, [media, body]);
  }

  // ---------- home: latest ----------
  function initHome() {
    var host = $("#latest");
    if (!host) return;
    loadProducts().then(function (list) {
      if (!list.length) return;
      list.slice(0, 4).forEach(function (p) { host.appendChild(productCard(p)); });
      $("#latest-section").hidden = false;
    }).catch(function () { /* the intro page still works without products */ });
  }

  // ---------- shop + search ----------
  function initShop() {
    var grid = $("#grid");
    if (!grid || !$("#q")) return;
    var q = $("#q"), stock = $("#instock"), count = $("#result-count"), tabsEl = $("#cat-tabs");
    var params = new URLSearchParams(location.search);
    if (params.get("q")) q.value = params.get("q");
    var activeCat = params.get("cat") || "";

    function norm(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, ""); }
    function render(list) {
      var terms = norm(q.value).split(/\s+/).filter(Boolean);
      var shown = list.filter(function (p) {
        if (activeCat && p.category !== activeCat) return false;
        if (stock.checked && !p.inStock) return false;
        var hay = norm(p.title + " " + p.description);
        return terms.every(function (t) { return hay.indexOf(t) !== -1; });
      });
      grid.textContent = "";
      if (!shown.length) {
        grid.appendChild(el("div", { class: "empty", style: "grid-column:1/-1" }, [
          el("p", { text: list.length ? "Nothing matches your search." : "No products yet. Check back soon, or see our latest on Instagram." })
        ]));
      } else {
        shown.forEach(function (p) { grid.appendChild(productCard(p)); });
      }
      count.textContent = list.length ? shown.length + " of " + list.length : "";
    }

    // Filter tabs: "All" plus every category that has at least one product.
    function drawTabs(list) {
      var used = {};
      list.forEach(function (p) { if (p.category) used[p.category] = (used[p.category] || 0) + 1; });
      var cats = categoriesCache.filter(function (c) { return used[c.slug]; });
      if (activeCat && !cats.some(function (c) { return c.slug === activeCat; })) activeCat = "";
      tabsEl.textContent = "";
      if (!cats.length) { tabsEl.hidden = true; return; }
      tabsEl.hidden = false;
      [{ slug: "", name: "All" }].concat(cats).forEach(function (c) {
        tabsEl.appendChild(el("button", {
          class: "tab" + (c.slug === activeCat ? " on" : ""), type: "button", role: "tab",
          "aria-selected": c.slug === activeCat ? "true" : "false", text: c.name,
          onclick: function () {
            activeCat = c.slug;
            var u = new URL(location.href);
            if (activeCat) u.searchParams.set("cat", activeCat); else u.searchParams.delete("cat");
            history.replaceState(null, "", u);
            drawTabs(list); render(list);
          }
        }));
      });
    }

    loadProducts().then(function (list) {
      drawTabs(list);
      render(list);
      var timer;
      q.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          render(list);
          var u = new URL(location.href);
          if (q.value.trim()) u.searchParams.set("q", q.value.trim()); else u.searchParams.delete("q");
          history.replaceState(null, "", u);
        }, 120);
      });
      stock.addEventListener("change", function () { render(list); });
    }).catch(function () {
      grid.appendChild(el("div", { class: "empty", style: "grid-column:1/-1" }, [el("p", { text: "We could not load the products. Please refresh the page." })]));
    });
  }

  // ---------- product page (server-built page, this adds the buttons) ----------
  function initProductPage() {
    $all("[data-add]").forEach(function (b) {
      b.addEventListener("click", function () {
        var opts = {}, missing = null;
        $all(".opt").forEach(function (g) {
          var picked = g.querySelector("input:checked");
          g.classList.toggle("missing", !picked);
          if (picked) opts[g.getAttribute("data-opt")] = picked.value; else if (!missing) missing = g;
        });
        if (missing) { toast("Please choose a " + missing.getAttribute("data-opt")); missing.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
        addToCart(b.getAttribute("data-add"), opts);
      });
    });
    var main = $("#main-photo");
    $all("[data-thumb]").forEach(function (t) {
      t.addEventListener("click", function () {
        if (main) main.src = t.getAttribute("data-thumb");
        $all("[data-thumb]").forEach(function (o) { o.classList.remove("on"); });
        t.classList.add("on");
      });
    });
  }

  // ---------- cart + checkout ----------
  function initCart() {
    var root = $("#cart-root");
    if (!root || !$("#checkout")) return;
    var linesEl = $("#lines"), form = $("#checkout"), errEl = $("#form-error"), btn = $("#place-btn");
    var catalog = {};

    function priceFor(subtotal) {
      return subtotal >= cfg.freeShippingAbove ? 0 : cfg.shippingFee;
    }

    function draw() {
      var items = readCart().filter(function (i) { return catalog[i.id]; });
      // drop items that no longer exist
      if (items.length !== readCart().length) writeCart(items);
      $("#cart-loading").hidden = true;
      $("#cart-empty").hidden = items.length > 0;
      $("#cart-content").hidden = items.length === 0;
      if (!items.length) return;

      linesEl.textContent = "";
      var sub = 0, blocked = false;
      items.forEach(function (it) {
        var p = catalog[it.id];
        sub += p.price * it.qty;
        if (!p.inStock) blocked = true;
        var img = p.images && p.images[0] ? el("img", { src: p.images[0], alt: "", loading: "lazy" }) : el("div", { class: "noimg" });
        var info = el("div", {}, [
          el("a", { class: "title", href: "/p/" + encodeURIComponent(p.id), text: p.title }),
          optText(it) ? el("div", { class: "opts-line", text: optText(it) }) : null,
          p.inStock ? null : el("div", { class: "error small", text: "Sold out. Please remove it." }),
          el("div", { class: "qty" }, [
            el("button", { type: "button", "aria-label": "Fewer", text: "\u2212", onclick: function () { change(lineKey(it), -1); } }),
            el("span", { text: String(it.qty) }),
            el("button", { type: "button", "aria-label": "More", text: "+", onclick: function () { change(lineKey(it), 1); } }),
            el("button", { type: "button", class: "linkbtn", text: "Remove", onclick: function () { remove(lineKey(it)); } })
          ])
        ]);
        linesEl.appendChild(el("div", { class: "line" }, [img, info, el("strong", { text: inr(p.price * it.qty) })]));
      });
      var ship = priceFor(sub);
      $("#t-sub").textContent = inr(sub);
      $("#t-ship").textContent = ship === 0 ? "Free" : inr(ship);
      $("#t-total").textContent = inr(sub + ship);
      $("#ship-hint").textContent = ship > 0 && cfg.freeShippingAbove
        ? "Add " + inr(cfg.freeShippingAbove - sub) + " more for free shipping."
        : "";
      btn.disabled = blocked;
    }

    function optText(it) {
      var o = it.opts || {};
      return Object.keys(o).map(function (k) { return k + ": " + o[k]; }).join(" \u00B7 ");
    }
    function change(key, d) {
      var max = cfg.maxQtyPerItem || 10;
      var items = readCart().map(function (i) { return lineKey(i) === key ? { id: i.id, qty: Math.min(Math.max(i.qty + d, 1), max), opts: i.opts || {} } : i; });
      writeCart(items); draw();
    }
    function remove(key) { writeCart(readCart().filter(function (i) { return lineKey(i) !== key; })); draw(); }

    function drawMethods() {
      var host = $("#methods");
      var opts = [];
      if (cfg.razorpayEnabled) opts.push(["razorpay", "Pay online now", "Cards, UPI, netbanking and wallets (Razorpay)"]);
      if (cfg.upiEnabled) opts.push(["upi", "UPI after confirmation", "We confirm your order, then you pay by UPI"]);
      if (cfg.codEnabled) opts.push(["cod", "Cash on delivery", "Pay the courier when it arrives"]);
      if (!opts.length) { host.appendChild(el("p", { class: "error", text: "No payment options are switched on yet." })); btn.disabled = true; return; }
      opts.forEach(function (o, i) {
        var input = el("input", { type: "radio", name: "method", value: o[0] });
        if (i === 0) input.checked = true;
        var text = el("span", {}, [document.createTextNode(o[1]), el("small", { text: o[2] })]);
        host.appendChild(el("label", { class: "method" }, [input, text]));
      });
    }

    function showError(msg) { errEl.textContent = msg; errEl.hidden = !msg; }

    function done(html) {
      $("#cart-content").hidden = true;
      $("#cart-empty").hidden = true;
      var box = $("#order-done");
      box.textContent = "";
      box.appendChild(html);
      box.hidden = false;
      window.scrollTo(0, 0);
    }
    function successView(orderId, lines) {
      var wrap = el("div", {}, [
        el("div", { class: "tick", text: "\u2713" }),
        el("h2", { text: "Thank you! Your order is placed." }),
        el("p", {}, [document.createTextNode("Order number "), el("span", { class: "oid", text: orderId })])
      ]);
      lines.forEach(function (l) { wrap.appendChild(el("p", { text: l })); });
      wrap.appendChild(el("p", { class: "muted small", text: "Keep your order number handy. Questions? Call " + cfg.phoneDisplay + "." }));
      wrap.appendChild(el("a", { class: "btn", href: "/shop.html", text: "Keep shopping" }));
      return wrap;
    }

    function loadRazorpay() {
      if (window.Razorpay) return Promise.resolve();
      return new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = "https://checkout.razorpay.com/v1/checkout.js";
        s.onload = resolve;
        s.onerror = function () { reject(new Error("Could not load the payment window. Check your internet and try again.")); };
        document.head.appendChild(s);
      });
    }

    function payOnline(res, customer) {
      return loadRazorpay().then(function () {
        return new Promise(function (resolve, reject) {
          var finished = false;
          var rz = new window.Razorpay({
            key: res.payment.keyId,
            amount: res.payment.amount,
            currency: res.payment.currency,
            name: cfg.storeName,
            description: "Order " + res.orderId,
            order_id: res.payment.razorpayOrderId,
            prefill: { name: customer.name, contact: customer.phone, email: customer.email },
            theme: { color: "#8b7bff" },
            handler: function (r) {
              finished = true;
              getJSON("/api/razorpay-verify", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  orderId: res.orderId,
                  razorpay_order_id: r.razorpay_order_id,
                  razorpay_payment_id: r.razorpay_payment_id,
                  razorpay_signature: r.razorpay_signature
                })
              }).then(function () { resolve("paid"); }).catch(function () { resolve("verifying"); });
            },
            modal: { ondismiss: function () { if (!finished) resolve("dismissed"); } }
          });
          rz.on("payment.failed", function () { if (!finished) { finished = true; resolve("failed"); } });
          rz.open();
        });
      });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      showError("");
      var items = readCart();
      if (!items.length) return;
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = v; });
      var customer = { name: data.name, phone: data.phone, email: data.email, line1: data.line1, line2: data.line2, city: data.city, state: data.state, pincode: data.pincode };
      btn.disabled = true;
      btn.textContent = "Placing order...";
      getJSON("/api/order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method: data.method, customer: customer, note: data.note, items: items })
      }).then(function (res) {
        if (res.method === "razorpay") {
          return payOnline(res, customer).then(function (outcome) {
            if (outcome === "paid") { writeCart([]); done(successView(res.orderId, ["Payment received. We will start preparing your order."])); }
            else if (outcome === "verifying") { writeCart([]); done(successView(res.orderId, ["Your payment is being confirmed. If you were charged, your order is safe. We will confirm it shortly."])); }
            else {
              showError(outcome === "failed" ? "The payment did not go through. You can try again, or choose another payment option." : "Payment was cancelled. You can try again or choose another option.");
              btn.disabled = false; btn.textContent = "Place order";
              // The unpaid online order stays on file as "pending"; the owner can ignore or cancel it.
            }
          });
        }
        writeCart([]);
        var lines = [];
        if (res.method === "cod") lines.push("Please keep " + inr(res.total) + " ready to pay the courier when your order arrives.");
        if (res.method === "upi") {
          lines.push("We will contact you on " + customer.phone + " to confirm your order and share how to pay " + inr(res.total) + " by UPI.");
          if (res.upiId) lines.push("UPI ID: " + res.upiId + " (please wait for our confirmation before paying).");
        }
        done(successView(res.orderId, lines));
      }).catch(function (err) {
        showError(err.message);
        btn.disabled = false; btn.textContent = "Place order";
      });
    });

    loadProducts().then(function (list) {
      list.forEach(function (p) { catalog[p.id] = p; });
      drawMethods();
      draw();
    }).catch(function () {
      $("#cart-loading").textContent = "We could not load your cart. Please refresh.";
    });
  }

  // ---------- start ----------
  document.addEventListener("DOMContentLoaded", function () {
    updateCount();
    loadConfig().then(function (c) {
      applyConfig(c);
      initHome(); initShop(); initProductPage(); initCart();
    });
  });
})();
