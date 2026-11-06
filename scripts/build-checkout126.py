from pathlib import Path
import re
root=Path('epikblox-blank/public/new')
bobux=root/'bobux/index.html'
html=bobux.read_text()
packages=['80','400','800','1000','2000','5000']
old='<button type="button" disabled>Unavailable</button>'
assert html.count(old) in (0,6)
for amount in packages:
 html=html.replace(old,f'<a class="bobux-purchase126" href="/new/checkout/?package={amount}" aria-label="Purchase {int(amount):,} Bobux — view unavailable checkout">Purchase</a>',1)
if 'href="/new/checkout126.css"' not in html:
 html=html.replace('</head>','<link rel="stylesheet" href="/new/checkout126.css"></head>')
html=html.replace('Choose your Bobux package.','Choose your Bobux package and preview checkout.')
html=html.replace('Purchases are currently unavailable. All prices are in USD.','All purchases are not available and will not reward Bobux at the time. All prices are in USD.')
bobux.write_text(html)
lock='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>'
card='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/></svg>'
info='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></svg>'
main='''<main id="CheckoutContainer126" aria-labelledby="checkout-title126">
  <div class="checkout-heading126"><div class="checkout-title-group127"><span class="checkout-lock126">LOCK</span><div><h1 id="checkout-title126">Secure EpikBlox Checkout</h1></div></div><a class="checkout-back126" href="/new/bobux/"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6-6 6 6 6M4 12h16"/></svg><span>Back to Bobux</span></a></div>
  <aside class="checkout-notice126" aria-label="Purchases unavailable">INFO<p id="checkout-unavailable126">All purchases are not available and will not reward Bobux at the time.</p></aside>
  <div data-checkout-order hidden>
    <div class="checkout-grid126">
      <section class="checkout-panel126 checkout-payment126" aria-labelledby="payment-title126">
        <div class="checkout-panel-head126"><h2 id="payment-title126">Payment details</h2><span class="checkout-chip126">CARD Credit card</span></div>
        <fieldset disabled aria-label="Card details — entry unavailable" aria-describedby="checkout-card-note126">
          <div class="checkout-field126"><label for="preview-name126">Cardholder name</label><input id="preview-name126" type="text" placeholder="Name on card" autocomplete="off" disabled></div>
          <div class="checkout-field126"><label for="preview-number126">Card number</label><input id="preview-number126" type="text" placeholder="0000 0000 0000 0000" autocomplete="off" disabled></div>
          <div class="checkout-field-row126">
            <div class="checkout-field126"><label for="preview-expiry126">Expiration date</label><input id="preview-expiry126" type="text" placeholder="MM / YY" autocomplete="off" disabled></div>
            <div class="checkout-field126"><label for="preview-code126">Security code</label><input id="preview-code126" type="text" placeholder="CVC" autocomplete="off" disabled></div>
          </div>
        </fieldset>
        <p class="checkout-disabled-note126" id="checkout-card-note126">LOCK<span>Card entry is disabled. No payment information is collected.</span></p>
      </section>
      <aside class="checkout-panel126 checkout-order126" aria-labelledby="order-title126">
        <div class="checkout-order-title126"><h2 id="order-title126">Order summary</h2><span class="checkout-ribbon126" data-order-ribbon hidden></span></div>
        <div class="checkout-product126"><img src="/assets/bobux/bobux-stack121.png" width="96" height="96" alt="Gold Bobux coins and green banknotes"><div><h3 data-order-bobux></h3><p>EpikBlox currency</p></div></div>
        <dl class="checkout-prices126">
          <div><dt>Quantity</dt><dd>1 package</dd></div>
          <div><dt>Package price</dt><dd><span data-order-price></span> USD</dd></div>
          <div class="checkout-total126"><dt>Total</dt><dd><small>USD</small><span data-order-price></span></dd></div>
        </dl>
        <p class="checkout-currency126">Prices are shown in US dollars. Local-currency totals may vary with exchange rates, taxes, and payment-provider fees when purchases become available.</p>
        <a class="checkout-change126" href="/new/bobux/">Choose a different package</a>
      </aside>
    </div>
    <div class="checkout-bottom126"><p><strong>Purchases are currently unavailable</strong>No money will be charged and no Bobux will be added.</p><button class="checkout-purchase126" type="button" disabled aria-describedby="checkout-unavailable126">Purchase</button></div>
    <p class="checkout-terms126"><a href="/new/terms/#purchases-and-chargebacks">Purchase and chargeback terms</a></p>
  </div>
  <section class="checkout-empty126" data-checkout-empty hidden><h2>Choose a Bobux package</h2><p>Select a package to preview its checkout details.</p><a class="checkout-change126" href="/new/bobux/">View Bobux packages</a></section>
  <noscript><p>Enable JavaScript to view your selected package. Purchases are unavailable.</p><a href="/new/bobux/">Return to Bobux packages</a></noscript>
</main>
'''.replace('LOCK',lock).replace('CARD',card).replace('INFO',info)
start=html.index('<div id="RobuxContainer"')
end=html.index('</div></div><footer',start)
checkout=html[:start]+main+html[end:]
checkout=checkout.replace('<title>Bobux - EpikBlox</title>','<title>Secure EpikBlox Checkout</title>')
checkout=checkout.replace('epik-new-home new-bonus-page','epik-new-home new-checkout-page').replace('data-epik-original-page="bonus"','data-epik-original-page="checkout"')
for href in ['/new/bobux-page-original.css','/new/bobux-theme.css','/new/bobux-packages123.css']:
 checkout=checkout.replace(f'<link rel="stylesheet" href="{href}">','')
checkout=checkout.replace('</head>','<script type="module" src="/new/checkout126.js"></script></head>')
(root/'checkout').mkdir(exist_ok=True)
(root/'checkout/index.html').write_text(checkout)
print('Created checkout preview and six package links')
