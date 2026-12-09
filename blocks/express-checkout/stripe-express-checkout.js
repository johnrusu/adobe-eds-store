import { createExpressCheckout } from './core.js';
import { checkoutContext } from './checkout-location.js';

/** Checkout-page Express Checkout; it subscribes to the Drop-in events on import. */
const checkout = createExpressCheckout(checkoutContext);

const { renderStripePaymentMethod, handleStripePayment, validateStripePayment } = checkout;

/**
 * Decorate the Express Checkout host injected into the Payment Methods title slot.
 * @param {Element} block Host element supplied by checkout.
 * @param {Object} [options] Checkout integration settings.
 * @param {function(): Promise<boolean>} [options.handleValidation] Terms validation callback.
 * @param {function(): Promise<boolean>} [options.handleShippingValidation] Magento form validation.
 * @returns {void}
 */
export default function decorate(block, options = {}) {
  checkout.decorate(block, options);
}

export { handleStripePayment, renderStripePaymentMethod, validateStripePayment };
