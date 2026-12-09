import { createExpressCheckout } from '../core.js';
import { createExpressCheckoutContext } from '../context.js';
import { createCartLocation } from '../cart-location.js';

/** DOM ID prefix of the test surface's wallet containers. */
export const HOOKED_PREFIX = 'stripe-express-checkout-hooked-';

/**
 * Test entry: a cart surface whose location also defines the given optional hooks,
 * as the product page does. Used only by the core hook tests.
 * @param {Object} hooks Optional location hooks (see ExpressCheckoutLocation).
 * @param {Element} host Element the surface renders into.
 * @returns {Object} The surface's public functions.
 */
export function mountHookedSurface(hooks, host) {
  const location = {
    ...createCartLocation({ idPrefix: HOOKED_PREFIX, settings: {}, surface: 'product' }),
    ...hooks,
  };
  const surface = createExpressCheckout(createExpressCheckoutContext(location));
  surface.renderStripePaymentMethod({ replaceHTML: (content) => host.replaceChildren(content) });
  return surface;
}
