import {
  ENTITY,
  SWIFT_BANKS,
  ZIINA_SUPPORTED_CURRENCIES,
  THREE_DECIMAL_CURRENCIES,
  ZIINA_MAX_AED,
  AED_PER_USD_PEG,
  RESTRICTED_COUNTRIES,
  COUNTRY_TO_CURRENCY,
  FALLBACK_FX_USD,
  DEFAULT_PRODUCTS
} from "./catalog.js";
import { quoteAllCarriers } from "./carriers.js";

const ZIINA_BASE = "https://api-v2.ziina.com/api";
const ZIINA_WEBHOOK_IPS = new Set([
  "3.29.184.186",
  "3.29.190.95",
  "20.233.47.127",
  "13.202.161.181"
]);

const SEC_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin"
};

let fxCache = { rates: FALLBACK_FX_USD, fetchedAt: 0, source: "fallback" };

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SEC_HEADERS,
      ...extraHeaders
    }
  });
}

async function getFxRates() {
  const now = Date.now();
  if (now - fxCache.fetchedAt < 6 * 3600 * 1000 && fxCache.source === "live") {
    return fxCache;
  }
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      cf: { cacheTtl: 21600, cacheEverything: true }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.result === "success" && data.rates) {
        const merged = { ...FALLBACK_FX_USD };
        for (const k of Object.keys(FALLBACK_FX_USD)) {
          if (typeof data.rates[k] === "number" && data.rates[k] > 0) {
            merged[k] = data.rates[k];
          }
        }
        fxCache = {
          rates: merged,
          fetchedAt: now,
          source: "live",
          updatedUtc: data.time_last_update_utc || new Date().toISOString()
        };
        return fxCache;
      }
    }
  } catch {
    // Fall back silently to static reference table
  }
  return fxCache;
}

async function loadProducts(env) {
  if (env && env.DB) {
    try {
      const { results } = await env.DB.prepare("SELECT * FROM products ORDER BY price_usd DESC").all();
      if (results && results.length > 0) return results;

      // Auto-seed D1 on first request if empty
      const stmt = env.DB.prepare(
        `INSERT OR IGNORE INTO products
        (sku, name, series, category, architecture, vram, cuda_cores, memory_bus, tdp_w, pcie_gen,
         supplier_cost_usd, margin_pct, price_usd, weight_kg, dim_cm, stock_qty, stock_status, demand_badge, image_url, summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const batch = DEFAULT_PRODUCTS.map((p) =>
        stmt.bind(
          p.sku, p.name, p.series, p.category, p.architecture, p.vram, p.cuda_cores, p.memory_bus,
          p.tdp_w, p.pcie_gen, p.supplier_cost_usd, p.margin_pct, p.price_usd, p.weight_kg,
          p.dim_cm, p.stock_qty, p.stock_status, p.demand_badge, p.image_url, p.summary
        )
      );
      await env.DB.batch(batch);
      const seeded = await env.DB.prepare("SELECT * FROM products ORDER BY price_usd DESC").all();
      if (seeded.results && seeded.results.length > 0) return seeded.results;
    } catch {
      // Fallback to in-memory catalog if D1 table isn't migrated yet
    }
  }
  return DEFAULT_PRODUCTS;
}

function generateOrderId() {
  const d = new Date();
  const ymd = d.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomUUID().split("-")[0].toUpperCase();
  return `VC-${ymd}-${rand}`;
}

function toZiinaMinorUnits(amountMajor, currency) {
  if (THREE_DECIMAL_CURRENCIES.has(currency)) {
    // Ziina requires 3-decimal currencies (KWD, BHD, OMR) rounded to nearest 10 minor units
    return Math.round((amountMajor * 1000) / 10) * 10;
  }
  return Math.round(amountMajor * 100);
}

function hexEqualConstantTime(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacHex(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validateAndPriceCart(rawItems, shipCountry, shipCity, carrierCode, env) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: "Your cart is empty." };
  }
  const cc = String(shipCountry || "").toUpperCase();
  if (!cc || cc.length !== 2) {
    return { error: "Please select a valid shipping country." };
  }
  if (RESTRICTED_COUNTRIES.has(cc)) {
    return { error: "Export control restriction: Shipments to this destination are prohibited." };
  }

  const catalog = await loadProducts(env);
  const bySku = new Map(catalog.map((p) => [p.sku, p]));
  const verifiedItems = [];
  let subtotalUsd = 0;

  for (const row of rawItems) {
    const sku = String(row?.sku || "").trim();
    const qty = Math.max(1, Math.min(50, Math.floor(Number(row?.qty) || 1)));
    const prod = bySku.get(sku);
    if (!prod) return { error: `Unknown SKU in cart: ${sku}` };
    const lineUsd = Number((prod.price_usd * qty).toFixed(2));
    subtotalUsd += lineUsd;
    verifiedItems.push({
      sku: prod.sku,
      name: prod.name,
      vram: prod.vram,
      qty,
      price_usd: prod.price_usd,
      line_usd: lineUsd,
      weight_kg: prod.weight_kg,
      dim_cm: prod.dim_cm
    });
  }

  subtotalUsd = Number(subtotalUsd.toFixed(2));
  const shipQuote = await quoteAllCarriers(cc, shipCity, verifiedItems, env);
  if (shipQuote.restricted) return { error: shipQuote.error };

  const chosen = shipQuote.quotes.find((q) => q.code === carrierCode) || shipQuote.quotes[0];
  const shippingUsd = chosen.freightUsd;
  const insuranceUsd = chosen.insuranceUsd;
  // 5% UAE VAT for domestic UAE shipments; 0% zero-rated export outside UAE
  const vatRate = cc === "AE" ? 0.05 : 0.0;
  const vatUsd = Number(((subtotalUsd + shippingUsd + insuranceUsd) * vatRate).toFixed(2));
  const totalUsd = Number((subtotalUsd + shippingUsd + insuranceUsd + vatUsd).toFixed(2));

  return {
    items: verifiedItems,
    carrier: chosen,
    subtotalUsd,
    shippingUsd,
    insuranceUsd,
    vatRate,
    vatUsd,
    totalUsd,
    totalAed: Number((totalUsd * AED_PER_USD_PEG).toFixed(2))
  };
}

function validateBuyer(buyer) {
  const name = String(buyer?.name || "").trim();
  const company = String(buyer?.company || "").trim();
  const email = String(buyer?.email || "").trim();
  const phone = String(buyer?.phone || "").trim();
  const address = String(buyer?.address || "").trim();
  const city = String(buyer?.city || "").trim();
  const postal = String(buyer?.postal || "").trim();
  const country = String(buyer?.country || "").trim().toUpperCase();

  if (!name || name.length > 150) return { error: "Full name is required." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: "Valid email address is required." };
  if (!phone || phone.length < 6 || phone.length > 40) return { error: "Valid phone / WhatsApp number is required for courier delivery." };
  if (!address || address.length < 5 || address.length > 300) return { error: "Full street shipping address is required." };
  if (!city || city.length > 120) return { error: "Destination city is required." };
  if (!country || country.length !== 2) return { error: "Valid destination country is required." };

  return { name, company, email, phone, address, city, postal, country };
}

async function persistOrder(env, order) {
  if (!env || !env.DB) return;
  try {
    await env.DB.prepare(
      `INSERT INTO orders (
        order_id, payment_method, payment_status, ziina_intent_id, selected_bank,
        buyer_name, buyer_company, buyer_email, buyer_phone,
        ship_address, ship_city, ship_postal, ship_country,
        carrier_code, carrier_name, items_json,
        subtotal_usd, shipping_usd, insurance_usd, vat_usd, total_usd,
        charge_currency, charge_amount_minor,
        visitor_ip, visitor_country, export_decl_accepted, export_decl_timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      order.order_id, order.payment_method, order.payment_status, order.ziina_intent_id || null,
      order.selected_bank || null, order.buyer_name, order.buyer_company || null,
      order.buyer_email, order.buyer_phone, order.ship_address, order.ship_city,
      order.ship_postal || null, order.ship_country, order.carrier_code, order.carrier_name,
      JSON.stringify(order.items), order.subtotal_usd, order.shipping_usd, order.insurance_usd,
      order.vat_usd, order.total_usd, order.charge_currency, order.charge_amount_minor,
      order.visitor_ip || null, order.visitor_country || null, 1, order.export_decl_timestamp
    ).run();
  } catch {
    // Non-fatal if D1 is not bound yet in preview
  }
}

function parseCsvLines(csvText) {
  const lines = String(csvText || "").trim().split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = cols[idx] ?? ""; });
    rows.push(obj);
  }
  return rows;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const visitorCountry = (request.cf && request.cf.country ? String(request.cf.country).toUpperCase() : "AE");
    const visitorIp = request.headers.get("CF-Connecting-IP") || "0.0.0.0";
    const origin = env.SITE_URL || url.origin;

    // 1. HEALTH CHECK
    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({
        status: "ok",
        store: "store.vcfzc.com",
        entity: ENTITY.legalName,
        license: ENTITY.tradeLicense,
        ziinaConfigured: Boolean(env.ZIINA_API_KEY),
        ziinaTestMode: env.ZIINA_TEST_MODE !== "false",
        d1Connected: Boolean(env.DB),
        edgeCountry: visitorCountry,
        timestamp: new Date().toISOString()
      });
    }

    // 2. BOOTSTRAP (GeoIP Country, Detected Currency, Live FX, Catalog, Banks)
    if (url.pathname === "/api/bootstrap" && request.method === "GET") {
      const [fx, products] = await Promise.all([getFxRates(), loadProducts(env)]);
      const detectedCurrency = COUNTRY_TO_CURRENCY[visitorCountry] || "USD";
      return json({
        entity: ENTITY,
        geo: {
          country: visitorCountry,
          restricted: RESTRICTED_COUNTRIES.has(visitorCountry),
          detectedCurrency,
          ziinaNativeCurrency: ZIINA_SUPPORTED_CURRENCIES.has(detectedCurrency) ? detectedCurrency : "USD"
        },
        fx,
        ziina: {
          configured: Boolean(env.ZIINA_API_KEY),
          testMode: env.ZIINA_TEST_MODE !== "false",
          maxAed: ZIINA_MAX_AED,
          maxUsdApprox: Math.floor(ZIINA_MAX_AED / AED_PER_USD_PEG),
          supportedCurrencies: [...ZIINA_SUPPORTED_CURRENCIES]
        },
        banks: Object.values(SWIFT_BANKS),
        products
      });
    }

    // 3. MULTI-CARRIER SHIPPING QUOTE (UAE -> Worldwide)
    if (url.pathname === "/api/shipping/quote" && request.method === "POST") {
      try {
        const body = await request.json();
        const catalog = await loadProducts(env);
        const bySku = new Map(catalog.map((p) => [p.sku, p]));
        const enriched = (Array.isArray(body.items) ? body.items : [])
          .map((it) => {
            const p = bySku.get(String(it?.sku || ""));
            if (!p) return null;
            return { ...p, qty: Math.max(1, Math.min(50, Number(it?.qty) || 1)) };
          })
          .filter(Boolean);

        if (enriched.length === 0) {
          return json({ error: "Add at least one GPU to calculate shipping." }, 400);
        }
        const quote = await quoteAllCarriers(body.country || visitorCountry, body.city || "", enriched, env);
        return json(quote, quote.restricted ? 403 : 200);
      } catch {
        return json({ error: "Invalid shipping quote request." }, 400);
      }
    }

    // 4. ZIINA API v2 CHECKOUT (POST /api/checkout/ziina)
    if (url.pathname === "/api/checkout/ziina" && request.method === "POST") {
      try {
        const body = await request.json();
        if (!body.exportDeclarationAccepted) {
          return json({ error: "You must accept the Export Control & End-Use Declaration before proceeding." }, 400);
        }

        const buyer = validateBuyer(body.buyer);
        if (buyer.error) return json({ error: buyer.error }, 400);

        const priced = await validateAndPriceCart(body.items, buyer.country, buyer.city, body.carrierCode, env);
        if (priced.error) return json({ error: priced.error }, 400);

        if (priced.totalAed > ZIINA_MAX_AED) {
          return json({
            error: `Order total (${priced.totalAed.toLocaleString()} AED) exceeds the Ziina single-card limit of ${ZIINA_MAX_AED.toLocaleString()} AED. Please select Corporate SWIFT / TT Wire Transfer (USD).`,
            requireSwift: true
          }, 400);
        }

        if (!env.ZIINA_API_KEY) {
          return json({
            error: "Ziina API key is not configured yet in Cloudflare Worker Secrets. Add ZIINA_API_KEY under Worker Settings -> Variables and Secrets, or use Corporate SWIFT / TT Wire Transfer."
          }, 503);
        }

        const fx = await getFxRates();
        const reqCurr = String(body.currency || "AED").toUpperCase();
        const chargeCurrency = ZIINA_SUPPORTED_CURRENCIES.has(reqCurr) ? reqCurr : "USD";
        const rate = fx.rates[chargeCurrency] || 1;
        const chargeAmountMajor = priced.totalUsd * rate;
        const chargeAmountMinor = toZiinaMinorUnits(chargeAmountMajor, chargeCurrency);

        const orderId = generateOrderId();
        const operationId = crypto.randomUUID();
        const isTest = env.ZIINA_TEST_MODE !== "false";
        const itemSummary = priced.items.map((i) => `${i.qty}x ${i.sku}`).join(", ").slice(0, 120);

        const ziinaPayload = {
          amount: chargeAmountMinor,
          currency_code: chargeCurrency,
          message: `Order ${orderId} — ${itemSummary} (${ENTITY.legalName})`,
          success_url: `${origin}/order-success.html?order_id=${encodeURIComponent(orderId)}&payment_intent_id={PAYMENT_INTENT_ID}`,
          cancel_url: `${origin}/order-cancel.html?order_id=${encodeURIComponent(orderId)}`,
          failure_url: `${origin}/order-cancel.html?order_id=${encodeURIComponent(orderId)}&failed=1`,
          test: isTest,
          operation_id: operationId,
          allow_tips: false
        };

        const zRes = await fetch(`${ZIINA_BASE}/payment_intent`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.ZIINA_API_KEY}`,
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify(ziinaPayload)
        });

        const zData = await zRes.json().catch(() => ({}));
        if (!zRes.ok || !zData.redirect_url) {
          return json({
            error: zData?.message || zData?.error || "Ziina gateway declined to create the payment intent. Verify ZIINA_API_KEY and currency settings.",
            gatewayStatus: zRes.status
          }, 502);
        }

        await persistOrder(env, {
          order_id: orderId,
          payment_method: isTest ? "ZIINA_TEST" : "ZIINA_LIVE",
          payment_status: "PENDING",
          ziina_intent_id: zData.id,
          buyer_name: buyer.name,
          buyer_company: buyer.company,
          buyer_email: buyer.email,
          buyer_phone: buyer.phone,
          ship_address: buyer.address,
          ship_city: buyer.city,
          ship_postal: buyer.postal,
          ship_country: buyer.country,
          carrier_code: priced.carrier.code,
          carrier_name: priced.carrier.name,
          items: priced.items,
          subtotal_usd: priced.subtotalUsd,
          shipping_usd: priced.shippingUsd,
          insurance_usd: priced.insuranceUsd,
          vat_usd: priced.vatUsd,
          total_usd: priced.totalUsd,
          charge_currency: chargeCurrency,
          charge_amount_minor: chargeAmountMinor,
          visitor_ip: visitorIp,
          visitor_country: visitorCountry,
          export_decl_timestamp: new Date().toISOString()
        });

        return json({
          orderId,
          paymentIntentId: zData.id,
          redirectUrl: zData.redirect_url,
          chargeCurrency,
          chargeAmountMinor,
          testMode: isTest
        });
      } catch (err) {
        return json({ error: "Checkout error: " + (err?.message || "Unexpected failure") }, 500);
      }
    }

    // 5. DUAL-BANK USD SWIFT / TT WIRE CHECKOUT (Mashreq or Wio Dropdown — Strictly USD)
    if (url.pathname === "/api/checkout/swift" && request.method === "POST") {
      try {
        const body = await request.json();
        if (!body.exportDeclarationAccepted) {
          return json({ error: "You must accept the Export Control & End-Use Declaration before generating a Proforma Invoice." }, 400);
        }

        const bankKey = String(body.bankId || "mashreq").toLowerCase();
        const bank = SWIFT_BANKS[bankKey];
        if (!bank) {
          return json({ error: "Please select either Mashreq Bank PSC (Dubai) or Wio Bank PJSC (Abu Dhabi)." }, 400);
        }

        const buyer = validateBuyer(body.buyer);
        if (buyer.error) return json({ error: buyer.error }, 400);

        const priced = await validateAndPriceCart(body.items, buyer.country, buyer.city, body.carrierCode, env);
        if (priced.error) return json({ error: priced.error }, 400);

        const orderId = generateOrderId();
        const issuedAt = new Date().toISOString();

        await persistOrder(env, {
          order_id: orderId,
          payment_method: `SWIFT_USD_${bankKey.toUpperCase()}`,
          payment_status: "AWAITING_WIRE",
          selected_bank: bank.id,
          buyer_name: buyer.name,
          buyer_company: buyer.company,
          buyer_email: buyer.email,
          buyer_phone: buyer.phone,
          ship_address: buyer.address,
          ship_city: buyer.city,
          ship_postal: buyer.postal,
          ship_country: buyer.country,
          carrier_code: priced.carrier.code,
          carrier_name: priced.carrier.name,
          items: priced.items,
          subtotal_usd: priced.subtotalUsd,
          shipping_usd: priced.shippingUsd,
          insurance_usd: priced.insuranceUsd,
          vat_usd: priced.vatUsd,
          total_usd: priced.totalUsd,
          charge_currency: "USD",
          charge_amount_minor: Math.round(priced.totalUsd * 100),
          visitor_ip: visitorIp,
          visitor_country: visitorCountry,
          export_decl_timestamp: issuedAt
        });

        return json({
          orderId,
          issuedAt,
          currency: "USD",
          entity: ENTITY,
          bank,
          buyer,
          carrier: priced.carrier,
          items: priced.items,
          subtotalUsd: priced.subtotalUsd,
          shippingUsd: priced.shippingUsd,
          insuranceUsd: priced.insuranceUsd,
          vatRate: priced.vatRate,
          vatUsd: priced.vatUsd,
          totalUsd: priced.totalUsd,
          paymentReference: orderId,
          visitorIp,
          visitorCountry
        });
      } catch (err) {
        return json({ error: "Proforma generation failed: " + (err?.message || "Unexpected error") }, 500);
      }
    }

    // 6. ORDER / ZIINA PAYMENT INTENT VERIFICATION (GET /api/orders/verify)
    if (url.pathname === "/api/orders/verify" && request.method === "GET") {
      const orderId = url.searchParams.get("order_id") || "";
      const intentId = url.searchParams.get("payment_intent_id") || "";
      let gatewayStatus = "unknown";
      let gatewayData = null;

      if (intentId && intentId !== "{PAYMENT_INTENT_ID}" && env.ZIINA_API_KEY) {
        try {
          const zRes = await fetch(`${ZIINA_BASE}/payment_intent/${encodeURIComponent(intentId)}`, {
            headers: {
              "Authorization": `Bearer ${env.ZIINA_API_KEY}`,
              "Accept": "application/json"
            }
          });
          if (zRes.ok) {
            gatewayData = await zRes.json();
            gatewayStatus = gatewayData.status || "unknown";
            if (env.DB && orderId) {
              const mapped = gatewayStatus === "completed" ? "PAID" : (gatewayStatus === "failed" || gatewayStatus === "canceled" ? gatewayStatus.toUpperCase() : "PENDING");
              await env.DB.prepare("UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE order_id = ?")
                .bind(mapped, orderId)
                .run();
            }
          }
        } catch {
          gatewayStatus = "lookup_error";
        }
      }

      let orderRecord = null;
      if (env.DB && orderId) {
        try {
          orderRecord = await env.DB.prepare("SELECT order_id, payment_method, payment_status, buyer_name, buyer_company, ship_country, carrier_name, total_usd, charge_currency, created_at FROM orders WHERE order_id = ?")
            .bind(orderId)
            .first();
        } catch {
          orderRecord = null;
        }
      }

      return json({
        orderId,
        paymentIntentId: intentId,
        gatewayStatus,
        amount: gatewayData?.amount ?? null,
        currencyCode: gatewayData?.currency_code ?? orderRecord?.charge_currency ?? "USD",
        order: orderRecord
      });
    }

    // 7. ZIINA SECURE WEBHOOK (POST /api/webhooks/ziina)
    if (url.pathname === "/api/webhooks/ziina" && request.method === "POST") {
      const rawBody = await request.text();
      const enforceIp = env.ZIINA_SKIP_IP_CHECK !== "true";
      if (enforceIp && !ZIINA_WEBHOOK_IPS.has(visitorIp)) {
        return json({ error: "Forbidden webhook source IP." }, 403);
      }

      let sigValid = true;
      if (env.ZIINA_WEBHOOK_SECRET) {
        const provided = (request.headers.get("X-Hmac-Signature") || "").trim().toLowerCase();
        const expected = await computeHmacHex(env.ZIINA_WEBHOOK_SECRET, rawBody);
        sigValid = hexEqualConstantTime(provided, expected);
        if (!sigValid) {
          return json({ error: "Invalid HMAC signature." }, 401);
        }
      }

      let parsed = {};
      try { parsed = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON." }, 400); }

      const eventType = parsed.event || "unknown";
      const intent = parsed.data || {};
      const intentId = intent.id || "";
      const zStatus = String(intent.status || "").toLowerCase();

      if (env.DB) {
        try {
          await env.DB.prepare(
            "INSERT INTO webhook_logs (provider, event_type, reference_id, source_ip, signature_valid, payload_json) VALUES (?, ?, ?, ?, ?, ?)"
          ).bind("ziina", eventType, intentId, visitorIp, sigValid ? 1 : 0, rawBody).run();

          if (eventType === "payment_intent.status.updated" && intentId) {
            const mapped = zStatus === "completed" ? "PAID" : (zStatus === "failed" || zStatus === "canceled" ? zStatus.toUpperCase() : "PENDING");
            await env.DB.prepare(
              "UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE ziina_intent_id = ?"
            ).bind(mapped, intentId).run();
          }
        } catch {
          // Keep 200 if D1 table isn't provisioned yet
        }
      }

      return json({ received: true, event: eventType, intentId });
    }

    // 8. B2B SUPPLIER CSV MARGIN SYNC (POST /api/admin/sync-csv)
    if (url.pathname === "/api/admin/sync-csv" && request.method === "POST") {
      if (!env.ADMIN_TOKEN) {
        return json({ error: "ADMIN_TOKEN secret is not configured in Cloudflare Worker Settings." }, 503);
      }
      const providedToken = request.headers.get("X-Admin-Token") || "";
      if (!hexEqualConstantTime(providedToken, env.ADMIN_TOKEN)) {
        return json({ error: "Unauthorized admin token." }, 401);
      }

      try {
        const body = await request.json();
        const rows = parseCsvLines(body.csv || "");
        if (rows.length === 0) return json({ error: "CSV contains no data rows." }, 400);

        let updated = 0;
        if (env.DB) {
          for (const r of rows) {
            const sku = (r.sku || "").trim();
            const cost = Number(r.supplier_cost_usd);
            const margin = Number(r.margin_pct || 12);
            const qty = Math.max(0, Math.floor(Number(r.stock_qty || 0)));
            const status = (r.stock_status || (qty > 0 ? "In Stock — UAE Hub" : "Allocated — Request Quote")).trim();
            if (!sku || !Number.isFinite(cost) || cost <= 0) continue;
            const sellUsd = Math.round(cost * (1 + margin / 100));
            const res = await env.DB.prepare(
              `UPDATE products
               SET supplier_cost_usd = ?, margin_pct = ?, price_usd = ?, stock_qty = ?, stock_status = ?, updated_at = datetime('now')
               WHERE sku = ?`
            ).bind(cost, margin, sellUsd, qty, status, sku).run();
            if (res.meta && res.meta.changes > 0) updated++;
          }
        }
        return json({ ok: true, parsedRows: rows.length, updatedSkus: updated, persistedInD1: Boolean(env.DB) });
      } catch (err) {
        return json({ error: "CSV sync failed: " + (err?.message || "Invalid payload") }, 400);
      }
    }

    // 9. STATIC ASSETS FALLBACK
    return env.ASSETS.fetch(request);
  }
};
