(() => {
  "use strict";

  const COUNTRIES = [
    ["AE", "United Arab Emirates"], ["US", "United States"], ["GB", "United Kingdom"],
    ["SA", "Saudi Arabia"], ["QA", "Qatar"], ["KW", "Kuwait"], ["BH", "Bahrain"],
    ["OM", "Oman"], ["DE", "Germany"], ["FR", "France"], ["NL", "Netherlands"],
    ["IT", "Italy"], ["ES", "Spain"], ["CH", "Switzerland"], ["SE", "Sweden"],
    ["IE", "Ireland"], ["PL", "Poland"], ["CA", "Canada"], ["AU", "Australia"],
    ["SG", "Singapore"], ["IN", "India"], ["JP", "Japan"], ["KR", "South Korea"],
    ["HK", "Hong Kong"], ["MY", "Malaysia"], ["ZA", "South Africa"], ["BR", "Brazil"],
    ["TR", "Turkey"], ["EG", "Egypt"], ["JO", "Jordan"], ["GE", "Georgia"], ["AZ", "Azerbaijan"]
  ];

  const CURRENCIES = ["AED", "USD", "EUR", "GBP", "SAR", "QAR", "KWD", "BHD", "OMR", "INR", "CAD", "AUD", "SGD"];

  const state = {
    products: [],
    banks: [],
    fx: { rates: { USD: 1, AED: 3.6725 }, source: "loading" },
    ziina: { configured: false, testMode: true, maxAed: 90000, maxUsdApprox: 24500, supportedCurrencies: ["AED", "USD"] },
    country: "AE",
    currency: "AED",
    category: "all",
    search: "",
    sort: "demand",
    cart: JSON.parse(localStorage.getItem("vcfzc_gpu_cart_v1") || "[]"),
    shippingQuotes: [],
    selectedCarrier: "dhl",
    paymentMethod: "ziina",
    selectedBank: "mashreq"
  };

  const $ = (id) => document.getElementById(id);

  function saveCart() {
    localStorage.setItem("vcfzc_gpu_cart_v1", JSON.stringify(state.cart));
    updateCartBadge();
  }

  function formatMoney(usdAmount, currency = state.currency) {
    const rate = (state.fx.rates && state.fx.rates[currency]) || 1;
    const val = Number(usdAmount || 0) * rate;
    const decimals = ["KWD", "BHD", "OMR"].includes(currency) ? 3 : 2;
    return `${currency} ${val.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  }

  function formatUsd(usdAmount) {
    return `USD $${Number(usdAmount || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function updateCartBadge() {
    const count = state.cart.reduce((acc, i) => acc + i.qty, 0);
    const el = $("cart-count");
    if (el) el.textContent = String(count);
  }

  function populateSelects() {
    const currSel = $("currency-select");
    const countrySel = $("country-select");
    const shipCountrySel = $("ship-country");

    if (currSel) {
      currSel.innerHTML = CURRENCIES.map((c) => `<option value="${c}">${c}</option>`).join("");
      currSel.value = state.currency;
    }
    const countryHtml = COUNTRIES.map(([code, name]) => `<option value="${code}">${name} (${code})</option>`).join("");
    if (countrySel) {
      countrySel.innerHTML = countryHtml;
      if ([...countrySel.options].some((o) => o.value === state.country)) countrySel.value = state.country;
    }
    if (shipCountrySel) {
      shipCountrySel.innerHTML = countryHtml;
      if ([...shipCountrySel.options].some((o) => o.value === state.country)) shipCountrySel.value = state.country;
    }

    const bankSel = $("swift-bank-select");
    if (bankSel && state.banks.length) {
      bankSel.innerHTML = state.banks.map((b) => `<option value="${b.id}">${b.label}</option>`).join("");
      bankSel.value = state.selectedBank;
      renderBankPreview();
    }
  }

  function renderBankPreview() {
    const box = $("swift-bank-preview");
    if (!box) return;
    const bank = state.banks.find((b) => b.id === state.selectedBank) || state.banks[0];
    if (!bank) return;
    box.innerHTML = `
      <div><span>Beneficiary Name</span><span>${bank.beneficiaryName}</span></div>
      <div><span>Bank &amp; Branch</span><span>${bank.branchAddress}</span></div>
      <div><span>IBAN / Account No.</span><span class="mono">${bank.iban}</span></div>
      <div><span>SWIFT / BIC Code</span><span class="mono">${bank.swift}</span></div>
      <div><span>Settlement Currency</span><span class="mono">USD (US Dollars Only)</span></div>
      <div><span>Registered Address</span><span>${bank.beneficiaryAddress}</span></div>
    `;
  }

  function renderProducts() {
    const grid = $("product-grid");
    if (!grid) return;

    let list = [...state.products];
    if (state.category !== "all") {
      list = list.filter((p) => p.category === state.category);
    }
    if (state.search.trim()) {
      const q = state.search.trim().toLowerCase();
      list = list.filter((p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.vram.toLowerCase().includes(q) ||
        p.architecture.toLowerCase().includes(q)
      );
    }
    if (state.sort === "price_asc") list.sort((a, b) => a.price_usd - b.price_usd);
    else if (state.sort === "price_desc") list.sort((a, b) => b.price_usd - a.price_usd);

    const countEl = $("catalog-count");
    if (countEl) countEl.textContent = `Showing ${list.length} of ${state.products.length} NVIDIA GPUs`;

    if (list.length === 0) {
      grid.innerHTML = `<div class="info-card" style="grid-column:1/-1;text-align:center;">No graphics cards match your filter.</div>`;
      return;
    }

    const vatNote = state.country === "AE" ? "+ 5% UAE VAT" : "0% Export VAT (DAP)";

    grid.innerHTML = list.map((p) => `
      <article class="product-card">
        <div class="product-media">
          <img src="${p.image_url}" alt="${p.name}" loading="lazy" width="800" height="520">
          <span class="demand-tag">${p.demand_badge}</span>
        </div>
        <div class="product-body">
          <span class="product-series">${p.series}</span>
          <h3 class="product-title">${p.name}</h3>
          <p class="product-summary">${p.summary}</p>
          <div class="spec-grid">
            <div><span>Memory</span><strong>${p.vram}</strong></div>
            <div><span>CUDA Cores</span><strong>${p.cuda_cores}</strong></div>
            <div><span>Bus / Bandwidth</span><strong>${p.memory_bus}</strong></div>
            <div><span>TDP / Interface</span><strong>${p.tdp_w}W &bull; ${p.pcie_gen.split(" ")[0]} ${p.pcie_gen.split(" ")[1] || ""}</strong></div>
          </div>
          <div class="price-block">
            <span class="price-main">${formatMoney(p.price_usd)}</span>
            <span class="price-usd-sub">${formatUsd(p.price_usd)}</span>
          </div>
          <div class="stock-line">
            <span>${p.stock_status} (${p.stock_qty} units)</span>
            <span style="color:var(--text-dim);">${vatNote}</span>
          </div>
          <div class="card-footer-actions">
            <button type="button" class="btn btn-brass btn-block add-to-cart" data-sku="${p.sku}">Add to Cart</button>
          </div>
        </div>
      </article>
    `).join("");

    grid.querySelectorAll(".add-to-cart").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sku = btn.getAttribute("data-sku");
        addToCart(sku);
        openCartDrawer();
      });
    });
  }

  function addToCart(sku) {
    const existing = state.cart.find((i) => i.sku === sku);
    if (existing) existing.qty = Math.min(50, existing.qty + 1);
    else state.cart.push({ sku, qty: 1 });
    saveCart();
  }

  function updateQty(sku, delta) {
    const idx = state.cart.findIndex((i) => i.sku === sku);
    if (idx === -1) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    saveCart();
    renderCartDrawer();
  }

  function getEnrichedCart() {
    const bySku = new Map(state.products.map((p) => [p.sku, p]));
    return state.cart
      .map((item) => {
        const p = bySku.get(item.sku);
        if (!p) return null;
        return { ...p, qty: item.qty, line_usd: p.price_usd * item.qty };
      })
      .filter(Boolean);
  }

  async function refreshShippingQuotes() {
    const items = getEnrichedCart();
    const listEl = $("carrier-list");
    if (!listEl) return;

    if (items.length === 0) {
      state.shippingQuotes = [];
      listEl.innerHTML = `<p style="color:var(--text-dim);font-size:0.82rem;margin:0;">Add a GPU to estimate live carrier rates from Ajman / Dubai, UAE.</p>`;
      renderSummary();
      return;
    }

    const shipCountry = ($("ship-country")?.value || state.country || "AE").toUpperCase();
    const shipCity = $("ship-city")?.value || "";
    listEl.innerHTML = `<p style="color:var(--text-muted);font-size:0.82rem;margin:0;">Calculating DHL, FedEx, Aramex &amp; Emirates Post rates...</p>`;

    try {
      const res = await fetch("/api/shipping/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          country: shipCountry,
          city: shipCity,
          items: items.map((i) => ({ sku: i.sku, qty: i.qty }))
        })
      });
      const data = await res.json();
      if (!res.ok || data.restricted) {
        state.shippingQuotes = [];
        listEl.innerHTML = `<div class="alert alert-err">${data.error || "Shipping unavailable to selected country."}</div>`;
        renderSummary();
        return;
      }

      state.shippingQuotes = data.quotes || [];
      if (!state.shippingQuotes.some((q) => q.code === state.selectedCarrier) && state.shippingQuotes.length) {
        state.selectedCarrier = state.shippingQuotes[0].code;
      }

      const m = data.metrics;
      listEl.innerHTML = `
        <div style="font-size:0.75rem;color:var(--text-dim);margin-bottom:0.45rem;">
          Origin: UAE Hub &rarr; ${data.zone} &bull; Chargeable Weight: <strong>${m.chargeableKg} kg</strong> (includes 1.2% insured hardware transit)
        </div>
        ${state.shippingQuotes.map((q) => `
          <label class="carrier-opt ${q.code === state.selectedCarrier ? "selected" : ""}">
            <div style="display:flex;align-items:center;gap:0.65rem;">
              <input type="radio" name="carrier" value="${q.code}" ${q.code === state.selectedCarrier ? "checked" : ""}>
              <div>
                <strong>${q.name}</strong>
                <small>${q.eta} &bull; ${q.incoterm}</small>
              </div>
            </div>
            <div class="carrier-price">
              <div>${formatMoney(q.totalShippingUsd)}</div>
              <small style="color:var(--text-dim);font-weight:500;">${formatUsd(q.totalShippingUsd)}</small>
            </div>
          </label>
        `).join("")}
      `;

      listEl.querySelectorAll('input[name="carrier"]').forEach((radio) => {
        radio.addEventListener("change", () => {
          state.selectedCarrier = radio.value;
          listEl.querySelectorAll(".carrier-opt").forEach((el) => el.classList.remove("selected"));
          radio.closest(".carrier-opt")?.classList.add("selected");
          renderSummary();
        });
      });
      renderSummary();
    } catch {
      listEl.innerHTML = `<div class="alert alert-err">Unable to reach shipping rate service.</div>`;
    }
  }

  function renderSummary() {
    const box = $("checkout-summary");
    const items = getEnrichedCart();
    if (!box) return;

    if (items.length === 0) {
      box.innerHTML = `<div class="summary-row"><span>Cart is empty</span><span>$0.00</span></div>`;
      return;
    }

    const shipCountry = ($("ship-country")?.value || state.country || "AE").toUpperCase();
    const subtotalUsd = items.reduce((s, i) => s + i.line_usd, 0);
    const carrier = state.shippingQuotes.find((q) => q.code === state.selectedCarrier) || state.shippingQuotes[0];
    const freightUsd = carrier ? carrier.freightUsd : 0;
    const insUsd = carrier ? carrier.insuranceUsd : 0;
    const vatRate = shipCountry === "AE" ? 0.05 : 0;
    const vatUsd = (subtotalUsd + freightUsd + insUsd) * vatRate;
    const totalUsd = subtotalUsd + freightUsd + insUsd + vatUsd;
    const totalAed = totalUsd * 3.6725;

    // Auto-switch to SWIFT if order exceeds Ziina AED 90,000 card cap
    const ziinaTab = $("tab-ziina");
    const ziinaCapNotice = $("ziina-cap-notice");
    if (totalAed > state.ziina.maxAed) {
      if (ziinaTab) ziinaTab.disabled = true;
      if (ziinaCapNotice) {
        ziinaCapNotice.classList.remove("hidden");
        ziinaCapNotice.textContent = `Order total (~AED ${Math.round(totalAed).toLocaleString()}) exceeds Ziina's AED 90,000 single-card cap. Corporate SWIFT / TT Wire Transfer (USD) has been selected automatically.`;
      }
      if (state.paymentMethod === "ziina") setPaymentMethod("swift");
    } else {
      if (ziinaTab) ziinaTab.disabled = false;
      if (ziinaCapNotice) ziinaCapNotice.classList.add("hidden");
    }

    const isSwift = state.paymentMethod === "swift";
    const ziinaChargeCurr = state.ziina.supportedCurrencies.includes(state.currency) ? state.currency : "USD";

    box.innerHTML = `
      <div class="summary-row"><span>Hardware Subtotal</span><span class="mono">${formatUsd(subtotalUsd)}</span></div>
      <div class="summary-row"><span>${carrier ? carrier.name : "Insured Air Freight"}</span><span class="mono">${formatUsd(freightUsd)}</span></div>
      <div class="summary-row"><span>Transit Hardware Insurance (1.2%)</span><span class="mono">${formatUsd(insUsd)}</span></div>
      <div class="summary-row"><span>${vatRate > 0 ? "UAE VAT (5%)" : "Export VAT (0% Zero-Rated)"}</span><span class="mono">${formatUsd(vatUsd)}</span></div>
      <div class="summary-row total">
        <span>${isSwift ? "Total Wire Settlement (USD)" : `Total Payable (${ziinaChargeCurr})`}</span>
        <span class="mono">${isSwift ? formatUsd(totalUsd) : formatMoney(totalUsd, ziinaChargeCurr)}</span>
      </div>
      ${!isSwift ? `<div style="font-size:0.75rem;color:var(--text-dim);margin-top:0.35rem;text-align:right;">USD Equivalent: ${formatUsd(totalUsd)} &bull; Ziina ${state.ziina.testMode ? "Sandbox Test Mode" : "Live Production"}</div>` : `<div style="font-size:0.75rem;color:var(--brass);margin-top:0.35rem;text-align:right;">Strictly USD settlement via selected UAE corporate bank</div>`}
    `;

    const submitBtn = $("checkout-submit-btn");
    if (submitBtn) {
      submitBtn.textContent = isSwift
        ? `Generate Official USD Proforma Invoice (${formatUsd(totalUsd)})`
        : `Pay ${formatMoney(totalUsd, ziinaChargeCurr)} via Ziina`;
    }
  }

  function setPaymentMethod(method) {
    state.paymentMethod = method;
    $("tab-ziina")?.classList.toggle("active", method === "ziina");
    $("tab-swift")?.classList.toggle("active", method === "swift");
    $("panel-ziina")?.classList.toggle("hidden", method !== "ziina");
    $("panel-swift")?.classList.toggle("hidden", method !== "swift");
    renderSummary();
  }

  function renderCartDrawer() {
    const items = getEnrichedCart();
    const listEl = $("cart-items-list");
    if (!listEl) return;

    if (items.length === 0) {
      listEl.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:1.25rem 0;">Your procurement cart is empty.</p>`;
    } else {
      listEl.innerHTML = items.map((i) => `
        <div class="cart-item">
          <div class="cart-item-info">
            <strong>${i.name}</strong>
            <small>${i.sku} &bull; ${formatMoney(i.price_usd)} each (${formatUsd(i.price_usd)})</small>
          </div>
          <div class="qty-box">
            <button type="button" class="qty-btn" data-sku="${i.sku}" data-d="-1">&minus;</button>
            <span class="mono" style="min-width:22px;text-align:center;">${i.qty}</span>
            <button type="button" class="qty-btn" data-sku="${i.sku}" data-d="1">+</button>
          </div>
        </div>
      `).join("");

      listEl.querySelectorAll(".qty-btn").forEach((b) => {
        b.addEventListener("click", () => updateQty(b.dataset.sku, Number(b.dataset.d)));
      });
    }
    refreshShippingQuotes();
  }

  function openCartDrawer() {
    $("cart-backdrop")?.classList.remove("hidden");
    renderCartDrawer();
  }

  function closeCartDrawer() {
    $("cart-backdrop")?.classList.add("hidden");
  }

  function showProformaModal(inv) {
    const area = $("proforma-print-area");
    if (!area) return;
    area.innerHTML = `
      <div class="inv-head">
        <div>
          <h2>PROFORMA INVOICE — SWIFT / TT WIRE (USD)</h2>
          <div style="font-size:0.8rem;color:#475569;margin-top:0.25rem;">
            <strong>${inv.entity.legalName}</strong><br>
            ${inv.entity.authority} &bull; Trade License #${inv.entity.tradeLicense}<br>
            ${inv.entity.address}<br>
            Email: ${inv.entity.email}
          </div>
        </div>
        <div style="text-align:right;font-size:0.82rem;">
          <div><strong>Invoice / Wire Ref:</strong> <span class="mono">${inv.orderId}</span></div>
          <div><strong>Date (UTC):</strong> ${inv.issuedAt.slice(0, 10)}</div>
          <div><strong>Settlement Currency:</strong> <span class="mono">USD</span></div>
          <div><strong>Incoterms:</strong> ${inv.carrier.incoterm}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:1rem;font-size:0.82rem;">
        <div>
          <strong>Bill / Ship To:</strong><br>
          ${inv.buyer.name}${inv.buyer.company ? `<br>${inv.buyer.company}` : ""}<br>
          ${inv.buyer.address}, ${inv.buyer.city} ${inv.buyer.postal || ""}<br>
          Country: ${inv.buyer.country}<br>
          ${inv.buyer.email} &bull; ${inv.buyer.phone}
        </div>
        <div>
          <strong>Carrier &amp; Compliance Record:</strong><br>
          Carrier: ${inv.carrier.name} (${inv.carrier.eta})<br>
          Origin: Ajman / Dubai, UAE<br>
          Export Control Declaration: Accepted (${inv.issuedAt})<br>
          Logged IP / Geo: <span class="mono">${inv.visitorIp} (${inv.visitorCountry})</span>
        </div>
      </div>

      <table class="inv-table">
        <thead>
          <tr><th>SKU</th><th>Description</th><th>Qty</th><th style="text-align:right;">Unit (USD)</th><th style="text-align:right;">Line Total (USD)</th></tr>
        </thead>
        <tbody>
          ${inv.items.map((i) => `
            <tr>
              <td class="mono">${i.sku}</td>
              <td>${i.name}</td>
              <td>${i.qty}</td>
              <td class="mono" style="text-align:right;">$${i.price_usd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
              <td class="mono" style="text-align:right;">$${i.line_usd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>

      <div style="max-width:340px;margin-left:auto;font-size:0.84rem;">
        <div style="display:flex;justify-content:space-between;padding:3px 0;"><span>Hardware Subtotal:</span><span class="mono">$${inv.subtotalUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;"><span>${inv.carrier.name}:</span><span class="mono">$${inv.shippingUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;"><span>Hardware Transit Insurance (1.2%):</span><span class="mono">$${inv.insuranceUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;"><span>${inv.vatRate > 0 ? "UAE VAT (5%):" : "UAE Export VAT (0%):"}</span><span class="mono">$${inv.vatUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span></div>
        <div style="display:flex;justify-content:space-between;padding:6px 0;margin-top:4px;border-top:2px solid #0b162c;font-weight:800;font-size:0.96rem;">
          <span>TOTAL DUE (USD):</span><span class="mono">USD $${inv.totalUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
        </div>
      </div>

      <div class="inv-bank">
        <h4>Selected UAE Corporate Bank Remittance Instructions (USD SWIFT / TT)</h4>
        <div><strong>Beneficiary Name:</strong> ${inv.bank.beneficiaryName}</div>
        <div><strong>Bank &amp; Branch:</strong> ${inv.bank.branchAddress}</div>
        <div><strong>IBAN / Account Number:</strong> <span class="mono">${inv.bank.iban}</span></div>
        <div><strong>SWIFT / BIC Code:</strong> <span class="mono">${inv.bank.swift}</span></div>
        <div><strong>Currency:</strong> <span class="mono">USD (United States Dollars)</span></div>
        <div><strong>Beneficiary Address:</strong> ${inv.bank.beneficiaryAddress}</div>
        <div style="margin-top:0.5rem;color:#334155;"><strong>Mandatory Wire Reference:</strong> Quote <span class="mono">${inv.paymentReference}</span> in the SWIFT remittance field and email your MT103 / transfer slip to <strong>${inv.entity.email}</strong> for immediate dispatch allocation.</div>
      </div>
    `;
    $("proforma-modal")?.classList.remove("hidden");
  }

  async function handleCheckoutSubmit(e) {
    e.preventDefault();
    const statusEl = $("checkout-status");
    const submitBtn = $("checkout-submit-btn");
    const setAlert = (msg, kind) => {
      statusEl.className = `alert alert-${kind}`;
      statusEl.textContent = msg;
      statusEl.classList.remove("hidden");
    };

    const items = getEnrichedCart();
    if (items.length === 0) return setAlert("Your cart is empty.", "err");

    if (!$("export-decl")?.checked) {
      return setAlert("Please accept the Export Control & End-Use Declaration before proceeding.", "err");
    }

    const buyer = {
      name: $("buyer-name")?.value.trim(),
      company: $("buyer-company")?.value.trim(),
      email: $("buyer-email")?.value.trim(),
      phone: $("buyer-phone")?.value.trim(),
      address: $("ship-address")?.value.trim(),
      city: $("ship-city")?.value.trim(),
      postal: $("ship-postal")?.value.trim(),
      country: $("ship-country")?.value
    };

    const payload = {
      buyer,
      items: items.map((i) => ({ sku: i.sku, qty: i.qty })),
      carrierCode: state.selectedCarrier,
      currency: state.currency,
      bankId: state.selectedBank,
      exportDeclarationAccepted: true
    };

    submitBtn.disabled = true;
    statusEl.classList.add("hidden");

    try {
      const endpoint = state.paymentMethod === "ziina" ? "/api/checkout/ziina" : "/api/checkout/swift";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.requireSwift) setPaymentMethod("swift");
        setAlert(data.error || "Checkout request could not be completed.", "err");
        submitBtn.disabled = false;
        return;
      }

      if (state.paymentMethod === "ziina" && data.redirectUrl) {
        setAlert("Redirecting to Ziina secure hosted payment page...", "ok");
        window.location.href = data.redirectUrl;
      } else if (state.paymentMethod === "swift" && data.orderId) {
        state.cart = [];
        saveCart();
        closeCartDrawer();
        showProformaModal(data);
      }
    } catch {
      setAlert("Network error communicating with checkout server.", "err");
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function init() {
    updateCartBadge();
    try {
      const res = await fetch("/api/bootstrap");
      const data = await res.json();
      state.products = data.products || [];
      state.banks = data.banks || [];
      state.fx = data.fx || state.fx;
      state.ziina = data.ziina || state.ziina;
      state.country = data.geo?.country || "AE";
      state.currency = data.geo?.detectedCurrency || "AED";

      const geoEl = $("geo-status");
      if (geoEl) {
        geoEl.textContent = `Edge GeoIP: ${state.country} • Pricing in ${state.currency} (${state.fx.source === "live" ? "Live FX" : "Ref FX"})`;
      }
      const modeEl = $("ziina-mode-pill");
      if (modeEl) {
        modeEl.textContent = state.ziina.configured
          ? (state.ziina.testMode ? "Ziina API v2: Sandbox Test Mode" : "Ziina API v2: Live Production")
          : "Ziina API Key Pending in Cloudflare Secrets";
      }
    } catch {
      const geoEl = $("geo-status");
      if (geoEl) geoEl.textContent = "Store API unreachable — deploy via Cloudflare Workers";
    }

    populateSelects();
    renderProducts();

    // Event bindings
    $("currency-select")?.addEventListener("change", (e) => {
      state.currency = e.target.value;
      renderProducts();
      renderSummary();
    });
    $("country-select")?.addEventListener("change", (e) => {
      state.country = e.target.value;
      if ($("ship-country")) $("ship-country").value = state.country;
      renderProducts();
      refreshShippingQuotes();
    });
    $("ship-country")?.addEventListener("change", () => refreshShippingQuotes());
    $("ship-city")?.addEventListener("change", () => refreshShippingQuotes());

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.category = btn.dataset.cat;
        renderProducts();
      });
    });

    $("search-input")?.addEventListener("input", (e) => { state.search = e.target.value; renderProducts(); });
    $("sort-select")?.addEventListener("change", (e) => { state.sort = e.target.value; renderProducts(); });

    $("open-cart-btn")?.addEventListener("click", openCartDrawer);
    $("close-cart-btn")?.addEventListener("click", closeCartDrawer);
    $("cart-backdrop")?.addEventListener("click", (e) => { if (e.target.id === "cart-backdrop") closeCartDrawer(); });

    $("tab-ziina")?.addEventListener("click", () => setPaymentMethod("ziina"));
    $("tab-swift")?.addEventListener("click", () => setPaymentMethod("swift"));
    $("swift-bank-select")?.addEventListener("change", (e) => {
      state.selectedBank = e.target.value;
      renderBankPreview();
    });

    $("checkout-form")?.addEventListener("submit", handleCheckoutSubmit);

    // Proforma modal controls
    $("close-proforma-btn")?.addEventListener("click", () => $("proforma-modal")?.classList.add("hidden"));
    $("print-proforma-btn")?.addEventListener("click", () => window.print());

    // Admin CSV Sync Modal
    $("open-admin-btn")?.addEventListener("click", (e) => { e.preventDefault(); $("admin-modal")?.classList.remove("hidden"); });
    $("close-admin-btn")?.addEventListener("click", () => $("admin-modal")?.classList.add("hidden"));
    $("admin-csv-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = $("admin-status");
      const token = $("admin-token-input")?.value.trim();
      const csv = $("admin-csv-text")?.value.trim();
      if (!token || !csv) {
        status.className = "alert alert-err"; status.textContent = "Enter both Admin Token and CSV content."; status.classList.remove("hidden"); return;
      }
      try {
        const res = await fetch("/api/admin/sync-csv", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Admin-Token": token },
          body: JSON.stringify({ csv })
        });
        const data = await res.json();
        if (!res.ok) {
          status.className = "alert alert-err"; status.textContent = data.error || "Sync failed."; status.classList.remove("hidden");
        } else {
          status.className = "alert alert-ok"; status.textContent = `Synced ${data.updatedSkus} of ${data.parsedRows} SKUs into Cloudflare D1. Reloading catalog...`; status.classList.remove("hidden");
          setTimeout(() => location.reload(), 1200);
        }
      } catch {
        status.className = "alert alert-err"; status.textContent = "Network error during sync."; status.classList.remove("hidden");
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
