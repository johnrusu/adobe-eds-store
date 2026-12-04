import { createCartSurfaceBlock } from '../express-checkout/cart-block.js';
import {
  EXPRESS_CHECKOUT_SURFACE,
  MINI_CART_ID_PREFIX,
} from '../express-checkout/constants.js';

/** Mini-cart Express Checkout; it subscribes to the Drop-in events on import. */
const miniCart = createCartSurfaceBlock(
  MINI_CART_ID_PREFIX,
  EXPRESS_CHECKOUT_SURFACE.MINI_CART,
);

/**
 * Render Express Checkout into the MiniCart PreCheckoutSection slot.
 * @param {Object} ctx Drop-in slot context providing replaceWith.
 * @param {Object} [options] Host settings.
 * @param {function(Object): (Promise<void>|void)} [options.onOrderPlaced] Shows the placed
 *   order, which it receives as the order drop-in returned it.
 * @returns {void}
 */
export function renderMiniCartExpressCheckout(ctx, options = {}) {
  miniCart.render((content) => ctx.replaceWith(content), options);
}

/**
 * Decorate a host element with the mini-cart Express Checkout.
 * @param {Element} block Host element.
 * @param {Object} [options] Host settings, as for renderMiniCartExpressCheckout.
 * @returns {void}
 */
export default function decorate(block, options = {}) {
  miniCart.render((content) => block.replaceChildren(content), options);
}
