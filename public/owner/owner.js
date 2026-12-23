/* Owner page: login, orders, products, Instagram import. Plain JavaScript. */
(function () {
  "use strict";
  var TOKEN_KEY = "aetheria-owner-token";
  var token = "";
  try { token = sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) { /* ignore */ }
  var orders = [], products = [], categories = [];

  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else if (k === "value") n.value = attrs[k];
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function inr(n) { return "\u20B9" + Number(n).toLocaleString("en-IN"); }
  function when(iso) {
    try { return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); } catch (e) { return iso; }
  }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, Math.max(2400, String(msg).length * 70));
  }

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ authorization: "Bearer " + token }, opts.headers || {});
    if (opts.body && typeof opts.body !== "string") { opts.body = JSON.stringify(opts.body); opts.headers["content-type"] = "application/json"; }
    return fetch("/api/admin/" + path, opts).then(function (r) {
      if (r.status === 401 && path !== "login") { logout(); throw new Error("Please log in again."); }
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || "Something went wrong.");
        return d;
      });
    });
  }

  // ---------- login ----------
  function showLogin() { $("#login").hidden = false; $("#app").hidden = true; $("#logout").hidden = true; }
  function showApp() { $("#login").hidden = true; $("#app").hidden = false; $("#logout").hidden = false; refresh(); }
  function logout() {
    token = "";
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    showLogin();
  }
  $("#logout").addEventListener("click", logout);
  $("#login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("#login-error"); err.hidden = true;
    fetch("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: $("#pw").value }) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (!res.ok) { err.textContent = res.d.error || "Could not log in."; err.hidden = false; return; }
        token = res.d.token;
        try { sessionStorage.setItem(TOKEN_KEY, token); } catch (e2) { /* ignore */ }
        $("#pw").value = "";
        showApp();
      })
      .catch(function () { err.textContent = "Could not reach the server."; err.hidden = false; });
  });

  // ---------- tabs ----------
  $all(".tab").forEach(function (t) {
    t.addEventListener("click", function () {
      $all(".tab").forEach(function (o) { o.classList.toggle("on", o === t); });
      ["orders", "products", "instagram", "telegram", "posts", "move"].forEach(function (n) { $("#tab-" + n).hidden = n !== t.getAttribute("data-tab"); });
      if (t.getAttribute("data-tab") === "instagram") loadIgStatus();
      if (t.getAttribute("data-tab") === "telegram") loadTelegram();
      if (t.getAttribute("data-tab") === "posts") loadPosts();
    });
  });
  $("#refresh").addEventListener("click", refresh);

  function refresh() {
    return Promise.all([api("orders"), api("products"), api("categories")]).then(function (r) {
      orders = r[0].orders || []; products = r[1].products || []; categories = r[2].categories || [];
      drawOrders(); drawProducts();
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- orders ----------
  var STATUSES = ["new", "confirmed", "packed", "shipped", "delivered", "cancelled"];
  var PAY = ["pending", "unpaid", "paid", "failed", "refunded"];
  var METHOD = { razorpay: "Online (Razorpay)", cod: "Cash on delivery", upi: "UPI after confirmation" };

  function select(options, current, onchange) {
    var s = el("select", { onchange: function () { onchange(s.value); } });
    options.forEach(function (o) { var op = el("option", { value: o, text: o.charAt(0).toUpperCase() + o.slice(1) }); if (o === current) op.selected = true; s.appendChild(op); });
    return s;
  }

  function drawOrders() {
    var host = $("#orders"), term = $("#o-search").value.toLowerCase().trim(), filter = $("#o-filter").value;
    var newCount = orders.filter(function (o) { return o.status === "new"; }).length;
    var badge = $("#new-count"); badge.textContent = newCount; badge.hidden = !newCount;

    var shown = orders.filter(function (o) {
      if (filter && o.status !== filter) return false;
      if (!term) return true;
      var c = o.customer;
      return [o.id, c.name, c.phone, c.email, c.city, c.pincode].join(" ").toLowerCase().indexOf(term) !== -1;
    });
    $("#o-summary").textContent = orders.length ? shown.length + " of " + orders.length + " orders" : "";
    host.textContent = "";
    if (!shown.length) { host.appendChild(el("div", { class: "empty", text: orders.length ? "No orders match." : "No orders yet." })); return; }

    shown.forEach(function (o) {
      var c = o.customer;
      var addr = [c.line1, c.line2, c.city + ", " + c.state + " " + c.pincode].filter(Boolean).join("\n");
      var items = el("ul", {}, o.items.map(function (i) { return el("li", { text: i.qty + " \u00D7 " + i.title + (i.options && Object.keys(i.options).length ? " (" + Object.keys(i.options).map(function (k) { return k + ": " + i.options[k]; }).join(", ") + ")" : "") + " \u2014 " + inr(i.price * i.qty) }); }));
      var card = el("div", { class: "order" + (o.status === "new" ? " is-new" : "") }, [
        el("div", { class: "order-head" }, [
          el("div", {}, [el("span", { class: "oid", text: o.id }), el("span", { class: "pill " + o.paymentStatus, text: o.paymentStatus })]),
          el("span", { class: "muted small", text: when(o.createdAt) + " \u00B7 " + METHOD[o.paymentMethod] })
        ]),
        el("div", { class: "order-cols" }, [
          el("div", {}, [
            el("h4", { text: "Customer" }),
            el("p", {}, [el("strong", { text: c.name }), el("br"), el("a", { href: "tel:+91" + c.phone, text: "+91 " + c.phone }), " \u00B7 ",
              el("a", { href: "https://wa.me/91" + c.phone, rel: "noopener", text: "WhatsApp" }), c.email ? el("br") : null, c.email ? el("a", { href: "mailto:" + c.email, text: c.email }) : null]),
            el("h4", { text: "Ship to" }),
            el("address", { text: addr })
          ]),
          el("div", {}, [
            el("h4", { text: "Items" }), items,
            el("p", { style: "margin-top:.6rem" }, [el("span", { class: "muted", text: "Shipping " + (o.shipping ? inr(o.shipping) : "free") + " \u00B7 " }), el("strong", { text: "Total " + inr(o.total) })]),
            o.note ? el("p", { class: "small" }, [el("strong", { text: "Customer note: " }), o.note]) : null,
            o.paymentNote ? el("p", { class: "error small", text: o.paymentNote }) : null,
            o.razorpay && o.razorpay.paymentId ? el("p", { class: "muted small", text: "Razorpay payment: " + o.razorpay.paymentId }) : null
          ])
        ]),
        el("div", { class: "order-controls" }, [
          el("div", {}, [el("label", { text: "Order status" }), select(STATUSES, o.status, function (v) { update(o.id, { status: v }); })]),
          el("div", {}, [el("label", { text: "Payment" }), select(PAY, o.paymentStatus, function (v) { update(o.id, { paymentStatus: v }); })]),
          el("div", {}, [el("label", { text: "Your note (courier, tracking...)" }), (function () {
            var i = el("input", { type: "text", maxlength: "1000", value: o.ownerNote || "" });
            i.addEventListener("change", function () { update(o.id, { ownerNote: i.value }); });
            return i;
          })()])
        ])
      ]);
      host.appendChild(card);
    });
  }
  function update(id, patch) {
    api("orders/" + encodeURIComponent(id), { method: "POST", body: patch }).then(function (d) {
      orders = orders.map(function (o) { return o.id === id ? d.order : o; });
      drawOrders(); toast("Saved");
    }).catch(function (e) { toast(e.message); drawOrders(); });
  }
  $("#o-search").addEventListener("input", drawOrders);
  $("#o-filter").addEventListener("change", drawOrders);
  $("#csv").addEventListener("click", function () {
    fetch("/api/admin/orders.csv", { headers: { authorization: "Bearer " + token } })
      .then(function (r) { if (!r.ok) throw new Error("Could not download."); return r.blob(); })
      .then(function (b) {
        var a = el("a", { href: URL.createObjectURL(b), download: "aetheria-orders-" + new Date().toISOString().slice(0, 10) + ".csv" });
        document.body.appendChild(a); a.click(); a.remove();
      }).catch(function (e) { toast(e.message); });
  });

  // ---------- products ----------
  function drawProducts() {
    var host = $("#products"); host.textContent = "";
    var hidden = products.filter(function (p) { return !p.active; }).length;
    $("#p-summary").textContent = products.length ? products.length + " products" + (hidden ? " \u00B7 " + hidden + " hidden (need a price or a photo)" : "") : "";
    if (!products.length) host.appendChild(el("div", { class: "empty", text: "No products yet. Add one, or use the Instagram tab." }));
    products.forEach(function (p) {
      var thumb = p.images && p.images[0] ? el("img", { src: p.images[0], alt: "" }) : el("div", { class: "noimg", text: "\u2014" });
      var meta = catName(p.category) + (p.category ? " \u00B7 " : "") + (p.price ? inr(p.price) : "No price") + " \u00B7 " + (p.inStock ? "In stock" : "Sold out") + " \u00B7 " + (p.active ? "Visible" : "Hidden") + (p.source === "instagram" ? " \u00B7 Instagram" : "");
      host.appendChild(el("div", { class: "product-row" }, [
        thumb,
        el("div", {}, [el("strong", { text: p.title }), el("br"), el("span", { class: "muted small", text: meta })]),
        el("button", { class: "btn ghost small", type: "button", text: "Edit", onclick: function () { editForm(p); } })
      ]));
    });
  }
  $("#add-product").addEventListener("click", function () { editForm(null); });
  function catName(slug) {
    if (!slug) return "";
    var c = categories.filter(function (x) { return x.slug === slug; })[0];
    return c ? c.name : "";
  }

  // ---------- categories (add, rename, delete) ----------
  $("#edit-categories").addEventListener("click", function () { categoryForm(); });
  function categoryForm() {
    var host = $("#category-host"); host.textContent = "";
    var rows = categories.map(function (c) { return { slug: c.slug, name: c.name }; });
    var list = el("div", { class: "cat-rows" });
    var err = el("p", { class: "error", hidden: "" });
    function draw() {
      list.textContent = "";
      rows.forEach(function (r, i) {
        var input = el("input", { type: "text", maxlength: "40", value: r.name, "aria-label": "Category name" });
        input.addEventListener("input", function () { r.name = input.value; });
        list.appendChild(el("div", { class: "product-row", style: "grid-template-columns:1fr auto" }, [
          input,
          el("button", { class: "btn danger small", type: "button", text: "Remove", onclick: function () { rows.splice(i, 1); draw(); } })
        ]));
      });
    }
    draw();
    var form = el("form", { class: "panel", style: "margin-bottom:1rem" }, [
      el("h2", { text: "Categories" }),
      el("p", { class: "muted small", text: "Shown as filter tabs in the shop. Putting a hashtag like #watches or #rccars in an Instagram caption files that post in the matching category. Removing a category leaves its products without a category." }),
      list, err,
      el("p", { style: "display:flex;gap:.6rem;flex-wrap:wrap;margin-top:1rem" }, [
        el("button", { class: "btn ghost small", type: "button", text: "+ Add category", onclick: function () { rows.push({ slug: "", name: "" }); draw(); } }),
        el("button", { class: "btn small", type: "submit", text: "Save" }),
        el("button", { class: "btn ghost small", type: "button", text: "Cancel", onclick: function () { host.textContent = ""; } })
      ])
    ]);
    form.addEventListener("submit", function (e) {
      e.preventDefault(); err.hidden = true;
      // A renamed category keeps its link name; only new ones get a fresh one.
      api("categories", { method: "PUT", body: { categories: rows } }).then(function () {
        host.textContent = ""; toast("Saved"); refresh();
      }).catch(function (e2) { err.textContent = e2.message; err.hidden = false; });
    });
    host.appendChild(form);
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1400, s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = function () { reject(new Error("That file is not a photo this browser can read.")); };
      img.src = url;
    });
  }

  function editForm(p) {
    var host = $("#product-form-host"); host.textContent = "";
    var images = (p && p.images ? p.images : []).slice();
    var title = el("input", { type: "text", maxlength: "120", value: p ? p.title : "" });
    var price = el("input", { type: "number", min: "1", step: "1", inputmode: "numeric", value: p && p.price ? String(p.price) : "" });
    var desc = el("textarea", { maxlength: "5000" }); desc.value = p ? p.description : "";
    var stock = el("input", { type: "checkbox" }); stock.checked = p ? p.inStock : true;
    var active = el("input", { type: "checkbox" }); active.checked = p ? p.active : true;
    var photos = el("div", { class: "photos" });
    var cat = el("select", {}, [el("option", { value: "", text: "No category" })].concat(categories.map(function (c) { return el("option", { value: c.slug, text: c.name }); })));
    cat.value = p && p.category ? p.category : "";
    if (cat.value !== (p && p.category ? p.category : "")) cat.value = "";
    // Choices the customer picks, and facts shown on the page. One per line.
    var PRESETS = {
      shoes: { options: "Size: UK 6, UK 7, UK 8, UK 9, UK 10, UK 11", details: "Material: \nColour: \nFor: Men" },
      dresses: { options: "Size: S, M, L, XL, XXL", details: "Fabric: \nColour: \nFit: Regular" },
      watches: { options: "Strap colour: Black, Brown, Silver", details: "Movement: \nCase size: \nStrap: \nDial colour: \nWater resistance: \nBox included: Yes" },
      "rc-cars": { options: "Colour: Red, Blue, Black", details: "Scale: 1:16\nBattery: \nRun time: \nRange: \nSpeed: \nAge: 8+" },
      accessories: { options: "", details: "Type: \nMaterial: \nColour: " }
    };
    function toLines(list, a, b) { return (list || []).map(function (g) { return g[a] + ": " + (Array.isArray(g[b]) ? g[b].join(", ") : g[b]); }).join("\n"); }
    var opts = el("textarea", { rows: "3", maxlength: "900", placeholder: "Size: S, M, L, XL" }); opts.value = p ? toLines(p.options, "name", "values") : "";
    var det = el("textarea", { rows: "4", maxlength: "1500", placeholder: "Fabric: Cotton\nFit: Regular" }); det.value = p ? toLines(p.details, "name", "value") : "";
    var fill = el("button", { class: "btn ghost small", type: "button", text: "Fill the usual ones for this category", onclick: function () {
      var pr = PRESETS[cat.value];
      if (!pr) { toast("Pick a category first"); return; }
      opts.value = pr.options; det.value = pr.details;
    } });
    function parseLines(text, split) {
      return String(text || "").split(/\r?\n/).map(function (l) {
        var i = l.indexOf(":"); if (i < 1) return null;
        var name = l.slice(0, i).trim(), rest = l.slice(i + 1).trim();
        return name && rest ? split(name, rest) : null;
      }).filter(Boolean);
    }
    var err = el("p", { class: "error", hidden: "" });

    function drawPhotos() {
      photos.textContent = "";
      images.forEach(function (u, i) {
        photos.appendChild(el("div", { class: "photo" }, [el("img", { src: u, alt: "" }), el("button", { type: "button", "aria-label": "Remove photo", text: "\u00D7", onclick: function () { images.splice(i, 1); drawPhotos(); } })]));
      });
    }
    drawPhotos();
    var file = el("input", { type: "file", accept: "image/*", multiple: "" });
    file.addEventListener("change", function () {
      var list = Array.prototype.slice.call(file.files);
      list.reduce(function (chain, f) {
        return chain.then(function () { return shrink(f); }).then(function (dataUrl) { return api("upload", { method: "POST", body: { dataUrl: dataUrl } }); })
          .then(function (d) { images.push(d.url); drawPhotos(); });
      }, Promise.resolve()).catch(function (e) { toast(e.message); }).then(function () { file.value = ""; });
    });

    function field(label, input) { return el("div", { class: "full" }, [el("label", { text: label }), input]); }
    var form = el("form", { class: "panel", style: "margin-bottom:1rem" }, [
      el("h2", { text: p ? "Edit product" : "New product" }),
      el("div", { class: "form-grid" }, [
        field("Title", title), field("Price (\u20B9, whole rupees)", price), field("Category", cat), field("Description", desc),
        field("Choices for the customer (one per line, like Size: S, M, L)", opts),
        field("Details to show (one per line, like Fabric: Cotton)", det),
        el("div", { class: "full" }, [fill]),
        el("div", { class: "full" }, [el("label", { text: "Photos" }), photos, file]),
        el("div", {}, [el("label", { class: "check" }, [stock, "In stock"])]),
        el("div", {}, [el("label", { class: "check" }, [active, "Visible in the shop"])])
      ]),
      err,
      el("p", { style: "display:flex;gap:.6rem;flex-wrap:wrap;margin-top:1rem" }, [
        el("button", { class: "btn small", type: "submit", text: "Save" }),
        el("button", { class: "btn ghost small", type: "button", text: "Cancel", onclick: function () { host.textContent = ""; } }),
        p ? el("button", { class: "btn danger small", type: "button", text: "Delete", onclick: function () {
          if (!confirm("Delete \"" + p.title + "\"? Past orders keep their details.")) return;
          api("products/" + encodeURIComponent(p.id), { method: "DELETE" }).then(function () { host.textContent = ""; toast("Deleted"); refresh(); }).catch(function (e) { toast(e.message); });
        } }) : null
      ])
    ]);
    form.addEventListener("submit", function (e) {
      e.preventDefault(); err.hidden = true;
      var body = { title: title.value, price: Number(price.value), description: desc.value, images: images, category: cat.value, inStock: stock.checked, active: active.checked,
        options: parseLines(opts.value, function (n, r) { return { name: n, values: r.split(",").map(function (v) { return v.trim(); }).filter(Boolean) }; }),
        details: parseLines(det.value, function (n, r) { return { name: n, value: r }; }) };
      var req = p ? api("products/" + encodeURIComponent(p.id), { method: "PUT", body: body }) : api("products", { method: "POST", body: body });
      req.then(function () { host.textContent = ""; toast("Saved"); refresh(); }).catch(function (e2) { err.textContent = e2.message; err.hidden = false; });
    });
    host.appendChild(form);
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- Instagram ----------
  function loadIgStatus() {
    var box = $("#ig-status");
    api("instagram/status").then(function (d) {
      if (!d.tokenSet) { box.textContent = "Not connected yet. Add INSTAGRAM_TOKEN in Netlify (see the README, step 'Instagram')."; return; }
      if (!d.last) { box.textContent = "Connected. No import has run yet."; return; }
      box.textContent = d.last.ok
        ? "Last import " + when(d.last.at) + ": " + d.last.imported + " new, " + d.last.skipped + " already in the shop" + (d.last.needsPrice ? ", " + d.last.needsPrice + " need a price (see Products)." : ".")
        : "Last import " + when(d.last.at) + " failed: " + d.last.error + (d.last.hint ? "\n\nWhat to do: " + d.last.hint : "");
    }).catch(function (e) { box.textContent = e.message; });
  }
  $("#ig-sync").addEventListener("click", function () {
    var b = $("#ig-sync"); b.disabled = true; b.textContent = "Importing...";
    api("instagram/sync", { method: "POST", body: { pages: 8 } }).then(function (d) {
      toast(d.ok ? d.imported + " imported" + (d.partial ? ". There are more posts. Tap Import now again to continue." : "") : "Failed: " + (d.hint || d.error) + (d.detail ? "\n\nDetails: " + d.detail : "")); loadIgStatus(); return refresh();
    }).catch(function (e) { toast(e.message); }).then(function () { b.disabled = false; b.textContent = "Import now (reads back up to 200 posts)"; });
  });

  // ---------- Posts ----------
  var posts = [], shown = 10;
  function loadPosts() {
    api("queue").then(function (d) { posts = d.items || []; renderPosts(); }).catch(function (e) { toast(e.message); });
  }
  function renderPosts() {
    var host = $("#q-list"); host.textContent = "";
    var text = $("#q-search").value.trim().toLowerCase(), posted = $("#q-filter").value === "posted";
    var rows = posts.filter(function (p) { return p.posted === posted && p.title.toLowerCase().indexOf(text) !== -1; });
    $("#q-count").textContent = rows.length + (posted ? " posted" : " waiting");
    rows.slice(0, shown).forEach(function (p) { host.appendChild(postCard(p)); });
    $("#q-more").hidden = rows.length <= shown;
  }
  function postCard(p) {
    var caption = el("textarea", { rows: "8", style: "width:100%" });
    caption.value = p.caption;
    var rights = el("input", { type: "checkbox" });
    rights.checked = p.rightsConfirmed;
    var files = null;

    function allowed() {
      if (p.brandFound && !rights.checked) { toast("Tick the rights box first"); return false; }
      return true;
    }
    function send(action) {
      return api("queue/" + encodeURIComponent(p.id), { method: "POST", body: { action: action, rights: rights.checked, caption: caption.value } });
    }
    function act(action, message) {
      send(action).then(function () { toast(message); if (action !== "save") loadPosts(); }).catch(function (e) { toast(e.message); });
    }
    function copy() {
      return navigator.clipboard.writeText(caption.value).then(function () { return true; }, function () { caption.select(); return false; });
    }
    // Phones only allow sharing right after a tap, so the photos are fetched first and shared on a second tap.
    function share(btn) {
      if (!allowed()) return;
      if (files) {
        copy();
        navigator.share({ files: files, text: caption.value }).catch(function (e) { if (e.name !== "AbortError") toast("Sharing failed. Save the photos instead."); });
        return;
      }
      btn.disabled = true; btn.textContent = "Getting photos...";
      Promise.all(p.images.map(function (src, i) {
        return fetch(src).then(function (r) { if (!r.ok) throw new Error(); return r.blob(); }).then(function (b) {
          return new File([b], p.id + "-" + (i + 1) + "." + (b.type.split("/")[1] || "jpg").replace("jpeg", "jpg"), { type: b.type });
        });
      })).then(function (list) {
        if (!navigator.canShare || !navigator.canShare({ files: list })) throw new Error();
        files = list; btn.disabled = false; btn.textContent = "Tap again to share";
      }).catch(function () { btn.disabled = false; btn.textContent = "Share to Instagram"; toast("Sharing is not available here. Save the photos and copy the caption."); });
    }

    var card = el("div", { class: "panel", style: "margin-top:1rem" }, [
      el("h3", { text: p.title }),
      el("div", { style: "display:flex;gap:.5rem;overflow-x:auto" }, p.images.map(function (src, i) {
        return el("a", { href: src, download: p.id + "-" + (i + 1) + ".jpg" }, [el("img", { src: src, alt: "", loading: "lazy", style: "height:140px;border-radius:10px" })]);
      })),
      el("p", { class: "muted", text: "Tap a photo to save it." })
    ]);
    if (p.blocked) card.appendChild(el("p", { class: "error", text: "Replica or quality-grade wording found. This cannot be posted." }));
    if (p.error) card.appendChild(el("p", { class: "error", text: p.error }));
    card.appendChild(caption);
    if (p.brandFound && !p.blocked) card.appendChild(el("label", {}, [rights, " A brand name was found. I have the rights to sell and post this."]));
    var buttons = el("div", { class: "toolbar", style: "margin-top:.8rem" });
    function button(label, cls, fn) {
      var b = el("button", { type: "button", class: "btn small " + cls, text: label });
      b.addEventListener("click", function () { fn(b); });
      buttons.appendChild(b);
    }
    if (!p.blocked) {
      button("Share to Instagram", "", share);
      button("Copy caption", "ghost", function () { if (allowed()) copy().then(function (ok) { toast(ok ? "Caption copied" : "Press and hold to copy"); }); });
      button("Save caption", "ghost", function () { if (allowed()) act("save", "Saved"); });
      if (!p.posted) {
        button("Post first photo now", "ghost", function () { if (allowed() && window.confirm("Post this to Instagram now?")) act("publish", "Posted"); });
        button("Mark as posted", "ghost", function () { if (allowed()) act("posted", "Marked as posted"); });
      }
    }
    button("Remove from queue", "danger", function () { if (window.confirm("Remove from the queue? It stays in your shop.")) act("remove", "Removed"); });
    card.appendChild(buttons);
    return card;
  }
  $("#q-search").addEventListener("input", function () { shown = 10; renderPosts(); });
  $("#q-filter").addEventListener("change", function () { shown = 10; renderPosts(); });
  $("#q-more").addEventListener("click", function () { shown += 10; renderPosts(); });

  // ---------- Telegram ----------
  function loadTelegram() {
    var box = $("#tg-status");
    api("telegram/status").then(function (d) {
      var lines = [];
      lines.push(d.tokenSet ? "Bot token: set." : "Bot token: missing (add TELEGRAM_BOT_TOKEN in Netlify).");
      lines.push(d.secretSet ? "Webhook secret: set." : "Webhook secret: missing (add TELEGRAM_WEBHOOK_SECRET in Netlify, any long random text).");
      lines.push(d.channels.length ? "Channels allowed: " + d.channels.join(", ") : "No channels allowed yet. Add TELEGRAM_CHANNEL_IDS in Netlify.");
      if (d.unknownChat) lines.push("A post came from a channel that is not allowed: " + (d.unknownChat.title || "") + " (id " + d.unknownChat.id + "). Add that id to TELEGRAM_CHANNEL_IDS only if you own the channel or have permission to use its posts.");
      if (d.lastUpdate) lines.push("Last import: " + when(d.lastUpdate.at));
      box.textContent = lines.join("\n");
    }).catch(function (e) { box.textContent = e.message; });
  }
  $("#tg-connect").addEventListener("click", function () {
    api("telegram/setup", { method: "POST" }).then(function () { toast("Telegram connected"); loadTelegram(); }).catch(function (e) { toast(e.message); });
  });
  // ---------- Move from Netlify ----------
  $("#mv-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var b = $("#mv-go"), box = $("#mv-status"); b.disabled = true; b.textContent = "Copying..."; box.hidden = true;
    api("migrate", { method: "POST", body: { url: $("#mv-url").value, password: $("#mv-pw").value } }).then(function (d) {
      box.textContent = "Copied " + d.products + " products, " + d.orders + " orders and " + d.photosCopied + " photos." + (d.photosLeft ? "\n" + d.photosLeft + " photos are left. Tap Copy now again." : "\nAll photos are here. You can check the Products tab.");
      box.hidden = false; refresh();
    }).catch(function (err) { box.textContent = err.message; box.hidden = false; }).then(function () { b.disabled = false; b.textContent = "Copy now"; });
  });

  // ---------- start ----------
  if (token) showApp(); else showLogin();
})();
