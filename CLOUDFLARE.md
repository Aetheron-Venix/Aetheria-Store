# Running the store on Cloudflare (free plan)

This branch (`cloudflare`) runs the same store as a Cloudflare Worker.
Storage: a D1 database (products, orders, settings) and Workers KV (photos).
Both are created automatically on the first deploy.

## Steps
1. Make a free account at dash.cloudflare.com.
2. Workers & Pages > Create > Import a repository > pick this GitHub repo, branch `cloudflare`.
   Leave the build command empty. Deploy command: `npx wrangler deploy`.
3. After the first deploy, open the Worker > Settings > Variables and Secrets and add the same
   values you have in Netlify: ADMIN_PASSWORD, SESSION_SECRET, INSTAGRAM_TOKEN, INSTAGRAM_USER_ID,
   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, TELEGRAM_BOT_TOKEN,
   TELEGRAM_CHAT_ID, TELEGRAM_CHANNEL_IDS, TELEGRAM_WEBHOOK_SECRET (and SITE_URL once you have a domain).
4. Open `/owner/` on the new address, log in, go to the **Move** tab and copy everything from the old site.
5. Tap Connect on the Telegram tab, and update the Razorpay webhook address.

## Limits to know about (free plan)
- A request may make about 50 outside calls, so Instagram import and the Move tab work in small
  batches. Tap the button again to continue.
- Photo and JSON storage are free within Cloudflare's daily limits, which are far above a small shop.
