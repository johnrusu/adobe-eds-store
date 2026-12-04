import { EXPRESS_CHECKOUT_SURFACE, MESSAGES } from './constants.js';
import { state } from './checkout-state.js';
import { createExpressCheckoutContext, useModule } from './context.js';
import { createAddresses } from './addresses.js';
import { createCheckoutWallets } from './wallets.js';

/**
 * Validate Magento-owned checkout fields before opening or confirming a wallet.
 * Terms and the shipping/billing forms apply to every wallet, Amazon included.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Promise<string|null>} Customer-facing error, or null when valid.
 */
async function getCheckoutValidationError(ctx) {
  if (ctx.state.validateShipping && !(await ctx.state.validateShipping())) {
    return MESSAGES.CHECKOUT_FIELDS_REQUIRED;
  }
  if (ctx.state.validateCheckout && !(await ctx.state.validateCheckout())) {
    return MESSAGES.TERMS_REQUIRED;
  }
  return null;
}

/**
 * Report whether the wallets must stay shut, without touching the form.
 * This runs on every cart and checkout update, so it only reads state; the
 * visible field errors belong to a real click.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {boolean}
 */
function isExpressCheckoutGated(ctx) {
  if (!useModule(ctx, createAddresses).hasRequiredMagentoShipping()) {
    return true;
  }
  return ctx.state.isCheckoutReady ? !ctx.state.isCheckoutReady() : false;
}

/**
 * Request only contact and billing fields absent from checkout state.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Object}
 */
function getSharedExpressCheckoutFields(ctx) {
  const { isCompleteBillingAddress, getCheckoutPhone } = useModule(ctx, createAddresses);
  return {
    billingAddressRequired: !isCompleteBillingAddress(),
    emailRequired: !ctx.state.checkoutData?.email,
    phoneNumberRequired: !getCheckoutPhone(),
  };
}

/**
 * Settings of the checkout-page surface: the checkout forms own the addresses,
 * and only Amazon Pay collects shipping in its sheet.
 * @type {import('./context.js').ExpressCheckoutLocation}
 */
const CHECKOUT_LOCATION = Object.freeze({
  surface: EXPRESS_CHECKOUT_SURFACE.CHECKOUT,
  createWallets: createCheckoutWallets,
  getRequestedFields: getSharedExpressCheckoutFields,
  getValidationError: getCheckoutValidationError,
  isGated: isExpressCheckoutGated,
});

/** Context of the checkout-page surface, which owns the exported checkout state. */
export const checkoutContext = createExpressCheckoutContext(CHECKOUT_LOCATION, state);
