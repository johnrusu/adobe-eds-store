import { events } from '@dropins/tools/event-bus.js';
import { createExpressCheckout } from '../express-checkout/core.js';
import { createExpressCheckoutContext, useModule } from '../express-checkout/context.js';
import { createProductLocation } from '../express-checkout/product-location.js';
import { createProductPurchase } from '../express-checkout/product-purchase.js';
import { claimProductPage, releaseProductPage } from '../express-checkout/page-claim.js';
import { EVENTS, PDP_EVENTS, PRODUCT_PAGE } from '../express-checkout/constants.js';

/** @type {boolean} Whether the product page surface was rendered; a page has one. */
let rendered = false;

/**
 * Render Express Checkout on the product details page, under Add to Cart. Nothing is
 * rendered in the page's edit mode, where Add to Cart changes a cart item. While the
 * product block loads or shows its wallets, the cart surfaces (the mini-cart) stay hidden.
 * @param {Element} block Host element.
 * @param {Object} [options] Host settings.
 * @param {string} [options.initParamsUrl] URL of the App Builder init-params action, from
 *   the storefront configuration.
 * @param {function(Object): (Promise<void>|void)} [options.onOrderPlaced] Shows the placed
 *   order, which it receives as the order drop-in returned it.
 * @returns {void}
 */
export function renderProductExpressCheckout(block, options = {}) {
  const searchParams = new URLSearchParams(window.location.search);
  if (rendered || searchParams.has(PRODUCT_PAGE.EDIT_MODE_PARAM)) {
    return;
  }
  rendered = true;
  claimProductPage();

  /** @type {import('../express-checkout/product-location.js').ProductSurfaceSettings} */
  const settings = {
    initParamsUrl: options.initParamsUrl || null,
    onOrderPlaced: options.onOrderPlaced || null,
  };
  const ctx = createExpressCheckoutContext(createProductLocation({ settings }));
  const surface = createExpressCheckout(ctx);
  const purchase = useModule(ctx, createProductPurchase);

  /**
   * Claim or free the page for the product's state, then refresh the wallets. A disabled
   * location or a failed mount frees the page for the rest of the page view.
   * @returns {void}
   */
  function synchronizeProduct() {
    const availability = purchase.getAvailability();
    if (
      ctx.state.locationDisabled
      || ctx.state.mountFailed
      || availability === 'unavailable'
    ) {
      releaseProductPage();
    } else {
      claimProductPage();
    }
    surface.synchronize();
  }

  events.on(PDP_EVENTS.DATA, () => {
    purchase.loadRequirements().then(synchronizeProduct);
    synchronizeProduct();
  }, { eager: true });
  events.on(PDP_EVENTS.VALUES, synchronizeProduct);
  events.on(PDP_EVENTS.VALID, (valid) => {
    // The "choose the product options" hint is answered once the selection is complete.
    if (valid) {
      surface.clearStatus();
    }
    synchronizeProduct();
  });
  events.on(EVENTS.CART_DATA, synchronizeProduct);

  surface.renderStripePaymentMethod({
    replaceHTML: (content) => block.replaceChildren(content),
  });
}

/**
 * Decorate a host element with the product page Express Checkout.
 * @param {Element} block Host element.
 * @param {Object} [options] Host settings, as for renderProductExpressCheckout.
 * @returns {void}
 */
export default function decorate(block, options = {}) {
  renderProductExpressCheckout(block, options);
}
