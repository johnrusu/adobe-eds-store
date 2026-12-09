import { CART_MESSAGES, CART_REQUESTED_FIELDS, MESSAGES } from './constants.js';
import { useModule } from './context.js';
import { createAddresses, isCompleteWalletAddress, toWalletAddress } from './addresses.js';
import { createCartWallets } from './wallets.js';
import { createBillingForm } from './billing-form.js';
import { createPhoneField } from './phone-field.js';
import { isProductPageClaimed } from './page-claim.js';

/**
 * Host settings of a cart surface, filled in when its block renders.
 * @typedef {Object} CartSurfaceSettings
 * @property {(function(Object): (Promise<void>|void))|null} [onOrderPlaced] Shows the
 *   placed order, for example the storefront's order confirmation; without it the
 *   shopper stays on the page with a success message. When it fails, the status shows
 *   the order number.
 */

/**
 * Read the phone already known for this attempt: typed by the shopper, or on the cart.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {string}
 */
function getKnownPhone(ctx) {
  return useModule(ctx, createPhoneField).getPhone()
    || useModule(ctx, createAddresses).getCheckoutPhone();
}

/**
 * Stop a confirmation whose wallet gave no phone when the store requires one, and
 * show the phone field. Nothing is written to the cart before this check.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @param {Object} [event] Wallet confirm event; absent on a wallet click.
 * @returns {Promise<string|null>} Message pointing to the field, or null.
 */
async function getMissingPhoneError(ctx, event) {
  const billingDetails = event?.billingDetails;
  if (!billingDetails || billingDetails.phone || getKnownPhone(ctx)) {
    return null;
  }
  const { isVirtualCart, isCompleteBillingAddress } = useModule(ctx, createAddresses);
  // The billing form, shown for a virtual cart without billing, asks for the phone itself.
  if (
    isVirtualCart()
    && !isCompleteBillingAddress()
    && !isCompleteWalletAddress(toWalletAddress(billingDetails))
  ) {
    return null;
  }
  const phoneField = useModule(ctx, createPhoneField);
  if (!(await phoneField.isPhoneRequired())) {
    return null;
  }
  return phoneField.show() ? MESSAGES.PHONE_REQUIRED : null;
}

/**
 * Create the settings of a cart surface (cart page or mini-cart). The cart has no
 * addresses yet, so every wallet collects shipping for a physical cart, and email,
 * billing and (except PayPal) phone are always requested. No checkout form gates the
 * wallets.
 * @param {Object} options Surface options.
 * @param {string} options.idPrefix DOM ID prefix of the surface's wallet containers.
 * @param {CartSurfaceSettings} options.settings Host settings, read when used.
 * @param {string} options.surface Surface name, an EXPRESS_CHECKOUT_SURFACE value.
 * @returns {import('./context.js').ExpressCheckoutLocation}
 */
export function createCartLocation({ idPrefix, settings, surface }) {
  return Object.freeze({
    surface,
    walletOwnsAddresses: true,
    messages: CART_MESSAGES,
    createWallets: (ctx) => createCartWallets(ctx, idPrefix),
    getRequestedFields: () => CART_REQUESTED_FIELDS,
    getValidationError: getMissingPhoneError,
    getFallbackPhone: getKnownPhone,
    isGated: () => false,
    // A product page whose own Express Checkout loads or shows its wallets owns the page.
    isMountBlocked: () => isProductPageClaimed(),

    /**
     * Ask the shopper for the billing address the wallet did not give.
     * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
     * @returns {Promise<string|null>} Message pointing to the form, or null.
     */
    async onAddressIncomplete(ctx) {
      if (useModule(ctx, createAddresses).isCompleteBillingAddress()) {
        return null;
      }
      return (await useModule(ctx, createBillingForm).show())
        ? MESSAGES.BILLING_REQUIRED
        : null;
    },

    /**
     * Hand the placed order to the host, which shows it from this data. Opening the
     * order details page instead would read the order again, which Commerce refuses
     * a guest for some orders.
     * @param {import('./context.js').ExpressCheckoutContext} _ctx Surface context.
     * @param {Object} order Order returned by the order drop-in.
     * @returns {Promise<void>|void} The host's display, which the core waits for.
     */
    onOrderPlaced(_ctx, order) {
      return settings.onOrderPlaced?.(order);
    },
  });
}
