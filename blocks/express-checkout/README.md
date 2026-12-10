# Stripe Express Checkout EDS block

This EDS integration renders Stripe's Express Checkout Element for the
Adobe Commerce `oope_stripe` payment method. It collects wallet details with a
Confirmation Token, creates a PaymentIntent through the existing App Builder
action, confirms the PaymentIntent in Stripe.js, and places the Adobe Commerce
order only after payment confirmation succeeds.

## Payment lifecycle

1. Read trusted App Builder action URLs from
   `oope_payment_method_config.backend_integration_url`.
2. Fetch the publishable key and deferred-Elements options from `init-params`.
3. Initialize Elements with the authoritative EDS cart amount and currency,
   then mount `expressCheckout`.
4. Process wallet shipping events through the Adobe Checkout Drop-in APIs.
5. On wallet confirmation, call `elements.submit()` and
   `stripe.createConfirmationToken()`.
6. Send the cart ID and Confirmation Token ID to the existing `payment-intent`
   action. The action remains responsible for choosing the authoritative amount,
   currency, customer, capture mode, and idempotency key.
7. Persist the returned PaymentIntent client secret on the Commerce cart.
8. Confirm with `stripe.confirmPayment()` using `confirmation_token`.
9. Call the Order Drop-in `placeOrder()` function only after confirmation.

No raw card or wallet credentials pass through this block or Adobe Commerce.
Stripe.js is loaded directly from Stripe. On a checkout with the `stripe-payment-ewcs` block, the block runs on the
`dahlia` release that block loads. `dahlia` uses the API version of its release and does not accept the `apiVersion`
option that `init-params` returns, so the block creates its Stripe instance without it. Used without
`stripe-payment-ewcs`, the block loads `https://js.stripe.com/v3/`.

Wallet shipping and billing inputs explicitly set `saveInAddressBook: false`
(`save_in_address_book: false` in GraphQL) before order placement. Commerce
defaults an omitted flag to `true`, which can create duplicate customer
addresses when the order is submitted. Existing checkout addresses are retained;
the regular checkout form still controls the shopper's choice to save a new address.

Express Checkout calls `checkout-addresses.js` (in this folder) before payment
submission to compare unlinked cart addresses with the authenticated customer's
saved addresses. A full match reuses `customer_address_id`; unmatched addresses
keep their existing save choice. If verification fails, checkout reports the
error before charging the customer.

## Module structure

The public entry point remains `stripe-express-checkout.js`. Checkout imports and
the exported `decorate`, `renderStripePaymentMethod`, `handleStripePayment`, and
`validateStripePayment` contracts are unchanged.

Express Checkout can run on more than one surface of a page, such as the checkout
page, the cart page and the mini-cart. Each surface has a context
(`createExpressCheckoutContext` in `context.js`) that holds its own state, its own
wallet descriptors and its location settings. Modules that read state are
factories (`createAddresses`, `createShipping`, `createOrderSummary`,
`createStripeApi`, `createCheckoutView`); `useModule(ctx, factory)` creates each one
once per surface. Functions that read no state are plain exports.

- `stripe-express-checkout.js` creates the checkout-page surface and keeps the
  checkout exports.
- `core.js` (`createExpressCheckout`) coordinates one surface: configuration, wallet
  events, confirmation, order placement, the host slot, and the Drop-in event
  subscriptions, which start when the surface is created.
- `context.js` creates a surface context and its module instances, and documents
  the location settings a surface supplies.
- `checkout-location.js` holds the checkout-page settings (`CHECKOUT_LOCATION`):
  checkout form validation, the gate that keeps wallets shut until the checkout
  forms are valid, and the fields the wallet sheet requests. It also creates the
  checkout-page context with the exported checkout state.
- `amazon-pay.js` owns Amazon eligibility, payment-method configuration, and
  compatibility with Amazon address fields and street-line fallbacks.
- `cart-block.js` (`createCartSurfaceBlock`) creates a cart surface (cart page or
  mini-cart) and renders it through a host callback. It renders nothing on a page
  with a `.commerce-checkout` block.
- `cart-location.js` holds the cart-surface settings (`createCartLocation`): every
  wallet collects the addresses, email and phone, no checkout form gates the wallets,
  and a missing phone or billing address is asked for under the wallets.
- `confirmation-lock.js` is the page-wide lock that lets one cart surface confirm a
  payment at a time, because the cart page and the mini-cart share one cart.
- `wallet-shipping.js` (`createWalletShipping`) handles the wallet sheet's shipping
  events on the cart surfaces: it estimates rates and totals for the wallet address
  without writing to the cart.
- `phone-field.js` (`createPhoneField`) shows the phone field when the wallet gives
  no phone and the store requires one.
- `billing-form.js` (`createBillingForm`) shows the account drop-in's billing address
  form when neither the wallet nor the cart has a complete billing address.
- `show-placed-order.js` (`showExpressCheckoutOrder`) shows an order placed from a
  cart surface: it closes the mini-cart and renders the order confirmation.
- `wallets.js` defines individual payment-only wallets, and `createCheckoutWallets`
  creates the checkout page's ordered wallet descriptors (`createCartWallets` those
  of a cart surface). Each descriptor owns its
  container, Elements instance, mounted element, and availability. Shared lifecycle
  code consumes these descriptors.
- `addresses.js` reads Commerce addresses and converts wallet, Commerce, and
  Confirmation Token address shapes. Its wallet conversion delegates to the
  Amazon compatibility normalizer so field precedence stays consistent.
- `shipping.js` owns shipping rates, amount calculations,
  and synchronization through the Cart and Checkout Drop-ins.
- Stripe minor-unit currency conversion comes from `../stripe-shared/stripe-helpers.js`,
  the same rules the `stripe-payment` blocks and the App Builder actions use.
- `order-summary.js` maps Commerce totals and tax-display settings to ECE
  `lineItems`, with a nonnegative Grand Total fallback.
- `stripe-api.js` calls the existing App Builder actions (`init-params`,
  `payment-intent`) and the Commerce payment APIs. Stripe.js is loaded by
  `loadStripeJs` from `../stripe-shared/stripe-helpers.js`.
- `checkout-addresses.js` matches cart addresses against the customer's saved
  addresses so order placement reuses them instead of creating duplicates.
- `checkout-view.js` controls inline alerts, wallet visibility, the progress overlay
  of every surface, the checkout's `aria-busy` state and the mini-cart lock.
- `checkout-state.js` creates the runtime state of a surface (`createCheckoutState`)
  and exports the checkout-page surface's state as `state`, with the same page
  lifetime as before.
- `constants.js` groups protocol values, event names, DOM hooks, storage keys,
  customer messages, and diagnostics. Amazon-specific values stay in its adapter.

Modules use native ES imports with no additional runtime dependencies or build
step. Keep shipping ownership and the confirmation sequence shared when adding
wallet policies. A wallet click must resolve before asynchronous Commerce work;
changing that ordering can prevent the payment sheet from opening.

## Requirements

The blocks are written for Adobe Commerce storefronts built from Adobe's EDS
boilerplate (`hlxsites/aem-boilerplate-commerce`). They use the storefront's
drop-ins and a few of its own files, and load nothing of their own beyond Stripe.js.

Drop-ins, resolved through the import map in the storefront's `head.html`:

| Drop-in | Used for | Tested version |
| --- | --- | --- |
| `@dropins/tools` | event bus, UI components, Preact | 2.0.0 |
| `@dropins/storefront-cart` | cart data and estimated totals | 3.3.1 |
| `@dropins/storefront-checkout` | cart email, addresses and shipping methods; `initializeCheckout` for a mini-cart loaded after the first add-to-cart; `lib/utils.js` (`setAddressOnCart`) for the billing form | 3.3.1 |
| `@dropins/storefront-order` | `placeOrder` | 4.0.1 |
| `@dropins/storefront-account` | billing address form (`AddressForm`) and the store's telephone setting; cart page and mini-cart only | 4.1.0 |

The blocks import these drop-ins by name and run against the versions the
storefront has installed. Other major versions are not tested.

Storefront files from the boilerplate:

- `scripts/aem.js`: `loadCSS`.
- `blocks/commerce-checkout/utils.js`: `buildOrderDetailsUrl`, used to show an
  order placed from the cart page or the mini-cart.
- `blocks/commerce-checkout-success/commerce-checkout-success.js`:
  `renderCheckoutSuccess` and `preloadCheckoutSuccess`, for the same order display.
  Without them the payment still completes, and the block shows the order number.

The cart page and the mini-cart also need code in the storefront's own
`commerce-cart.js` and `commerce-mini-cart.js`, which the boilerplate does not
include. See the [cart-page](../express-checkout-cart/README.md#installation) and
[mini-cart](../express-checkout-mini-cart/README.md#installation) READMEs.

## Folder installation

Copy this directory to the EDS storefront as:

```text
blocks/express-checkout/
  README.md
  addresses.js
  amazon-pay.js
  billing-form.js
  cart-block.js
  cart-location.js
  checkout-addresses.js
  checkout-location.js
  checkout-state.js
  checkout-view.js
  confirmation-lock.js
  constants.js
  context.js
  core.js
  order-summary.js
  phone-field.js
  shipping.js
  show-placed-order.js
  stripe-api.js
  stripe-express-checkout.css
  stripe-express-checkout.js
  wallet-shipping.js
  wallets.js
```

Also copy the `blocks/stripe-shared/` folder into `blocks/stripe-shared/`. `shipping.js` and `order-summary.js`
import the Stripe amount conversion from `../stripe-shared/stripe-helpers.js`, and the `stripe-payment` and
`stripe-payment-ewcs` blocks use the same folder. Copying only `blocks/express-checkout/` leaves that import
unresolved at runtime.

The storefront must already provide the drop-ins listed under [Requirements](#requirements).

## Checkout integration

Import the block in the checkout integration layer:

```js
import renderExpressCheckout from '../express-checkout/stripe-express-checkout.js';
```

Append Express Checkout through the Payment Methods title slot. This keeps the
localized Payment heading first and the regular methods immediately after the
Express divider:

```js
CheckoutProvider.render(PaymentMethods, {
  slots: {
    Title: (ctx) => {
      const expressCheckout = document.createElement('div');
      ctx.appendChild(expressCheckout);
      renderExpressCheckout(expressCheckout, {
        handleValidation,
        handleShippingValidation,
        handleReadiness,
      });
    },
    Methods: paymentMethodHandlers,
  },
})(container);
```

The second argument is optional. These hooks let the block use the checkout's own
forms; when one is omitted, that check is skipped:

- `handleValidation(): Promise<boolean>` validates the terms and conditions form.
- `handleShippingValidation(): Promise<boolean>` validates the shipping and
  billing forms and shows their field errors.
- `handleReadiness(): boolean` reports whether the checkout forms are valid. The
  wallets stay covered until it returns `true`. It runs on every cart and
  checkout update, so it must only read state: no field errors, no scrolling.

`handleValidation` and `handleShippingValidation` run when a wallet is clicked
and again when payment is confirmed. A hook returning `false` stops the wallet
from opening.

The block renders **Express checkout**, the wallet buttons, and an **Or pay
another way** divider before the regular method selector and Payment Element.

Each wallet is a separate grid item under `.stripe-express-checkout-wallets`.
The DOM sequence and class-based CSS `order` are Link, Amazon Pay, Apple Pay,
Google Pay, PayPal, and Klarna. Unavailable wallets are hidden; the remaining
wallets retain their relative order. Separate Elements let the CSS grid place
Amazon between Link and the other wallets while preserving its shipping policy.

Do not replace the `oope_stripe` payment-method slot. That slot continues to
render the regular Stripe Payment Element and use the normal Place Order button.
The Express Checkout `confirm` event owns only the wallet attempt and calls the
Order Drop-in after that payment succeeds. Its progress overlay prevents the
normal Place Order button from being used during the wallet attempt.

Before order placement, the block updates the Checkout Drop-in's selected
payment value, persists `oope_stripe` on the Commerce cart, and verifies the
mutation response. It repeats that verification after Stripe confirmation so a
regular fallback method cannot overwrite the Express order's payment method.

The existing OOPE GraphQL schema and checkout transformer must expose
`availablePaymentMethods` and
`oope_payment_method_config.backend_integration_url`, as described by the
original Stripe EDS block.

## Existing action contract

The block expects `backend_integration_url` to contain:

```json
{
  "getInitParamsUrl": "https://runtime.example/init-params",
  "createPaymentIntentUrl": "https://runtime.example/payment-intent"
}
```

`init-params` returns:

```json
{
  "publishableKey": "pk_...",
  "options": {},
  "appInfo": {},
  "elementsOptions": {
    "captureMethod": "automatic",
    "paymentMethodOptions": {
      "us_bank_account": {
        "verification_method": "instant",
        "setup_future_usage": "off_session"
      }
    }
  },
  "expressCheckout": {
    "locations": ["checkout", "cart", "mini-cart"]
  }
}
```

`expressCheckout.locations` lists the surfaces where the merchant shows Express
Checkout: the app's "Express Checkout locations" setting, all three by default.
A surface whose name (`EXPRESS_CHECKOUT_SURFACE` in `constants.js`) is not in the
list stays hidden and does nothing more after this response. A response without
`expressCheckout`, from an App Builder version before that setting, shows every
surface.

`captureMethod` is `"manual"` when the merchant selects authorize-only capture.
The block passes it as the top-level `captureMethod` of `stripe.elements()`;
Stripe.js rejects confirmation when it differs from the PaymentIntent's
`capture_method`. Do not nest `capture_method` inside `paymentMethodOptions`.
Per-method `setup_future_usage` is omitted when saved payment methods are
disabled. These options, including US bank-account verification, must match
the PaymentIntent created by the backend.

The `payment-intent` request adds `confirmationTokenId` and
`expressCheckoutSurface` while retaining the existing cart context:

```json
{
  "cartId": "masked-cart-id",
  "cartFullName": "Ada Lovelace",
  "confirmationTokenId": "ctoken_...",
  "storeCode": "default",
  "expressCheckoutSurface": "checkout"
}
```

The action treats a request with `confirmationTokenId` as an Express Checkout
request and applies the Express Checkout saving rules to its PaymentIntent. The
Confirmation Token itself is confirmed in Stripe.js.

`expressCheckoutSurface` names the surface that sent the request: `checkout`,
`cart` or `mini-cart` (`EXPRESS_CHECKOUT_SURFACE` in `constants.js`, set by each
surface's location). The action saves it in the PaymentIntent metadata as
`express_checkout_surface`, so the Stripe Dashboard shows where a payment was
made. The action ignores any other value, and the field on a request without
`confirmationTokenId`.

PaymentIntent requests from authenticated storefronts forward the
`auth_dropin_user_token` cookie as a Bearer token. They also forward the active
`store-view` in the `Store` header.

## Shipping behavior

This section describes the checkout page. On the cart page and in the mini-cart every
wallet collects the shipping address for a physical cart; see the
[mini-cart README](../express-checkout-mini-cart/README.md#behaviour).

- Link, Apple Pay, Google Pay, PayPal, and Klarna each mount in their own
  Express Checkout Element with `shippingAddressRequired: false`. Each enables
  only its own payment method. Those wallets show email/phone/payment only.
- Amazon Pay mounts in a second Element with `shippingAddressRequired: true`.
  Amazon's JS-only `onInitCheckout` is PayAndShip and fails with
  `No address present in onInit callback` if shipping is off. Stripe does not
  allow changing `shippingAddressRequired` on click.
- Amazon Pay still shows Amazon's own address book. That cannot be seeded with
  the Magento form address. Magento is not overwritten when it already has a
  complete address.
- Virtual carts do not collect shipping.
- Magento rates are passed as the wallet's default `shippingRates` and are
  included in the Elements amount. Wallets that pre-authorize on open (Klarna,
  PayPal) need that amount before the sheet starts. The selected Magento
  shipping option is used, not the first available rate. When Magento's cart
  total still has a cheaper default rate, that included amount is replaced with
  the selected option and the selected method is persisted before Link
  authorizes.
- Amazon Pay `click` resolves immediately with `shippingRates` so it stays
  within Stripe's one-second Amazon callback requirement. Link and the other
  Magento-owned wallets also resolve the click immediately; Magento shipping
  persist runs after the sheet is already opening.
- Confirm requires a complete Magento shipping address and selected method.
  If those are missing, the attempt fails and asks the shopper to finish
  shipping on the checkout page.
- Every wallet, Amazon Pay included, validates the Magento shipping and billing
  forms and the terms checkbox on click and confirm (when the checkout hooks
  below are provided). A missing required phone number rejects the wallet
  click, keeps Magento's field error visible, and shows a clear Express Checkout
  message instead of a generic payment failure.
- Link confirm does not collect shipping in the wallet. The Magento shipping
  address is attached to `createConfirmationToken()`, and a complete Magento
  shipping address also satisfies billing when Commerce is using
  bill-to-shipping. Amount mismatches are reported as a generic payment
  failure, not as an invalid shipping address.
- A complete `shippingaddresschange` address is persisted only when Magento
  does not already have a complete shipping address.
- When Magento already has a complete shipping address, the wallet's
  `shippingaddresschange` never calls `estimateShippingMethods()`. That
  API emits `shipping/estimate`, which makes Order Summary request
  `estimateTotals` with the wallet address. The wallet instead uses Magento's
  `availableShippingMethods`, falling back to its selected method when the list
  is empty or missing. If neither exists, the shipping change is rejected.
  Opening and dismissing the sheet preserves checkout-owned shipping and taxes.
- Browsers can redact `shippingaddresschange` addresses. A redacted address is
  used only with `estimateShippingMethods()` and is never persisted as if it
  were complete. Estimation only runs when Magento has no complete shipping
  address yet.
- Wallet payloads are normalized before persist. Amazon Pay may flatten fields,
  use Amazon address keys, or put the street in `line2` with an empty `line1`.
  Incomplete Amazon billing falls back to shipping (`sameAsShipping`) rather
  than failing confirm. If `confirm` is still short, the Confirmation Token
  address is used after `elements.submit()`.
- `shippingratechange` persists a method only when the wallet just wrote the
  Magento address. If Magento already had a complete address and method, the
  wallet rate stays on the sheet without changing Magento's grand total.
- After shipping changes, `refreshCart()` supplies the authoritative amount.
  If the amount changes only after wallet authorization, the current attempt is
  failed and Elements is updated so the shopper can authorize the corrected
  total on the next attempt.
- A failure is reported to the wallet with `paymentFailed()` only before the
  ConfirmationToken is created, and at most once per `confirm` event. Stripe
  accepts either a submitted payment or one `paymentFailed()` call per event and
  throws an `IntegrationError` otherwise. After the token, which the cart
  surfaces create before their cart writes, the block's status message is the
  only report.
- Cart totals and shipping rates are converted using Stripe's zero-, two-, or
  three-decimal currency rules before they are passed to Elements.

## Wallet order details

ECE receives `lineItems` on creation, on every wallet click, and in shipping-change
responses. Click builds these rows synchronously from the latest cart state; it
does not fetch configuration or wait for a Commerce mutation. Line items are
updated through event resolution, not through unsupported Element update options.

The normal breakdown is Subtotal, Shipping & Handling (including the selected
method name), and Tax. The subtotal and shipping follow Commerce's tax-display
settings. For a setting that displays both prices, the summary uses the inclusive
amount because each ECE row has only one amount. Tax already included in either
row is removed from the separate Tax row.

Amounts are compared in integer currency minor units. Missing data, incompatible
currencies, negative non-discount components, or a breakdown that does not equal
the Commerce grand total produce a single Grand Total row. A coupon discount is
sent as a negative Discount row so the wallet's order details keep showing the
full breakdown when a discount is applied.

Wallet amounts and the Grand Total fallback use Magento's authoritative total,
including when shipping data is partial. Estimated rates cannot replace that
total or remove taxes and discounts. Persisted shipping changes refresh Commerce
totals before resolving the summary. The confirmation check requires authorized
and Commerce totals to agree; a changed total requires another authorization.

## Amazon Pay testing

Amazon Pay must be tested from an HTTPS checkout origin registered in the
Stripe Dashboard for the current mode. Plain `http://localhost` is not a valid
Amazon Pay test environment. Disabling browser web security can help diagnose
CORS, but it does not replace HTTPS or Stripe domain registration.

## Loader and errors

The `click` callback blocks the page until the wallet attempt ends; `cancel` and
`escape` remove the block when confirmation is not in progress.

Every surface shows the same full-screen overlay (`.stripe-express-checkout-busy`)
with a spinner and the current step, above the whole page and the mini-cart. When the
payment is confirmed, the spinner becomes a check and the title "Payment successful".
The overlay is removed when the attempt ends: payment failure, cancel, or after the
order is placed.

- Checkout page: the checkout element also gets `aria-busy`. The element marked is
  the one cleared, even after the order confirmation has replaced the checkout's
  content, wallets included.
- Cart page and mini-cart: when the wallets are in the mini-cart, the mini-cart panel
  is also `inert` and `aria-busy`. The overlay stops `pointerdown`, `mousedown` and `click` from
  propagating (`BUSY_OVERLAY_CAPTURED_EVENTS`), so the page does not take a click on
  it as a click outside the open mini-cart and close it.

The block uses the storefront's standard inline alert for processing, success, and
payment failure feedback. A Stripe `loaderror` is logged with `console.warn()` and
hides the wallet Element. On the checkout page it tells the shopper to use the
regular card form; on the cart surfaces it tells the shopper to continue to checkout.

## Capture modes

The block supports automatic and manual capture. The public `init-params` response supplies `captureMethod` and `paymentMethodOptions` that match the PaymentIntent action. The block forwards both to the deferred Elements:

- Automatic capture confirms to `succeeded` or `processing`; the existing
  order-placed handler links and invoices the payment.
- Manual capture confirms to `requires_capture`; the existing invoice handler
  captures the authorization and continues to own partial or recovery
  PaymentIntents.

## Testing

Unit tests live beside this block in `stripe-express-checkout.test.js`. They
cover deferred Elements, automatic and manual capture, Confirmation Tokens,
guest and authenticated carts, shipping events, remounting, the blocking
overlay, currency conversion, checkout validation, status feedback, and
customer-facing load errors.

The suite also covers distinct Elements instances for every wallet,
switching from Amazon to Link, updating all wallet totals, isolated
load failures, reset/remount cleanup, virtual carts, and Amazon address aliases.
The VM harness loads the local module graph and mocks only the external SDKs and
browser APIs; the extracted production modules execute in the tests.

Run them from the storefront root:

```sh
npx -y jest@29 blocks/express-checkout/stripe-express-checkout.test.js --runInBand
```

Shipping ownership checks also live in `shipping-owned-address.test.js`,
`checkout-addresses.test.js` covers the saved-address matching, and `context.test.js`
the per-surface contexts. Run all of them with
`npx -y jest@29 blocks/express-checkout --runInBand`. The cart-page and mini-cart
tests in `../express-checkout-cart/` and `../express-checkout-mini-cart/` load the
blocks through `testing/surface-harness.js`. Cancellation
coverage exercises Amazon shipping events with a taxed Michigan checkout,
including empty and missing rate lists, and checks the preserved address, method,
tax, and wallet amount. Repeat the actual Amazon continue/cancel flow on the
registered HTTPS checkout for SDK and backend verification.
