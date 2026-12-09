import * as accountApi from '@dropins/storefront-account/api.js';
import { DIAGNOSTICS, MESSAGES, PHONE_FIELD } from './constants.js';

/**
 * Create the phone field of a cart surface. It is shown when the wallet gave no phone
 * number and the store requires one; the shopper's next wallet attempt uses the number.
 * The host page must initialize the account drop-in.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Object} Field functions bound to the surface.
 */
export function createPhoneField(ctx) {
  const { state, primaryWallet } = ctx;
  /** @type {Promise<boolean>|null} Store setting, read once per surface. */
  let phoneRequired = null;
  /** @type {Element|null} */
  let container = null;
  /** @type {HTMLInputElement|null} */
  let input = null;

  /**
   * Read whether the store requires a phone on addresses, as the address form does.
   * When the setting cannot be read, the phone is treated as required.
   * @returns {Promise<boolean>}
   */
  function isPhoneRequired() {
    if (!phoneRequired) {
      phoneRequired = accountApi.getAttributesForm(PHONE_FIELD.ADDRESS_FORM_CODE)
        .then((fields) => Boolean(fields?.find(
          (field) => field?.code === PHONE_FIELD.TELEPHONE_ATTRIBUTE,
        )?.required))
        .catch((error) => {
          console.warn(DIAGNOSTICS.PHONE_SETTING_FAILED, error);
          phoneRequired = null;
          return true;
        });
    }
    return phoneRequired;
  }

  /**
   * Read the number the shopper typed while the field is on the page.
   * @returns {string}
   */
  function getPhone() {
    return container?.isConnected ? String(input?.value || '').trim() : '';
  }

  /**
   * Render the field below the payment status, once per rendered surface.
   * @returns {boolean} Whether the field is on the page.
   */
  function show() {
    if (container?.isConnected) {
      return true;
    }
    if (!state.statusContainer) {
      return false;
    }
    const id = `${primaryWallet.containerId}-${PHONE_FIELD.ID_SUFFIX}`;
    container = document.createElement('div');
    container.className = PHONE_FIELD.CLASS;
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = MESSAGES.PHONE_LABEL;
    input = document.createElement('input');
    input.id = id;
    input.type = PHONE_FIELD.INPUT_TYPE;
    input.autocomplete = PHONE_FIELD.AUTOCOMPLETE;
    input.required = true;
    container.appendChild(label);
    container.appendChild(input);
    state.statusContainer.after(container);
    return true;
  }

  return { isPhoneRequired, getPhone, show };
}
