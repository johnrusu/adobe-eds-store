# Blocks JavaScript Refactoring Audit

> **Scope:** Read-only audit of all custom JavaScript files under `blocks/` (Stripe & Express Checkout, Commerce & Checkout, and Product / Navigation / UI blocks). No source code was modified.
>
> **Focus:** Adding shared modules, moving functions to utils/helpers, removing useless/dead helpers, replacing magic string literals with constants, adding JSDoc, and flagging bugs/leaks discovered along the way.

---

## Table of Contents

1. [Stripe & Express Checkout Blocks](#1-stripe--express-checkout-blocks)
2. [Commerce & Checkout Blocks](#2-commerce--checkout-blocks)
3. [Product, Navigation & General UI Blocks](#3-product-navigation--general-ui-blocks)
4. [Cross-Block Refactoring Summary](#4-cross-block-refactoring-summary)

---

## 1. Stripe & Express Checkout Blocks

**Analyzed directories:** `blocks/stripe-shared/`, `blocks/stripe-payment/`, `blocks/stripe-payment-ewcs/`, `blocks/express-checkout/`, `blocks/express-checkout-cart/`, `blocks/express-checkout-mini-cart/`.

### 1.1 Duplicated Logic & Candidates for Shared Files (`blocks/stripe-shared/`)

1. **Stripe client creation + `registerAppInfo` + `dahlia` `apiVersion` fallback**
   - `blocks/express-checkout/core.js:89-103` (`createStripe`) and `:662-665` handle `VersionError` when a newer Stripe.js release (`dahlia`) refuses `options.apiVersion`, then call `registerAppInfo`.
   - `blocks/stripe-payment/stripe-payment.js:306-307` calls `Stripe(initParams.publishableKey, initParams.options)` + `stripe.registerAppInfo(initParams.appInfo)` directly (missing the `apiVersion` fallback).
   - `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:425-431` repeats `Stripe(sessionData.publishableKey, sessionData.options || {})` + `if (sessionData.appInfo) stripe.registerAppInfo(sessionData.appInfo)`.
   - **Recommendation:** Extract `createStripeClient(publishableKey, options, appInfo)` into `blocks/stripe-shared/stripe-helpers.js`.

2. **Fetching Stripe `initParams` (`getInitParamsUrl`)**
   - `blocks/stripe-payment/stripe-payment.js:285-293` fetches `paymentConfig.getInitParamsUrl`, checks `response.ok`, and parses JSON.
   - `blocks/express-checkout/stripe-api.js:25-32` (`fetchInitParams`) does the same with safer `.json().catch(() => null)` + `data?.publishableKey` validation.
   - **Recommendation:** Extract `fetchStripeInitParams(endpoint)` into `blocks/stripe-shared/stripe-helpers.js`.

3. **POSTing to App Builder actions (`createPaymentIntent` vs `postStripeAction`)**
   - `blocks/express-checkout/stripe-api.js:87-105` (`createPaymentIntent`) manually duplicates `postStripeAction` (`blocks/stripe-shared/stripe-helpers.js:342-359`) using `fetchStripeResource`, `HTTP_METHOD_POST`, `getStripeActionHeaders()`, and error extraction.
   - `blocks/stripe-payment/stripe-payment.js:160-166` and `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:289` already use `postStripeAction`.
   - **Recommendation:** Harden `postStripeAction` with `response.json().catch(() => ({}))` and reuse it in `express-checkout/stripe-api.js`.

4. **Safe Stripe Element destruction**
   - `blocks/express-checkout/core.js:56-65` (`destroyWalletElement`) duplicates `blocks/stripe-shared/stripe-helpers.js:159-167` (`destroyStripeElement`), differing only in the warning message.
   - **Recommendation:** Add an optional `warningMessage` parameter to `destroyStripeElement` and remove `destroyWalletElement`.

5. **Finding the Stripe payment method on `checkoutData`**
   - `blocks/stripe-payment/stripe-payment.js:148, 280`: `checkoutData.availablePaymentMethods.find(isStripePaymentMethod)`.
   - `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:224`: `checkoutData?.availablePaymentMethods.find(isStripePaymentMethod)`.
   - `blocks/express-checkout/stripe-api.js:55-61` (`getStripePaymentMethod`): checks `[selectedPaymentMethod, ...availablePaymentMethods]` with an inline `method.code === STRIPE_PAYMENT_METHOD_CODE` instead of `isStripePaymentMethod`.
   - **Recommendation:** Extract `findStripePaymentMethod(checkoutData)` into `blocks/stripe-shared/stripe-helpers.js`.

6. **Merging `checkoutData` while preserving `availablePaymentMethods`**
   - Duplicated **4 times** in `blocks/express-checkout/`:
     - `blocks/express-checkout/stripe-api.js:126-132`
     - `blocks/express-checkout/shipping.js:266-272`
     - `blocks/express-checkout/shipping.js:358-364`
     - `blocks/express-checkout/shipping.js:416-422`
   - **Recommendation:** Extract `mergeCheckoutData(current, updated)`.

7. **Currency check + `updateMountedElementsAmount` block**
   - Duplicated **3 times** in `blocks/express-checkout/`:
     - `blocks/express-checkout/shipping.js:293-301` (`syncWalletAmountFromCart`)
     - `blocks/express-checkout/shipping.js:373-382` (`updateElementsAmountFromCart`)
     - `blocks/express-checkout/wallet-shipping.js:61-67` (`showEstimatedTotals`)
   - **Recommendation:** Extract `applyCartMoneyToElements(money)` inside `createShipping`.

8. **Cart/Checkout address & field normalization**
   - `isVirtual` check duplicated in `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:558, 744` and `blocks/express-checkout/addresses.js:278-280`.
   - Country/postcode/region/name extraction duplicated across:
     - `blocks/stripe-shared/stripe-helpers.js:421-444` (`getAddressFullName`, `getStripeAddress`)
     - `blocks/express-checkout/addresses.js:10-55, 214-218, 321-335` (`getAddressRegion`, `getAddressCountry`, `getAddressPostcode`, `getAddressStreet`, `getCommerceCustomerName`)
     - `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:244-256` (`getShippingAddressSignature`)
     - `blocks/express-checkout/checkout-addresses.js:31-53` (`addressKey`)
   - `blocks/express-checkout/checkout-addresses.js:65` writes `cart.shippingAddresses?.[0] || cart.shippingAddress` instead of calling `readCheckoutShippingAddress(cart)` from `blocks/stripe-shared/stripe-helpers.js:406-414`.

9. **Cart money-to-minor-units conversion**
   - Duplicated across `blocks/stripe-payment/stripe-payment.js:82-95` (`getStripeAmount`), `blocks/express-checkout/shipping.js:53-59` (`getCartPriceCents`) & `:121-140` (`getCartMoney`), and `blocks/express-checkout/order-summary.js:19-26` (`readAmount`).

10. **Duplicated constants & event handler boilerplate**
    - `STRIPE_JS_URL = 'https://js.stripe.com/v3/'` duplicated in `blocks/stripe-payment/constants.js:7` and `blocks/express-checkout/constants.js:15` → move to `blocks/stripe-shared/constants.js`.
    - `PAYMENT_ELEMENT_READY_EVENT = 'ready'` (`blocks/stripe-payment-ewcs/constants.js:41`) vs `EVENTS.READY: 'ready'` (`blocks/express-checkout/constants.js:161`) → add `READY` to `PAYMENT_ELEMENT_EVENTS` in `blocks/stripe-shared/constants.js:44-47`.
    - `ARIA` constants in `blocks/express-checkout/constants.js:37-48` are also needed by `stripe-payment-ewcs.js` and `show-placed-order.js` → promote to `blocks/stripe-shared/constants.js`.
    - `blocks/express-checkout/core.js:613-626`: `EVENTS.READY` and `EVENTS.METHODS_CHANGE` handlers have near-identical bodies.
    - `blocks/express-checkout/core.js:667` vs `:678`: `syncMagentoShippingRates()` is called right before `wallets.forEach` **and** redundantly inside every loop iteration.

### 1.2 Useless, Dead, or Redundant Helpers

- **Completely unused exports (dead code):**
  - `AMAZON_PAY_DISABLED` (`blocks/express-checkout/amazon-pay.js:21-23`) — never imported or referenced.
  - `CHECKOUT_LOCATION` (`blocks/express-checkout/checkout-location.js:56-61`) — exported unnecessarily (only used locally on line 64).
  - Empty `export default function decorate(block) {}` stubs in `blocks/stripe-payment/stripe-payment.js:540-542` and `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:1013-1015`.
  - Unused `paymentIntent` destructuring in `blocks/stripe-payment/stripe-payment.js:408` (forces `/* eslint-disable no-unused-vars */`).
- **Test-only exports:**
  - `handleShippingAddressChange` (`blocks/express-checkout/shipping.js:586-589`) — only imported by `shipping-owned-address.test.js`; production (`core.js`) uses `createShipping(surface).handleShippingAddressChange`.
- **Trivial one-line pass-through wrappers:**
  - `toWalletAddress(source)` (`blocks/express-checkout/addresses.js:98-100`) → just `return normalizeAmazonPayAddress(source);`.
  - `getWalletElementsAmount()` (`blocks/express-checkout/shipping.js:285-287`) → just `return getCartMoney();`.
  - `persistBillingAddress(walletAddress, phone)` (`blocks/express-checkout/shipping.js:487-491`) → single-use 3-line wrapper around `checkoutApi.setBillingAddress(...)`.
  - `ID_SELECTOR_PREFIX = '#'` (`blocks/stripe-shared/constants.js:25`) → only used in `stripe-payment.js:268-269`; every other file uses `` `#${id}` `` inline.
  - `loadMiniCart` (`blocks/express-checkout/testing/surface-harness.js:463`) → trivial alias `(options) => loadSurfaces(options)`.
- **Micro-modules that can be consolidated (internal to `blocks/express-checkout/`):**
  - `billing-form.js` (63 lines) + `phone-field.js` (77 lines) → e.g., `surface-forms.js`.
  - `checkout-location.js` (64 lines), `cart-block.js` (38 lines), `confirmation-lock.js` (57 lines), `show-placed-order.js` (41 lines).
  - *(Note: `stripe-express-checkout.js`, `express-checkout-cart.js`, and `express-checkout-mini-cart.js` are EDS block entrypoints and must stay separate.)*

### 1.3 Functions to Move to Utils / Helpers

- **To `blocks/stripe-shared/stripe-helpers.js`:**
  - `createStripe` (`express-checkout/core.js:89-103`) → `createStripeClient`.
  - `fetchInitParams` (`express-checkout/stripe-api.js:25-32`) → `fetchStripeInitParams`.
  - `getStripeAmount` (`stripe-payment/stripe-payment.js:82-95`).
  - `getBillingFieldMode` (`stripe-payment/stripe-payment.js:199-201`) & parameterized `getCurrentBillingDetails` (`:183-192`).
  - Parameterized `getCurrentBillingAddress` (`stripe-payment-ewcs/stripe-payment-ewcs.js:729-736`) & `getCurrentShippingAddress` (`:742-752`).
  - Pure Commerce address extractors (`getAddressRegion`, `getAddressCountry`, `getAddressPostcode`, `getAddressStreet`, `splitCustomerName`) from `express-checkout/addresses.js:10-91`.
- **To `blocks/stripe-payment-ewcs/ui.js` or `utils.js`** (slimming down the 1,015-line `stripe-payment-ewcs.js`):
  - DOM helpers: `setPaymentFormBusy` (`:123-153`), `showSessionTotal` (`:394-415`), `showCartIncompleteNotice` (`:518-532`), `showPaymentFormLoading` (`:538-546`).
  - Pure signature/URL builders: `getCheckoutSessionUrl` (`:222-230`), `getShippingAddressSignature` (`:238-257`), `getSessionSignature` (`:264-274`).
- **Within `blocks/express-checkout/`:**
  - Move `notifyPaymentFailure` (`core.js:73-79`) to `stripe-api.js` or `utils.js`.
  - Move DOM creation in `renderStripePaymentMethod` (`core.js:759-792`) into `checkout-view.js`.
  - Move pure shipping helpers (`getShippingMethodCarrierCode`:26, `getShippingMethodCode`:35, `getShippingMethodRateId`:44, `getCartPriceCents`:53, `getEstimateShippingInput`:66, `getShippingMethodInput`:92) out of the 594-line `shipping.js` into `shipping-utils.js`.

### 1.4 Magic String Literals

- `blocks/express-checkout/show-placed-order.js`: No constants — `'.minicart-panel'`, `'nav-tools-panel--show'` (`:24`), `'.nav-cart-button'`, `'aria-expanded'`, `'false'` (`:25`), `'main'` (`:26`), `'section'` (`:31`), `'commerce-checkout-success-wrapper'` (`:33`), `'commerce-checkout-success block'` (`:35`).
- `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js:133-148`: `'role'`, `'status'`, `'aria-live'`, `'polite'`, `'aria-busy'`, `'true'` (should reuse shared `ARIA`).
- `blocks/express-checkout/shipping.js:45`: `':'` rate-ID separator.
- `blocks/stripe-shared/stripe-helpers.js:145,147,174,177,189,196`, `stripe-payment.js:106,121`, `core.js:687`: inline `'#'` / `'.'` selector prefixes (inconsistent with `ID_SELECTOR_PREFIX`); `core.js:759-782`: inline `'div'`, `'h3'`, `'button'`.
- `blocks/express-checkout/testing/surface-harness.js`: inline `'oope_stripe'`, `'USD'`, `'cart/initialized'`, `'checkout/initialized'`, `'commerce-checkout'`, `'succeeded'`, `'auto'`, `'amazonPay'`, `'EXCLUDING_TAX'`.

### 1.5 Missing or Incomplete JSDoc

- `blocks/stripe-payment/stripe-payment.js`: Missing on `decorate` (`:540`); missing `@returns {void}` on 6 functions (`:116, :127, :236, :245, :434, :461`); missing `@throws` on `getStripeAmount` (`:82`), `startPayment` (`:145`).
- `blocks/stripe-payment-ewcs/stripe-payment-ewcs.js`: Missing on `decorate` (`:1013`); missing `@returns {void}` on 14 void functions (`:123, :158, :178, :206, :301, :314, :337, :351, :394, :518, :538, :673, :706, :913`); missing `@throws` on `requestCheckoutSession` (`:280`), `mountCheckoutSession` (`:422`).
- `blocks/stripe-shared/stripe-helpers.js`: Missing `@returns {void}` on 6 functions (`:143, :159, :173, :188, :220, :396`); missing `@throws` on 5 functions (`:53, :75, :281, :342, :454`).
- `blocks/stripe-shared/constants.js` & `blocks/express-checkout/constants.js`: Constant objects use `//` comments instead of JSDoc; `MESSAGES.ORDER_PLACED_NUMBER` (`express-checkout/constants.js:250`) lacks `@param` / `@returns`.
- `blocks/express-checkout/checkout-addresses.js`: Missing on `normalize` (`:28`); incomplete on `addressKey` (`:31`) and `reuseCustomerAddresses` (`:61`).
- `blocks/express-checkout/addresses.js`, `stripe-api.js`, `shipping.js`, `wallet-shipping.js`: Throwing helpers omit `@throws`.
- Test harnesses: `blocks/stripe-shared/stripe-helpers.harness.js` (0/6 documented); `blocks/express-checkout/testing/surface-harness.js` (15/16 missing complete JSDoc).

---

## 2. Commerce & Checkout Blocks

**Analyzed directories:** All 36 JS files across `blocks/commerce-checkout/` (7 files) and all other `blocks/commerce-*` blocks (29 files).

### 2.1 Duplicated Logic & Candidates for Shared Files

1. **Auth-guard redirects (11 blocks)**
   - **Require authenticated → redirect to `CUSTOMER_LOGIN_PATH` (6 blocks):** `commerce-addresses.js:19-21`, `commerce-customer-information.js:13-15`, `commerce-orders-list.js:35-37`, `commerce-returns-list.js:24-26`, `commerce-seller-assisted-buying-activity.js:9-11`, `commerce-seller-assisted-buying-settings.js:9-11`.
   - **Require guest → redirect to `CUSTOMER_ACCOUNT_PATH` (5 blocks):** `commerce-confirm-account.js:17-19`, `commerce-create-account.js:15-17`, `commerce-create-password.js:17-19`, `commerce-forgot-password.js:15-17` (+ `events.on('authenticated')` `:23-25`), `commerce-login.js:14-16`.
   - **Recommendation:** Extract `redirectIfUnauthenticated()` / `redirectIfAuthenticated()`.

2. **`swatchImageSlot` (4 exact copies)**
   - `blocks/commerce-checkout/utils.js:71-82`
   - `blocks/commerce-checkout-success/commerce-checkout-success.js:107-118`
   - `blocks/commerce-cart/commerce-cart.js:370-382`
   - `blocks/commerce-order-product-list/commerce-order-product-list.js:49-61` (inline)

3. **AEM Assets product image slot (`imageSlotConfig` / `tryRenderAemAssetsImage`) (11 blocks)**
   - Verbatim `imageSlotConfig(ctx)` in `commerce-create-return.js:33-44` and `commerce-shipping-status.js:43-54`.
   - Nearly identical inline slots in `commerce-checkout/containers.js:553-564`, `commerce-checkout-success.js:185-195`, `commerce-cart.js:211-235`, `commerce-mini-cart.js:202-221` (only one using `getValidImageParams` `:43-47`), `commerce-order-product-list.js:24-39`, `commerce-order-returns.js:24-35`, `commerce-orders-list.js:51-66`, `commerce-returns-list.js:30-41`, `commerce-wishlist.js:84-94`.

4. **Cart vs Mini-Cart shared UI & Mini-PDP editing**
   - `renderProductPlaceholder`: `commerce-cart.js:47-59` vs `commerce-mini-cart.js:29-41`.
   - `handleEditButtonClick` (Mini-PDP modal + `CartUpdatedProductMessage` + 5s auto-dismiss `InLineAlert`): `commerce-cart.js:123-193` vs `commerce-mini-cart.js:94-160`.
   - Configurable item Edit button rendering: `commerce-cart.js:239-255` vs `commerce-mini-cart.js:223-243`.
   - `createProductLink`: `commerce-cart.js:196` vs `commerce-mini-cart.js:190`.

5. **UPS tracking URL builder (`routeTracking`) (4 blocks)**
   - `commerce-order-returns.js:37-42`, `commerce-returns-list.js:43-48`, `commerce-shipping-status.js:25-30`, and `commerce-orders-list.js:40-45` *(bug: uses `carrier === 'ups'` without `?.toLowerCase()`)*.

6. **Order / Return URL builders (`orderRef` / `returnRef`) (7 blocks)**
   - `commerce-checkout/utils.js:90-100` (uses `getUserTokenCookie()` instead of `checkIsAuthenticated()`), `commerce-create-return.js:24-30`, `commerce-order-returns.js:43-51`, `commerce-order-status.js:15-25` (calls `checkIsAuthenticated()` twice at `:16` and `:24`), `commerce-orders-list.js:47-48` (missing `encodeURIComponent`), `commerce-returns-list.js:49-50` (missing `encodeURIComponent`), `commerce-search-order.js:27`.

7. **Auth `SuccessNotification` slot (45-line verbatim copy)**
   - `blocks/commerce-confirm-account/commerce-confirm-account.js:24-68`
   - `blocks/commerce-create-password/commerce-create-password.js:24-68`

8. **Stripe constants & address-cache cleanup (`commerce-checkout` vs `stripe-shared`)**
   - `'oope_stripe'` hardcoded in `commerce-checkout.js:284` and `commerce-checkout/containers.js:382` instead of importing `STRIPE_PAYMENT_METHOD_CODE` from `blocks/stripe-shared/constants.js:7`.
   - `SHIPPING_ADDRESS_DATA_KEY` / `BILLING_ADDRESS_DATA_KEY` (`commerce-checkout/constants.js:3,7`) duplicate `CHECKOUT_ADDRESS_STORAGE_KEYS` (`stripe-shared/constants.js:62-65`).
   - `commerce-checkout.js:445-446` manually removes both `sessionStorage` keys instead of calling `clearCheckoutAddressCache()` (`stripe-shared/stripe-helpers.js:220-226`).
   - Localhost check `['localhost', '127.0.0.1'].includes(window.location.hostname)` in `commerce-checkout.js:120-122` duplicates `scripts/commerce.js:336`.

9. **Other duplicated patterns**
   - `blocks/commerce-checkout/containers.js`: `renderCustomerShippingAddresses` (`:594-663`) & `renderCustomerBillingAddresses` (`:672-735`) duplicate ~65 lines; `renderShippingAddressFormSkeleton` (`:282-289`) & `renderBillingAddressFormSkeleton` (`:296-303`) only differ by prefix/ID.
   - `blocks/commerce-search-order/commerce-search-order.js:38-58` and `:61-77` render `OrderSearch` with identical options twice.
   - `commerce-order-header.js:10-33` and `commerce-return-header.js:10-36` share identical header/link setup.
   - `GiftOptions` rendering repeated across `commerce-checkout/containers.js:468-485`, `commerce-checkout-success.js:172-184, 200-210`, `commerce-order-product-list.js:40-66`, `commerce-cart.js:272-286`, `commerce-gift-options.js:4-11`.
   - `blocks/commerce-wishlist/commerce-wishlist.js:25-60` (`showAuthModal`) builds a custom `#signin-modal` instead of reusing `blocks/modal/modal.js` (`createModal`).

### 2.2 Useless, Dead, or Redundant Helpers & Exports

- `blocks/commerce-checkout/commerce-checkout.js:236-246, 345`: `isFormReady` and `handleExpressReadiness` are **dead code** (`renderPaymentMethods` in `containers.js:350-365` never reads `options.handleExpressReadiness`).
- `blocks/commerce-checkout/commerce-checkout.js:307-323`: 13 unused destructured variables (`_mergedCartBanner` … `_giftOptions`) forcing `/* eslint-disable no-unused-vars */`.
- `blocks/commerce-checkout/constants.js:18, 59`: Unused export `ORDER_CONFIRMATION_BLOCK`.
- `blocks/commerce-checkout/containers.js:91-174`: Unused exports `hasContainer`, `unmountContainer`, `CONTAINERS` (plus 4 unused keys `ESTIMATE_SHIPPING`, `CART_COUPONS`, `GIFT_CARDS`, `CART_GIFT_OPTIONS` at `:116-119`); internal-only exports `renderEstimateShipping`, `renderCartCoupons`, `renderGiftCards`, `renderCartGiftOptions` (`:435-485`).
- `blocks/commerce-checkout/fragments.js:31-32`: Unused `selectors.checkout.main` and `selectors.checkout.aside`.
- `blocks/commerce-checkout/utils.js:61-65`: Unused export `removeModal`.
- `blocks/commerce-checkout-success/commerce-checkout-success.js:120`: `let signUpModal;` assigned on `:142` and never read again.
- `blocks/commerce-checkout-success/commerce-checkout-success.js:157-167, 282-284`: Trivial 1-line wrappers `renderShippingStatus`, `renderCustomerDetails`, `renderOrderCostSummary`, and `renderCheckoutSuccess`.
- `blocks/commerce-cart/commerce-cart.js:78`: Unused `const _cart = Cart.getCartDataFromCache();`; `toggleEmptyCart(_state)` (`:117-120`) ignores `_state` (making `isCartEmpty` redundant); redundant `return Promise.resolve()` (`:363`).

### 2.3 Functions to Move to Utils / Helpers

- **To `blocks/commerce-checkout/utils.js`:** `redirectToCartIfEmpty` (`commerce-checkout.js:98-104`), `renderLocalTestingNotice` (`:119-159`), validation sets (`:215-231`), and busy-state helpers (`:251-260`) to slim down the 307-line `decorate()`.
- **Inside `blocks/commerce-checkout/containers.js`:** Unify `renderCustomerShippingAddresses` + `renderCustomerBillingAddresses` into `renderCustomerAddresses(..., addressType)` and both skeleton functions into `renderAddressFormSkeleton(container, addressType)`.
- **Inside `blocks/commerce-search-order/commerce-search-order.js`:** Extract `renderOrderSearch(block)` to remove the duplicate render call (`:38-58`, `:61-77`).

### 2.4 Bugs Spotted

- `blocks/commerce-checkout/utils.js:26`: `className = '.checkout__overlay-spinner'` has an unintended leading dot.
- `blocks/commerce-orders-list/commerce-orders-list.js:41`: Case-sensitive `carrier === 'ups'` (all other blocks use `carrier?.toLowerCase() === 'ups'`), and `:47-48` + `commerce-returns-list.js:49-50` omit `encodeURIComponent`.

### 2.5 Magic String Literals

- **Events:** `'cart/data'`, `'cart/initialized'`, `'authenticated'`, `'checkout/initialized'`, `'checkout/updated'`, `'checkout/values'`, `'checkout/addresses/shipping'`, `'checkout/addresses/billing'`, `'cart/product/added'`, `'cart/product/updated'`, `'wishlist/alert'`, `'order/data'`, `'pageshow'`.
- **Payment & error codes:** `'oope_stripe'` (`commerce-checkout.js:284`, `containers.js:382`), `'checkmo'` (`containers.js:367`), `'PERMISSION_DENIED'` (`containers.js:214`).
- **Routes & paths:** `'/cart'`, `'/customer/login'`, `'/customer/account'` (hardcoded in `commerce-checkout-success.js:138-139` despite constants in `scripts/commerce.js`), `'/wishlist'`, `'/customer/sidebar-fragment'`, `'reset-password.html'`, `'placeholders/checkout.json'`, `'placeholders/cart.json'`, `'placeholders/order.json'`.
- **Query params:** `'orderRef'`, `'orderNumber'`, `'returnRef'`, `'tracknum'`.
- **CSS classes, selectors, config keys & magic numbers:** `'cart-summary-list__*'`, `'checkout-*-form__address-form'`, `'cart__*'`, `'commerce-mini-cart__*'`, `'commerce-account-sidebar-item*'`, `'ConfigurableCartItem'`, `'shipping'` / `'billing'`, `'ups'`, auto-dismiss timeouts `5000` & `3000`, block config keys (`'minified-view'`, `'hide-heading'`, `'max-items'`, `'enable-item-quantity-update'`, etc.).

### 2.6 Missing JSDoc

- **Well-documented (5 of 36):** `commerce-checkout/containers.js`, `fragments.js`, `page-restore.js`, `stripe-flow.js`, `utils.js` (5 of 6 functions in `utils.js` omit `@returns`).
- **Zero JSDoc (31 of 36):** `commerce-checkout/commerce-checkout.js`, `commerce-checkout/constants.js`, `commerce-checkout-success.js` (0/16), `commerce-cart.js` (0/6), `commerce-mini-cart.js` (0/5), and **all 26 remaining `blocks/commerce-*/*.js` files**.

---

## 3. Product, Navigation & General UI Blocks

**Analyzed directories:** `product-details`, `product-list-page`, `product-recommendations`, `header` (4 files), `footer`, `modal`, `accordion`, `cards`, `cards-list`, `carousel`, `columns`, `enrichment`, `fragment`, `hero`, `targeted-block`, `widget` (21 JS files).

### 3.1 Duplicated Logic & Candidates for Shared Files

1. **Product Monogram / Missing-Image Placeholder (3x)**
   - `blocks/product-details/product-details.js:111-128` (`createProductVisual`)
   - `blocks/product-list-page/product-list-page.js:27-46` (`renderProductImagePlaceholder`)
   - `blocks/header/header.js:456-465` (inline in `SearchResults` `ProductImage` slot)

2. **AEM Assets Image Param Sanitization & Slot Wrapper (4x, inconsistently guarded)**
   - `blocks/product-details/product-details.js:685-698` (`imageSlotConfig` checks finite positive `width`/`height`)
   - `blocks/product-list-page/product-list-page.js:48-52` (`getValidImageParams`)
   - `blocks/product-recommendations/product-recommendations.js:289-304` (missing finite check)
   - `blocks/header/header.js:451-476` (missing finite check)
   - Also duplicate `<a>` wrapper + `getProductLink(urlKey, sku)` + `tryRenderAemAssetsImage` across `product-list-page.js:191-208`, `product-recommendations.js:289-304`, and `header.js:451-476`.

3. **Product Card Action Bar (Add-to-Cart / Select-Options + `WishlistToggle`) (2x)**
   - `blocks/product-list-page/product-list-page.js:132-161, 209-225`
   - `blocks/product-recommendations/product-recommendations.js:224-287`

4. **LocalStorage Array Parsing & Validation (2x in same file)**
   - `blocks/product-recommendations/product-recommendations.js:53-75` (`getProductViewHistory`) and `:95-117` (`getPurchaseHistory`).

5. **Metadata-Driven Fragment Path Resolution (4x)**
   - `blocks/header/header.js:199-200, 267-268, 352-353` and `blocks/footer/footer.js:37-38` → extract `resolveFragmentPath(metaKey, defaultPath)` into `blocks/fragment/fragment.js`.

6. **Header Tool Panel Toggling & Outside-Click Dismissal (4x)**
   - `blocks/header/header.js:336-347, 546-569` (mini-cart & search), `:632-658` (store switcher), and `blocks/header/renderAuthDropdown.js:66-86` (auth dropdown) — registers **3 separate `document.addEventListener('click', ...)` handlers**.

7. **Auth Cookies, Modal Overlay & `SuccessNotification` Templates**
   - Auth cookie names (`auth_dropin_*`) read raw across `renderAuthCombine.js:126, 210, 268-270`, `renderAuthDropdown.js:100-101`, and `renderSellerAssistedBuyingBanner.js:17, 47-48, 94`.
   - `blocks/header/renderAuthCombine.js:20-64` & `:73-114` duplicate `SuccessNotification` + button wrapper; `:130-200` builds a custom modal + `trapFocus` instead of reusing `blocks/modal/modal.js`.

8. **Search Visibility Filter Constant (2x)**
   - `{ attribute: 'visibility', in: ['Search', 'Catalog, Search'] }` in `blocks/product-list-page/product-list-page.js:90` and `blocks/header/header.js:524`.

### 3.2 Useless, Dead, Redundant, or Buggy Code

- **`blocks/hero/hero.js`**: **0-byte empty file**.
- **`blocks/product-details/product-details.js`**: 10 unused destructured `Promise.all` variables (`:245-256`) + redundant `return Promise.resolve()` (`:535`).
- **`blocks/header/header.js`**: Discarded `import('@dropins/tools/lib.js')` (`:440`); two separate `click` listeners attached to the same `searchButton` (`:536-543`).
- **`blocks/header/renderAuthCombine.js`** *(dead code + bug + leak)*:
  - `:233-281`: `getPopupElements()` queries nonexistent `#header-login-button`, `#popup-menu`, `.popupMenuContainer`; `headerBlock` (`:234`) is unused; `:276` hardcodes a demo product link (`'hollister-backyard-sweatshirt'`, `'MH05'`); `events.on('authenticated', ...)` is registered inside the click handler (leaks on repeated clicks).
  - `:164`: `requestAnimationFrame(() => firstElement.focus(), 10)` passes an invalid second argument.
- **`blocks/header/renderAuthDropdown.js`** *(bug)*:
  - `:66`: `toggleDropDownAuthMenu` is `async` with no `await`.
  - `:71-73`: Sets `aria-hidden="false"` unconditionally even when closing (`show === false`), and references nonexistent IDs `modal-title`, `modal-description`, `login-modal`.
- **`blocks/product-recommendations/product-recommendations.js`** *(leak + unused exports)*:
  - `:186-195`: Redundant `recommendationsData = data` assignment; `events.on('recommendations/data', ...)` is registered inside `loadRecommendation()` (leaks listeners on reload).
  - `:53, :95`: `getProductViewHistory` & `getPurchaseHistory` exported but never imported elsewhere.
- **`blocks/carousel/carousel.js:31`**: `showSlide` exported unnecessarily.
- **`blocks/footer/footer.js`** *(bugs)*:
  - `:52`: Unused `let modal;`.
  - `:124-139`: Re-queries `storeViewList.querySelectorAll(':scope li')` inside `.forEach(...)` attaching duplicate listeners; `storeView.closest('a')` on an `<li>` will not find descendant `<a>` tags.
  - `:166`: Typo `variant: 'teritary'` (should be `'tertiary'`).

### 3.3 Functions to Extract to Utils / Helpers

- **`blocks/product-details/product-details.js`** (698 lines; 394-line `decorate()`): Extract `pdp-seo.js` (`isProductPrerendered`, `setJsonLdProduct`, `createMetaTag`, `setMetaTags`), `withTimeout`, `formatNumericAttributeValue`, product media helpers, and Add-to-Cart / event-bus setup.
- **`blocks/header/header.js`** (666 lines; 476-line `decorate()`): Extract `navMenu.js` (`:23-185`), `panelManager.js` (shared with `renderAuthDropdown.js`), `renderMiniCart.js` (`:274-402`), `renderSearch.js` (`:404-543`), and `renderStoreSwitcher.js` (`:39-46, 606-659`).
- **`blocks/product-list-page/product-list-page.js`** (268 lines; 215-line `decorate()`): Extract product media helpers, product action helpers, search request builder, and error/result renderer.
- **`blocks/product-recommendations/product-recommendations.js`** (405 lines; 287-line `decorate()`): Extract localStorage history util, `loadRecommendation`, debounced loader, and ACDL handlers.
- **`blocks/carousel/carousel.js`** (170 lines): Extract slide indicator creation (`:134-162`) out of `decorate()`.
- **`blocks/footer/footer.js`** (176 lines; 143-line `decorate()`): Extract `renderStoreSwitcherModal` (`:46-172`).
- **`blocks/enrichment/enrichment.js`** (74 lines): Extract filter resolution (`:9-38`) and section injection (`:50-67`).

### 3.4 Magic String Literals

- **Events:** `'pdp/data'`, `'pdp/valid'`, `'pdp/values'`, `'wishlist/alert'`, `'cart/data'`, `'aem/lcp'`, `'search/result'`, `'recommendations/data'`, `'adobeDataLayer:change'`, `'authenticated'`.
- **Routes & paths:** `'/wishlist'`, `'/cart'`, `'/nav'`, `'/checkout'`, `'/mini-cart'`, `'/products/search'`, `'/customer/account'`, `'/customer/login'` (should import `CUSTOMER_ACCOUNT_PATH` / `CUSTOMER_LOGIN_PATH`), `'/order-details'`, `'/footer'`, `'/store-switcher'`, `'/drafts'`.
- **Storage, cookie & config keys:** `'DROPIN__CART__*'`, `'store-view'`, `'store-views'`, `'headers.all.Store'`, `'config'`, `'auth_dropin_*'`, `'storeConfig'`, `'productViewHistory'`, `'purchaseHistory'`, `'adobe-commerce-optimizer'`, `'footer-store-switcher-enabled'`, query params `'itemUid'`, `'optionsUIDs'`, `'q'`, `'page'`, `'sort'`, `'filter'`, `'visibility'`.
- **CSS classes, selectors, ARIA & keys:** `.product-details__*`, `.search__*`, `nav-tools-panel--show`, `carousel-slide*`, `modal-*`, `'Escape'`, `'Enter'`, `'Space'`, `'aria-expanded'`, `'aria-busy'`, `'aria-hidden'`, `'aria-label'`, `'aria-live'`.

### 3.5 Missing JSDoc

- **Zero JSDoc (11 files):** `product-list-page.js`, `renderAuthCombine.js`, `renderAuthDropdown.js`, `modal.js`, `accordion.js`, `cards.js`, `carousel.js`, `columns.js`, `enrichment.js`, `targeted-block.js`, `hero.js` (empty).
- **Partial JSDoc (5 files):** `product-details.js`, `product-recommendations.js`, `header.js`, `footer.js`, `fragment.js`.
- **Mostly complete (4 files):** `search-url.js`, `widget.js`, `cards-list.js`, `renderSellerAssistedBuyingBanner.js` (minor missing `@returns`).

---

## 4. Cross-Block Refactoring Summary

| Category | Top Opportunities in `blocks/` |
| :--- | :--- |
| **Shared Stripe Module (`blocks/stripe-shared/`)** | Centralize `createStripeClient` (with `dahlia` fallback), `fetchStripeInitParams`, `findStripePaymentMethod`, `postStripeAction` (reuse in `express-checkout`), `destroyStripeElement`, `ARIA`, `STRIPE_JS_URL`, and wire `commerce-checkout` to use `STRIPE_PAYMENT_METHOD_CODE` + `clearCheckoutAddressCache()`. |
| **Shared Commerce & Product Media Utils** | Deduplicate `swatchImageSlot` (4x), AEM image slots (15x), product monogram placeholder (3x), auth redirect guards (11x), UPS tracking & order/return URLs (7x), `SuccessNotification` slots (4x), and Cart/Mini-Cart Mini-PDP editing (2x). |
| **Oversized Files to Split** | `stripe-payment-ewcs.js` (1,015 lines), `commerce-checkout/containers.js` (~830 lines), `express-checkout/core.js` (~795 lines), `product-details.js` (698 lines), `header.js` (666 lines), `express-checkout/shipping.js` (594 lines), `product-recommendations.js` (405 lines). |
| **Dead Code & Bugs** | Remove 0-byte `hero.js`, dead `handleExpressReadiness`, unused exports/wrappers across `express-checkout` & `commerce-checkout`, and fix bugs/leaks in `renderAuthCombine.js`, `renderAuthDropdown.js`, `footer.js`, `commerce-checkout/utils.js:26`, `commerce-orders-list.js:41`, and `product-recommendations.js:187`. |
| **JSDoc & Constants** | 31 of 36 `commerce-*` blocks and 11 UI blocks currently have 0% JSDoc; centralize repeated event names, routes, cookie/storage keys, and ARIA/CSS selectors into frozen constant maps. |
