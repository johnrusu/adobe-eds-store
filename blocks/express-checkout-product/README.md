# Stripe Express Checkout on the product page

This block renders the Stripe Express Checkout Element (Link, Amazon Pay, Apple Pay, Google Pay, PayPal, Klarna) on the product details page, under Add to Cart. It uses the shared core in `blocks/express-checkout/` with the product-page settings (`express-checkout/product-location.js`), which extend the cart-surface settings: the wallet collects shipping, email, billing address and phone, and a missing phone or billing address is asked for as on the [mini-cart](../express-checkout-mini-cart/README.md).

## Behaviour

- **Shown before the product is in the cart.** The block mounts without a cart. It reads the init-params URL from its host, adds the store view code as the `storeCode` query parameter and loads the response on every page view, as the other surfaces do, so the browser does not delay a change of the Stripe keys, of Enable Stripe or of the Express Checkout locations. The App Builder app caches its configuration for up to 5 minutes. The block reads init-params before it loads Stripe.js, and loads Stripe.js only when the product location is enabled, so a product page with the location off downloads no Stripe.js and frees the page for the mini-cart as soon as init-params answers. A failed mount (init-params or Stripe.js could not be loaded) frees the page for the cart surfaces' wallets, such as the mini-cart, for the rest of the page view. The wallets show only when init-params lists `product` in `expressCheckout.locations` and returns `stripeEnabled: true`. An App Builder app without these fields shows no product wallets.
- **Supported products.** Simple, virtual, downloadable and configurable products. The block reads the product type with its own Commerce GraphQL query (`PRODUCT_REQUIREMENTS_QUERY`), because the product Drop-in reports only "simple" or "complex". It shows no wallets for grouped, bundle and gift card products, for products with a required customizable option, for downloadable products whose links are sold separately, for out-of-stock products, and when the query fails.
- **Options first.** While `pdpApi.isProductConfigurationValid()` is false, the wallets stay shut under the core's gate. A click on them shows "Please choose the product options, then pay with your wallet."
- **Amount.** The wallet charges the whole cart. Before the click it is the cart total, minus the items the click replaces or changes, plus the product's final price times the quantity. When the click leaves the cart as it is, it is the cart total, with the cart's rows. That second rule ends a second authorization whose estimate differed from the cart.
- **Adding the product.** The click resolves at once, then the selection goes to the cart in the background. `addProductsToCart` adds it as a new line, unless an item already has the selected options: that item keeps its line.
- **Replacing an earlier wallet click.** A click removes the line that an earlier wallet click on this product added, at quantity 0 and only after the new selection is in the cart. So trying the wallet with several options in a row leaves one line. Once the shopper changes the cart in between (Add to Cart, a quantity, a removed item), every line in it counts as theirs and stays. Items the shopper added (Add to Cart) always stay, whatever their options, and the wallet charges them too. This differs from the Stripe Payments module, which removes every item of the product.
- **Quantity.** A line added by a wallet click gets the selected quantity. A line the shopper added is raised to the selected quantity when that is higher, and never lowered.
- **Whose line it is.** The block keeps the lines of its clicks per cart in the browser session (`stripe-express-checkout-wallet-lines`). It keeps the cart's lines and quantities after the click with them. When the cart differs at the next click, every line counts as the shopper's. So does every line after the session ends or the cart ID changes.
- **Waiting for the cart.** The wallet's shipping events and the confirmation wait for the add, then for the checkout Drop-in's data of the cart. The block asks the Drop-in for it (`initializeCheckout`), because on a first visit the Drop-in started without a cart. A failed add rejects the shipping event, or fails the payment before any ConfirmationToken. The confirmation also checks that the cart offers the Stripe method, and reads the payment-intent URL from it.
- **One set of wallets per page.** The block claims the page (`express-checkout/page-claim.js`) when it renders. While the claim lasts, the cart surfaces (the mini-cart) do not mount their wallets. The claim ends when the product shows no wallets (see above) or the product location is off, and the mini-cart then shows its wallets.
- **Not in edit mode.** With `itemUid` in the URL, where Add to Cart changes a cart item, the block renders nothing and does not claim the page.
- **Wallet closed without paying.** The product stays in the cart. The cart Drop-in's `cart/data` event refreshes the mini-cart.

## Installation

Copy `blocks/express-checkout/`, `blocks/express-checkout-product/` and `blocks/stripe-shared/` to the storefront. In `blocks/product-details/product-details.js`:

```js
import { renderProductExpressCheckout } from '../express-checkout-product/express-checkout-product.js';
import { showExpressCheckoutOrder } from '../express-checkout/show-placed-order.js';

// Express Checkout needs these Drop-ins on the product page:
import '../../scripts/initializers/checkout.js'; // cart addresses and the Stripe payment method
import '../../scripts/initializers/order.js'; // order placement
import '../../scripts/initializers/account.js'; // billing address form
```

Add a host element under the Add to Cart button and render into it:

```js
renderProductExpressCheckout($expressCheckout, {
  initParamsUrl: getConfigValue('stripe-init-params-url'),
  onOrderPlaced: showExpressCheckoutOrder,
});
```

`initParamsUrl` is the URL of the App Builder `init-params` action, held in the storefront configuration, because a product page may have no cart to read it from.

## Not yet verified

- Whether the product Drop-in's final price matches the cart's row total for tax-inclusive prices, catalog price rules and tier prices.
- The checkout Drop-in's answer to `initializeCheckout` for a cart created on the product page. The unit tests mock it.
- Live wallet payments for each supported product type.

## Tests

```sh
npx jest --rootDir <toolchain>/official-stripe-eds/blocks --watchman=false express-checkout-product
```
