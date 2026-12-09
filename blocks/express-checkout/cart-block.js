import { createExpressCheckout } from './core.js';
import { createExpressCheckoutContext } from './context.js';
import { createCartLocation } from './cart-location.js';
import { CHECKOUT_SELECTOR } from './constants.js';
import { onProductPageClaimChanged } from './page-claim.js';

/**
 * Create the Express Checkout of one cart surface (the cart page or the mini-cart). The
 * surface subscribes to the Drop-in events when this runs, and keeps its own state, so
 * several surfaces can be on one page.
 * @param {string} idPrefix DOM ID prefix of the surface's wallet containers.
 * @param {string} surfaceName Surface name, an EXPRESS_CHECKOUT_SURFACE value.
 * @returns {{render: function(function(Element): void, Object=): void}} Surface functions.
 */
export function createCartSurfaceBlock(idPrefix, surfaceName) {
  /** @type {import('./cart-location.js').CartSurfaceSettings} */
  const settings = {};
  const surface = createExpressCheckout(createExpressCheckoutContext(
    createCartLocation({ idPrefix, settings, surface: surfaceName }),
  ));
  // Hide or show the wallets when a product page's Express Checkout claims or frees the page.
  onProductPageClaimChanged(() => {
    surface.synchronize();
  });

  /**
   * Render Express Checkout through a host callback that puts its content on the page.
   * Nothing is rendered on the checkout page, whose own Express Checkout handles the cart.
   * @param {function(Element): void} replaceContent Puts the block content on the page.
   * @param {Object} [options] Host settings.
   * @param {function(Object): (Promise<void>|void)} [options.onOrderPlaced] Shows the placed
   *   order, which it receives as the order drop-in returned it.
   * @returns {void}
   */
  function render(replaceContent, options = {}) {
    if (document.querySelector(CHECKOUT_SELECTOR)) {
      return;
    }
    settings.onOrderPlaced = options.onOrderPlaced || null;
    surface.renderStripePaymentMethod({ replaceHTML: replaceContent });
  }

  return { render };
}
