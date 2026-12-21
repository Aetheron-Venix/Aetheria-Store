# Aetheria Studio store

Website for Instagram @_aetheria.studio_, running on Netlify.
Contact: +91 73567 80923

- Intro pages, shop with search, product pages, cart and checkout, policies
- Payments: Razorpay (online), cash on delivery, UPI after confirmation
- Private owner page at `/owner/`: orders with full customer details and addresses, status changes, CSV export, product management, Instagram import
- Categories (Watches, Dresses, Shoes, RC Cars, Accessories by default): filter tabs in the shop, a category picker on each product, and a Categories button on the owner Products tab to add, rename or remove them
- Every product has its own shareable page at `/p/<id>`
- Google Shopping product feed at `/feed.xml`, plus `/sitemap.xml` and `/robots.txt`
- Instagram posts are imported automatically every hour

There is no build step. The pages are plain HTML in `public/`, and the backend is in `netlify/functions/`.

# Folder layout (keep it exactly like this)

```
netlify.toml
package.json
public/            pages, css, js, owner page
netlify/functions/ backend endpoints
netlify/lib/       shared backend code (settings are in config.mjs)
```

## 1. Put it on GitHub

1. Delete the old files in the repo (`src`, `index.html`, `netlify.toml`, `package.json`, `readme`).
2. Unzip this project on a computer.
3. On GitHub: Add file > Upload files, and drag in the CONTENTS of the unzipped folder (drag the folders themselves, not files one by one). GitHub keeps folders when you drag folders. Commit.
4. Check the repo shows `netlify`, `public`, `netlify.toml` and `package.json` at the top.

## 2. Deploy on Netlify

1. Add new project > Import from Git > pick this repo.
2. Build command: leave empty. Publish directory: `public`. (Functions directory is read from `netlify.toml`.)
3. Site configuration > Environment variables, add:
   - `ADMIN_PASSWORD`: your owner password (at least 6 characters, make it long)
4. Deploy. The shop is the home page; the owner page is `/owner/`.

## 3. First test (do this before anything else)

1. Open `/owner/`, log in, Products > Add product, with a photo and a price.
2. Open the shop, add it to the cart, place a cash-on-delivery order.
3. Back on `/owner/`, tap Refresh: the order appears with name, phone and address.

## 4. Later, one at a time

### Razorpay (online payments)
1. Razorpay dashboard > Account & Settings > API Keys. Start with Test mode keys.
2. Add to Netlify: `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Redeploy.
3. Webhooks > Add: URL `https://YOUR-SITE/api/razorpay-webhook`, pick a secret, events `payment.captured`, `order.paid`, `payment.failed`. Put the same secret in Netlify as `RAZORPAY_WEBHOOK_SECRET`. Redeploy.
4. Test with Razorpay's test cards, then swap to Live keys.

### Instagram import
Needs a Professional (Business or Creator) Instagram account.
1. developers.facebook.com > create an app > add the Instagram product ("Instagram API with Instagram Login").
2. Add your account as an Instagram tester, accept the invite in Instagram (Settings > Apps and websites).
3. Generate a long-lived access token for the account.
4. Add to Netlify: `INSTAGRAM_TOKEN`. Redeploy.
5. `/owner/` > Instagram > Import now.

A hashtag in the caption files the post in a category: `#watches`, `#dresses`, `#shoes`, `#rccars`, `#accessories` (singular such as `#watch` also works, and new categories you add work the same way by their name). No matching hashtag means no category; pick one in Products.

Posts with a price in the caption (`₹1,299`, `Rs 450`, `Price: 799`, `799/-`) go live automatically. Posts without a price are added hidden; set a price in Products and tick "Visible". The token renews itself.

### Google Shopping
1. Open Google Merchant Center and verify and claim your website.
2. Products > Feeds > add a feed with "Scheduled fetch" and the address `https://YOUR-SITE/feed.xml`.
3. Enter shipping and returns in Merchant Center so they match `public/policies.html`.
4. Products need a photo and a price to appear in the feed. Google review can take days.

## Things to know and to edit

- **Settings** (name, phone, Instagram handle, shipping fee, free-shipping amount, UPI ID): `netlify/lib/config.mjs`.
- **Policies text** in `public/policies.html` is a draft. Edit it to match what you really do.
- **No order alerts.** You must open `/owner/` to see new orders (a red number on the Orders tab counts new ones).
- **Stock** is only "in stock" or "sold out", no quantities. Mark a product sold out on the Products tab.
- Online orders that were started but not paid stay in the list as "pending". Ignore or cancel them.
- Orders and products are stored in Netlify Blobs (built in, no setup).
- Changing `ADMIN_PASSWORD` logs the owner out everywhere.

<!-- Redeployed on the aetheria-studio-shop project with its environment variables -->
