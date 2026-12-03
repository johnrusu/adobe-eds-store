# Stripe Express Checkout on the cart page

This block renders the Stripe Express Checkout Element (Link, Amazon Pay, Apple Pay, Google Pay, PayPal, Klarna) on the cart page, under the order summary. It uses the same shared core in `blocks/express-checkout/` and the same cart-surface settings (`express-checkout/cart-location.js`) as the [mini-cart block](../express-checkout-mini-cart/README.md), so wallets collect shipping, email, billing address and phone from the wallet, and a missing phone or billing address is asked for in the same way. The checkout-page block keeps its own settings.

## Behaviour

- **Same payment behaviour as the mini-cart.** Totals in the wallet sheet, the writes to the cart on confirm, the phone field, the billing form and the order confirmation work as described in the mini-cart README.
- **Own wallet containers.** The container IDs start with `stripe-express-checkout-cart-`, so they differ from the mini-cart's (`stripe-express-checkout-mini-cart-`). The billing form and the phone field take their IDs from the wallet container, so they differ too.
- **One confirmation at a time.** The cart page and the mini-cart can be on one page and show wallets for the same cart. A confirmation takes a page-wide lock (`express-checkout/confirmation-lock.js`). While one surface confirms, a wallet confirmation on the other surface fails with "Another Express Checkout payment is in progress for this cart.", and the other surface does not mount, remount or write to the cart. When the lock is released, it synchronizes with the new cart state.
- **Totals stay current.** Each surface keeps its own state and subscribes to the cart events, so both show the current total after a cart change.
- **Not on the checkout page.** The block renders nothing when the page has a `.commerce-checkout` block, whose own Express Checkout handles the cart.

## Installation

Copy `blocks/express-checkout/`, `blocks/express-checkout-cart/` and `blocks/stripe-shared/` to the storefront. In `blocks/commerce-cart/commerce-cart.js`:

```js
import { renderCartExpressCheckout } from '../express-checkout-cart/express-checkout-cart.js';
import { showExpressCheckoutOrder } from '../express-checkout/show-placed-order.js';

// The cart block already loads the cart initializer. Express Checkout also needs:
import '../../scripts/initializers/checkout.js'; // cart addresses and the Stripe payment method
import '../../scripts/initializers/order.js'; // order placement
import '../../scripts/initializers/account.js'; // billing address form
```

Add a host element to the layout, directly after the order summary:

```html
<div class="cart__order-summary"></div>
<div class="cart__express-checkout"></div>
```

Then render into it once the order summary is rendered:

```js
renderCartExpressCheckout($expressCheckout, { onOrderPlaced: showExpressCheckoutOrder });
```

`onOrderPlaced(order)` receives the order from the order drop-in. `showExpressCheckoutOrder` (shared with the mini-cart host) replaces the URL with the order details URL, closes the mini-cart panel and renders the order confirmation in `main`. It uses the storefront's `commerce-checkout` and `commerce-checkout-success` blocks. If it fails, the status shows the order number.

The host element sits in the cart block's right column, so it hides together with the column when the cart is empty.

## Styling

The block's own stylesheet styles the wallets. The place on the cart page is styled by the host. The storefront's `commerce-cart.css` makes the host element a panel like the order summary (the same border, radius and padding tokens), and sets the panel title to the style of the other panel titles. It hides the host element while the block has no wallets, and it hides the "Or pay another way" separator, because on the cart page the Checkout button is above the wallets and no card form follows:

```css
.commerce-cart .cart__express-checkout:not(:has(.stripe-express-checkout:not([hidden]))) {
  display: none;
}

.commerce-cart .cart__express-checkout .stripe-express-checkout-separator {
  display: none;
}
```

Add `.commerce-cart .cart__express-checkout` to the selector list that gives the order summary its panel box, and give `.stripe-express-checkout-heading` inside it the style of the other panel titles.

## Not yet verified

- Stripe.js and Link with the cart page and the mini-cart both mounted (up to twelve Express Checkout Elements on one page).
- The Checkout drop-in calls with both surfaces mounted. The unit tests mock them.

## Tests

```sh
npx jest --rootDir <toolchain>/official-stripe-eds/blocks --watchman=false express-checkout-cart
```

The tests load both blocks on one page with one event bus and one lock (`express-checkout/testing/surface-harness.js`).
