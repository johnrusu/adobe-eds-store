import { createExpressCheckout } from '../express-checkout/core.js';
import { createExpressCheckoutContext } from '../express-checkout/context.js';
import { createCartLocation } from '../express-checkout/cart-location.js';
import { CHECKOUT_SELECTOR, MINI_CART_ID_PREFIX } from '../express-checkout/constants.js';

/** @type {import('../express-checkout/cart-location.js').CartSurfaceSettings} */
const settings = {};

/** Mini-cart Express Checkout; it subscribes to the Drop-in events on import. */
const miniCart = createExpressCheckout(createExpressCheckoutContext(
  createCartLocation({ idPrefix: MINI_CART_ID_PREFIX, settings }),
));

/**
 * Render Express Checkout through a host callback that puts its content on the page.
 * Nothing is rendered on the checkout page, whose own Express Checkout handles the cart.
 * @param {function(Element): void} replaceContent Puts the block content on the page.
 * @param {Object} options Host settings.
 * @returns {void}
 */
function render(replaceContent, options) {
  if (document.querySelector(CHECKOUT_SELECTOR)) {
    return;
  }
  settings.onOrderPlaced = options.onOrderPlaced || null;
  miniCart.renderStripePaymentMethod({ replaceHTML: replaceContent });
}

/**
 * Render Express Checkout into the MiniCart PreCheckoutSection slot.
 * @param {Object} ctx Drop-in slot context providing replaceWith.
 * @param {Object} [options] Host settings.
 * @param {function(Object): void} [options.onOrderPlaced] Shows the placed order, which
 *   it receives as the order drop-in returned it.
 * @returns {void}
 */
export function renderMiniCartExpressCheckout(ctx, options = {}) {
  render((content) => ctx.replaceWith(content), options);
}

/**
 * Decorate a host element with the mini-cart Express Checkout.
 * @param {Element} block Host element.
 * @param {Object} [options] Host settings, as for renderMiniCartExpressCheckout.
 * @returns {void}
 */
export default function decorate(block, options = {}) {
  render((content) => block.replaceChildren(content), options);
}
