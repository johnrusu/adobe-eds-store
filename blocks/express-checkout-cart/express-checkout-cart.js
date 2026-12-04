import { createCartSurfaceBlock } from '../express-checkout/cart-block.js';
import { CART_PAGE_ID_PREFIX, EXPRESS_CHECKOUT_SURFACE } from '../express-checkout/constants.js';

/** Cart-page Express Checkout; it subscribes to the Drop-in events on import. */
const cartPage = createCartSurfaceBlock(CART_PAGE_ID_PREFIX, EXPRESS_CHECKOUT_SURFACE.CART);

/**
 * Render Express Checkout into a host element of the cart page.
 * @param {Element} block Host element, for example the cart block's
 *   cart__express-checkout div.
 * @param {Object} [options] Host settings.
 * @param {function(Object): (Promise<void>|void)} [options.onOrderPlaced] Shows the placed
 *   order, which it receives as the order drop-in returned it.
 * @returns {void}
 */
export function renderCartExpressCheckout(block, options = {}) {
  cartPage.render((content) => block.replaceChildren(content), options);
}

/**
 * Decorate a host element with the cart-page Express Checkout.
 * @param {Element} block Host element.
 * @param {Object} [options] Host settings, as for renderCartExpressCheckout.
 * @returns {void}
 */
export default function decorate(block, options = {}) {
  renderCartExpressCheckout(block, options);
}
