# Production Deployment Guide — `store.vcfzc.com`

**Entity:** VINTAGE CONSULTANTS FZC LLC (Ajman NuVentures Centre Free Zone, License #2621621834888)

## Step 1: Rotate & Prepare Your Ziina API Key
1. In your Ziina Business app / developer portal, revoke any previously shared API key and generate a fresh key.
2. Keep the new key strictly private — you will paste it directly into Cloudflare encrypted Secrets in Step 4.

## Step 2: Install Dependencies & Authenticate Cloudflare
```bash
npm install
npx wrangler login
```

## Step 3: Create & Migrate the Cloudflare D1 Database
```bash
npx wrangler d1 create store-vcfzc-db
```
Copy the returned `database_id`, uncomment the `d1_databases` block in `wrangler.jsonc`, paste your `database_id`, and run:
```bash
npx wrangler d1 execute store-vcfzc-db --remote --file=./schema.sql
```
*(The Worker automatically seeds all 12 NVIDIA GPUs on its first `/api/bootstrap` call.)*

## Step 4: Set Encrypted Cloudflare Secrets
```bash
npx wrangler secret put ZIINA_API_KEY
npx wrangler secret put ZIINA_WEBHOOK_SECRET
npx wrangler secret put ADMIN_TOKEN
```

## Step 5: Deploy to Production & Bind `store.vcfzc.com`
```bash
npm run deploy
```
Then in **Cloudflare Dashboard → Workers & Pages → `store-vcfzc` → Settings → Domains & Routes**, click **Add → Custom Domain** and enter **`store.vcfzc.com`**.

## Step 6: Register Ziina Webhook
Register your live webhook so Ziina pushes instant payment confirmations to Cloudflare D1:
```bash
curl -X POST https://api-v2.ziina.com/api/webhook \
  -H "Authorization: Bearer YOUR_NEW_ZIINA_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://store.vcfzc.com/api/webhooks/ziina","secret":"YOUR_ZIINA_WEBHOOK_SECRET"}'
```

## Step 7: Test End-to-End, Then Flip to Live Mode
1. Visit `https://store.vcfzc.com`, add a GPU to the cart, test both **Ziina Sandbox (`test: true`)** with any test card number and **SWIFT / TT Wire Transfer (USD)** switching between **Mashreq Bank PSC (Dubai)** and **Wio Bank PJSC (Abu Dhabi)**.
2. Once verified, change `"ZIINA_TEST_MODE": "false"` in `wrangler.jsonc` and run `npm run deploy` to accept live customer payments.

## Step 8: Updating Prices From Official B2B Suppliers
Click **B2B Supplier CSV Price Sync** in the storefront footer, enter your `ADMIN_TOKEN`, and paste updated rows using the format in `b2b-supplier-template.csv`.
