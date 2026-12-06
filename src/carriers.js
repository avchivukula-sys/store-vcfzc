import { RESTRICTED_COUNTRIES } from "./catalog.js";

// Shipping Zones from Ajman / Dubai, UAE
const GCC_COUNTRIES = new Set(["SA", "KW", "BH", "QA", "OM"]);
const MENA_SOUTH_ASIA = new Set(["JO", "EG", "LB", "IQ", "IN", "PK", "LK", "BD", "TR", "GE", "AZ"]);
const EUROPE = new Set([
  "GB", "DE", "FR", "NL", "IT", "ES", "BE", "AT", "CH", "SE", "NO", "DK", "FI",
  "IE", "PT", "PL", "CZ", "RO", "HU", "GR", "LU", "SK", "SI", "HR", "BG", "EE", "LV", "LT", "CY", "MT"
]);
const NORTH_AMERICA = new Set(["US", "CA", "MX"]);
const APAC = new Set(["SG", "JP", "KR", "HK", "TW", "MY", "TH", "VN", "ID", "PH", "AU", "NZ"]);

export function getShippingZone(countryCode) {
  const cc = String(countryCode || "AE").toUpperCase();
  if (cc === "AE") return { code: "DOMESTIC", label: "UAE Domestic (Ajman / Dubai Hub)" };
  if (GCC_COUNTRIES.has(cc)) return { code: "GCC", label: "GCC Express Corridor" };
  if (MENA_SOUTH_ASIA.has(cc)) return { code: "MENA_SA", label: "MENA, Caucasus & South Asia" };
  if (EUROPE.has(cc)) return { code: "EUROPE", label: "Europe & United Kingdom" };
  if (NORTH_AMERICA.has(cc)) return { code: "NA", label: "North America" };
  if (APAC.has(cc)) return { code: "APAC", label: "Asia-Pacific & Oceania" };
  return { code: "ROW", label: "Rest of World" };
}

// Base USD rate + per-kg increment by carrier and zone (calibrated to UAE 2026 express air tariffs)
const RATE_TABLE = {
  dhl: {
    name: "DHL Express Worldwide",
    badge: "Fastest Global",
    incoterm: "DAP",
    zones: {
      DOMESTIC: { base: 18, perKg: 2.5, eta: "1 business day" },
      GCC:      { base: 42, perKg: 6.5, eta: "1–2 business days" },
      MENA_SA:  { base: 64, perKg: 10.5, eta: "2–3 business days" },
      EUROPE:   { base: 78, perKg: 12.8, eta: "2–3 business days" },
      NA:       { base: 86, perKg: 14.5, eta: "2–4 business days" },
      APAC:     { base: 82, perKg: 13.8, eta: "2–4 business days" },
      ROW:      { base: 98, perKg: 16.5, eta: "3–5 business days" }
    }
  },
  fedex: {
    name: "FedEx International Priority",
    badge: "Enterprise Air",
    incoterm: "DAP",
    zones: {
      DOMESTIC: { base: 20, perKg: 2.8, eta: "1 business day" },
      GCC:      { base: 45, perKg: 6.8, eta: "1–2 business days" },
      MENA_SA:  { base: 68, perKg: 11.0, eta: "2–3 business days" },
      EUROPE:   { base: 81, perKg: 13.2, eta: "2–3 business days" },
      NA:       { base: 84, perKg: 14.0, eta: "2–3 business days" },
      APAC:     { base: 85, perKg: 14.2, eta: "2–4 business days" },
      ROW:      { base: 102, perKg: 17.0, eta: "3–5 business days" }
    }
  },
  aramex: {
    name: "Aramex Priority Parcel Express",
    badge: "UAE & GCC Value",
    incoterm: "DAP",
    zones: {
      DOMESTIC: { base: 12, perKg: 1.8, eta: "Same / Next day" },
      GCC:      { base: 31, perKg: 5.2, eta: "1–3 business days" },
      MENA_SA:  { base: 52, perKg: 8.8, eta: "2–4 business days" },
      EUROPE:   { base: 68, perKg: 11.2, eta: "3–5 business days" },
      NA:       { base: 74, perKg: 12.6, eta: "4–6 business days" },
      APAC:     { base: 72, perKg: 12.2, eta: "3–6 business days" },
      ROW:      { base: 88, perKg: 14.8, eta: "4–7 business days" }
    }
  },
  emx: {
    name: "Emirates Post (EMX Express)",
    badge: "Official UAE Post",
    incoterm: "DAP",
    zones: {
      DOMESTIC: { base: 10, perKg: 1.5, eta: "1–2 business days" },
      GCC:      { base: 26, perKg: 4.5, eta: "2–4 business days" },
      MENA_SA:  { base: 44, perKg: 7.5, eta: "4–6 business days" },
      EUROPE:   { base: 56, perKg: 9.8, eta: "5–7 business days" },
      NA:       { base: 62, perKg: 11.0, eta: "5–8 business days" },
      APAC:     { base: 59, perKg: 10.4, eta: "5–8 business days" },
      ROW:      { base: 74, perKg: 12.8, eta: "6–10 business days" }
    }
  }
};

export function computePackageMetrics(items) {
  let actualKg = 0;
  let volumetricKg = 0;
  let declaredUsd = 0;
  let totalUnits = 0;

  for (const item of items) {
    const qty = Math.max(1, Math.min(50, Number(item.qty) || 1));
    const unitKg = Number(item.weight_kg) || 2.8;
    const dims = String(item.dim_cm || "40x24x11").split("x").map((n) => Number(n) || 20);
    const volUnit = ((dims[0] || 40) * (dims[1] || 24) * (dims[2] || 11)) / 5000;
    actualKg += unitKg * qty;
    volumetricKg += volUnit * qty;
    declaredUsd += (Number(item.price_usd) || 0) * qty;
    totalUnits += qty;
  }

  // Add reinforced anti-static export double-box allowance (+0.6kg)
  const billedKg = Math.ceil(Math.max(actualKg, volumetricKg) * 2) / 2 + 0.5;
  return {
    totalUnits,
    actualKg: Number(actualKg.toFixed(2)),
    volumetricKg: Number(volumetricKg.toFixed(2)),
    chargeableKg: Number(billedKg.toFixed(2)),
    declaredUsd: Number(declaredUsd.toFixed(2))
  };
}

// Optional live carrier API hook (activates automatically if corporate credentials exist in Worker secrets)
async function tryLiveCarrierQuote(carrierKey, destination, metrics, env) {
  if (!env) return null;
  // Hook ready for Emirates Post EMX CalculatePriceRate API
  if (carrierKey === "emx" && env.EMX_API_KEY && env.EMX_ACCOUNT_NO) {
    try {
      const res = await fetch(env.EMX_RATE_URL || "https://api.emiratespost.ae/emx/v1/CalculatePriceRate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.EMX_API_KEY}`
        },
        body: JSON.stringify({
          AccountNumber: env.EMX_ACCOUNT_NO,
          OriginCountry: "AE",
          OriginCity: "Ajman",
          DestinationCountry: destination.country,
          DestinationCity: destination.city || "",
          WeightKg: metrics.chargeableKg,
          DeclaredValueUsd: metrics.declaredUsd
        })
      });
      if (res.ok) {
        const data = await res.json();
        const aed = Number(data?.TotalAmountAED || data?.rateAed || 0);
        if (aed > 0) return { live: true, freightUsd: Number((aed / 3.6725).toFixed(2)) };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function quoteAllCarriers(countryCode, city, items, env) {
  const cc = String(countryCode || "AE").toUpperCase();
  if (RESTRICTED_COUNTRIES.has(cc)) {
    return {
      restricted: true,
      error: "Export control restriction: High-performance NVIDIA GPU shipments cannot be dispatched to this jurisdiction under UAE and international export compliance regulations.",
      quotes: []
    };
  }

  const zone = getShippingZone(cc);
  const metrics = computePackageMetrics(items);
  // Mandatory high-value hardware transit insurance: 1.2% of declared value (min $15)
  const insuranceUsd = Number(Math.max(15, metrics.declaredUsd * 0.012).toFixed(2));
  const quotes = [];

  for (const [code, cfg] of Object.entries(RATE_TABLE)) {
    const z = cfg.zones[zone.code] || cfg.zones.ROW;
    const liveResult = await tryLiveCarrierQuote(code, { country: cc, city }, metrics, env);
    let freightUsd;
    let mode = "UAE Tariff Estimate";

    if (liveResult && liveResult.live) {
      freightUsd = liveResult.freightUsd;
      mode = "Live Carrier API";
    } else {
      // Base + extra weight beyond first 1 kg + 14% air fuel surcharge
      const extraKg = Math.max(0, metrics.chargeableKg - 1);
      const raw = (z.base + extraKg * z.perKg) * 1.14;
      freightUsd = Number(raw.toFixed(2));
    }

    quotes.push({
      code,
      name: cfg.name,
      badge: cfg.badge,
      incoterm: cc === "AE" ? "UAE Domestic Courier" : `${cfg.incoterm} (Buyer pays local import duties)`,
      eta: z.eta,
      zoneLabel: zone.label,
      mode,
      freightUsd,
      insuranceUsd,
      totalShippingUsd: Number((freightUsd + insuranceUsd).toFixed(2))
    });
  }

  return {
    restricted: false,
    country: cc,
    zone: zone.label,
    metrics,
    quotes
  };
}
