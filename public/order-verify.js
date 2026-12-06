(() => {
  "use strict";
  document.addEventListener("DOMContentLoaded", async () => {
    const box = document.getElementById("verify-box");
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get("order_id") || "";
    const intentId = params.get("payment_intent_id") || "";

    if (!orderId && !intentId) {
      box.innerHTML = `<div class="alert alert-warn">No order reference found in the URL. Contact info@vcfzc.com if you completed a payment.</div>`;
      return;
    }

    try {
      const res = await fetch(`/api/orders/verify?order_id=${encodeURIComponent(orderId)}&payment_intent_id=${encodeURIComponent(intentId)}`);
      const data = await res.json();
      const paid = data.gatewayStatus === "completed" || data.order?.payment_status === "PAID";

      if (paid) {
        localStorage.removeItem("vcfzc_gpu_cart_v1");
        box.innerHTML = `
          <div class="alert alert-ok" style="margin-top:0;">
            <strong>Payment Confirmed!</strong> Your order <span class="mono">${data.orderId}</span> has been verified via Ziina.
          </div>
          <p style="margin-top:1rem;">Our Ajman / Dubai dispatch desk will issue your commercial invoice, serial number verification, and courier AWB tracking number via email shortly.</p>
          <div class="trust-row"><span>Order Reference</span><span class="mono">${data.orderId}</span></div>
          <div class="trust-row"><span>Ziina Intent ID</span><span class="mono">${data.paymentIntentId || "—"}</span></div>
          <div class="trust-row"><span>Gateway Status</span><span class="mono">${String(data.gatewayStatus).toUpperCase()}</span></div>
          <div class="trust-row"><span>Support Email</span><span>info@vcfzc.com</span></div>
        `;
      } else {
        box.innerHTML = `
          <div class="alert alert-warn" style="margin-top:0;">
            <strong>Payment Status: ${String(data.gatewayStatus || "PENDING").toUpperCase()}</strong> for order <span class="mono">${data.orderId}</span>.
          </div>
          <p style="margin-top:1rem;">If your card authorization is still processing, refresh this page in a few moments or contact <a href="mailto:info@vcfzc.com">info@vcfzc.com</a> with reference <span class="mono">${data.orderId}</span>.</p>
        `;
      }
    } catch {
      box.innerHTML = `<div class="alert alert-err">Unable to verify order status right now. Please contact info@vcfzc.com with reference ${orderId}.</div>`;
    }
  });
})();
