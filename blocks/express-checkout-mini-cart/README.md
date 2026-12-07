# Stripe Express Checkout in the mini-cart

This block renders the Stripe Express Checkout Element (Link, Amazon Pay, Apple Pay, Google Pay, PayPal, Klarna) in the MiniCart `PreCheckoutSection` slot. It uses the shared core in `blocks/express-checkout/` with the cart-surface settings in `express-checkout/cart-location.js`. The checkout-page block keeps its own settings.

## Behaviour

- **Addresses come from the wallet.** For a physical cart, every wallet asks for a shipping address. Email and billing address are always requested. Every wallet except PayPal is asked for a phone number; PayPal hides its button when it must provide one. The wallet's addresses and email replace any that an earlier checkout visit left on the cart.
- **Missing phone.** When the wallet gives no phone (normally PayPal), the cart has none, and the store requires one (the `telephone` field of the account drop-in's `customer_register_address` form), the payment stops before anything is written to the cart. A phone field appears under the wallets, and the shopper pays with the wallet again. For a virtual cart without any billing address, the billing form asks for the phone instead.
- **Totals in the wallet sheet.** The cart has no address when the sheet opens, so no rates are sent on click. When the shopper chooses an address, Commerce estimates the rates (`estimateShippingMethods`) and the totals for that address and rate (cart drop-in `getEstimatedTotals`). The sheet shows those totals; nothing is written to the cart yet.
- **On confirm**, the full addresses, the email and the shipping method are written to the cart. If the real total differs from the shown one, the shopper is asked to approve again and no payment is taken.
- **Missing billing address.** When the wallet gives no complete billing address and the cart has none, which can happen with a virtual cart, no payment is taken. The block shows a billing address form (the account drop-in's `AddressForm`). It writes each valid entry to the cart, like the checkout page's billing form. The shopper then pays with the wallet again. For a physical cart, the shipping address is used as billing when the wallet gives none, and it replaces a billing address left on the cart by an earlier visit. A billing address on the cart is kept only when the wallet gives no address at all, such as the one entered in the billing form.
- **After the order** is placed, the block passes it to the host's `onOrderPlaced`, which shows it from that data, as the checkout page does. Opening the order details page instead would read the order again, and Commerce refuses that lookup to a guest for some orders ("Please login to view the order."). The block waits for the host's display. If it fails, the order is still placed and paid, so the status shows the order number instead of a payment error. PayPal orders that return through a redirect are handled by the App Builder `payment-return` action and the webhooks, as on the checkout page.
- **Payment in progress.** From the wallet click until the payment ends, a full-screen overlay shows the current step, the mini-cart panel is `inert` and `aria-busy`, and a click on the overlay does not close the mini-cart. See [Loader and errors](../express-checkout/README.md#loader-and-errors).
- **Mini-cart loaded after the first add-to-cart.** The storefront header loads the mini-cart, and with it the Checkout drop-in, on the first cart data after an add-to-cart. The drop-in then starts from the empty cart the page loaded with and has no checkout data for the new cart. The block asks the drop-in once per cart for that data (`initializeCheckout`), and mounts the wallets when the drop-in answers with `checkout/updated`. The host needs no extra code for this.
- **Not on the checkout page.** The block renders nothing when the page has a `.commerce-checkout` block, whose own Express Checkout handles the cart.

## Installation

Copy `blocks/express-checkout/`, `blocks/express-checkout-mini-cart/` and `blocks/stripe-shared/` to the storefront. In `blocks/commerce-mini-cart/commerce-mini-cart.js`:

```js
import { renderMiniCartExpressCheckout } from '../express-checkout-mini-cart/express-checkout-mini-cart.js';
import { showExpressCheckoutOrder } from '../express-checkout/show-placed-order.js';

// The mini-cart already loads the cart initializer. Express Checkout also needs:
import '../../scripts/initializers/checkout.js'; // cart addresses and the Stripe payment method
import '../../scripts/initializers/order.js'; // order placement
import '../../scripts/initializers/account.js'; // billing address form

// In the MiniCart slots:
PreCheckoutSection: (ctx) => renderMiniCartExpressCheckout(ctx, {
  onOrderPlaced: showExpressCheckoutOrder,
}),
```

`onOrderPlaced(order)` receives the order from the order drop-in. `showExpressCheckoutOrder` (in `express-checkout/show-placed-order.js`, shared with the [cart-page block](../express-checkout-cart/README.md)) does what the checkout page does: it replaces the URL with `buildOrderDetailsUrl(order)`, closes the mini-cart, and renders `renderCheckoutSuccess(container, { orderData: order })` in `main`. It uses the storefront's `commerce-checkout` and `commerce-checkout-success` blocks. Without the callback, the shopper stays on the page with a success message.

The mini-cart can share a page with the cart-page block. A confirmation on one surface blocks a confirmation on the other until it ends; see the cart-page README.

### Mini-cart styles

The boilerplate caps the mini-cart panel's height (`header.css`), and the MiniCart drop-in shrinks the product list to whatever the footer leaves. With four to six wallets in the footer, the list drops to about 100px. Add these rules to the storefront's `blocks/commerce-mini-cart/commerce-mini-cart.css`:

```css
/* One scroll area: items, then subtotal, wallets, Checkout and View Cart */
.commerce-mini-cart .cart-mini-cart {
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--color-neutral-400) transparent;
}

/* The items take their own height instead of shrinking and scrolling on their own */
.commerce-mini-cart .cart-mini-cart__products {
  flex: 1 0 auto;
  max-height: none;
  overflow-y: visible;
}

/* While the wallets load: three skeletons (Link, Amazon Pay, PayPal) instead of six.
   The other slots stay mounted at zero height, outside the grid flow; display: none
   could keep Stripe's button from loading. */
.commerce-mini-cart .stripe-express-checkout-wallets > .stripe-express-checkout-loading:not(.stripe-express-checkout-link, .stripe-express-checkout-amazon, .stripe-express-checkout-paypal) {
  position: absolute;
  inset: 0 0 auto;
  min-height: 0;
  height: 0;
  overflow: hidden;
  background: none;
  animation: none;
}
```

Without them, the wallets work but the product list is squeezed, and the panel jumps when the wallets that are not available drop out after loading. The reference storefront also styles the scrollbar for Safari (`::-webkit-scrollbar`).

## Not yet verified

- What PayPal returns for a buyer without a phone number, and for a virtual cart. In the PayPal sandbox a payment on a physical cart returned the shipping address, a phone number and a billing address, so the phone field and the billing form did not appear.
- Tax estimates for US states. The estimate sends the state the wallet gives as a region name. If Commerce's real total differs, the shopper approves again.
- Apple Pay, Google Pay, Amazon Pay and Klarna from the mini-cart.
- Stripe.js and Link with the mini-cart and the cart-page block on one page (live check; the unit tests cover the coordination).

## Tests

```sh
npx jest --rootDir <toolchain>/official-stripe-eds/blocks --watchman=false express-checkout-mini-cart
```
