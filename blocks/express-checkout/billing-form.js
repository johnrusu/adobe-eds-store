import * as checkoutApi from '@dropins/storefront-checkout/api.js';
import { setAddressOnCart } from '@dropins/storefront-checkout/lib/utils.js';
import { render as AccountProvider } from '@dropins/storefront-account/render.js';
import AddressForm from '@dropins/storefront-account/containers/AddressForm.js';
import { BILLING_FORM, DIAGNOSTICS, MESSAGES } from './constants.js';

/**
 * Create the billing address form of a cart surface. It is shown when the wallet
 * gave no billing address; like the checkout page's billing form, it writes each
 * valid entry to the cart, so the shopper's next wallet attempt finds it there.
 * The host page must initialize the account and checkout drop-ins.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {{show: function(): Promise<boolean>}} Form functions bound to the surface.
 */
export function createBillingForm(ctx) {
  const { state, primaryWallet } = ctx;
  /** @type {Element|null} */
  let container = null;

  /**
   * Render the form below the payment status, once per rendered surface.
   * @returns {Promise<boolean>} Whether the form is on the page.
   */
  async function show() {
    if (container?.isConnected) {
      return true;
    }
    if (!state.statusContainer) {
      return false;
    }
    container = document.createElement('div');
    container.className = BILLING_FORM.CLASS;
    state.statusContainer.after(container);
    try {
      await AccountProvider.render(AddressForm, {
        addressesFormTitle: MESSAGES.BILLING_FORM_TITLE,
        className: BILLING_FORM.CLASS,
        fieldIdPrefix: `${primaryWallet.containerId}-${BILLING_FORM.NAME_SUFFIX}`,
        formName: `${primaryWallet.containerId}-${BILLING_FORM.NAME_SUFFIX}`,
        hideActionFormButtons: true,
        inputsDefaultValueSet: {
          countryCode: checkoutApi.getStoreConfigCache()?.defaultCountry,
        },
        isOpen: true,
        onChange: setAddressOnCart({
          type: BILLING_FORM.ADDRESS_TYPE,
          debounceMs: BILLING_FORM.DEBOUNCE_MS,
        }),
        showBillingCheckBox: false,
        showFormLoader: false,
        showShippingCheckBox: false,
      })(container);
      return true;
    } catch (error) {
      console.warn(DIAGNOSTICS.BILLING_FORM_FAILED, error);
      container.remove();
      container = null;
      return false;
    }
  }

  return { show };
}
