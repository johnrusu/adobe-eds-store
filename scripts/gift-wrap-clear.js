/**
 * @file Workaround for a Commerce bug: after an order-level gift wrap is removed through
 * GraphQL (`setGiftOptionsOnCart` with `gift_wrapping_id: null`), the wrap id stays on the
 * quote and Commerce keeps taxing the wrap. Saving the gift message through the Commerce
 * REST gift-message endpoint, without a wrap id, clears it.
 *
 * Commerce answers 405 to a CORS preflight on its REST routes, so the storefront asks the
 * Stripe App Builder `gift-wrap-clear` action, which makes the REST call server side. The
 * gift options travel in a JSON body, never in a URL: guest carts by their id, a logged-in
 * customer's cart with the customer token. The gift message, gift receipt and printed card
 * of the cart are sent again so they are kept.
 */

/** Internal modules */
import { GIFT_WRAP_CLEAR, HTTP_METHODS } from './constants.js';

/**
 * @typedef {object} OrderWrapState
 * @property {string} cartId Cart id the state was read from.
 * @property {string|null} wrapUid Uid of the selected order-level wrap, or null when none.
 */

/**
 * Finds the order-level gift wrap selected on a cart.
 * @param {object|null|undefined} cart Cart model of the cart drop-in.
 * @returns {string|null} Uid of the selected wrap, or null when none is selected.
 */
export function selectedOrderWrapUid(cart) {
  const wrappings = Array.isArray(cart?.cartGiftWrapping) ? cart.cartGiftWrapping : [];
  return wrappings.find((wrapping) => wrapping?.selected)?.uid ?? null;
}

/**
 * Tells whether the order-level gift wrap was removed between two states of the same cart.
 * @param {OrderWrapState|null} previous State before the update, or null when unknown.
 * @param {object|null|undefined} cart Cart model after the update.
 * @returns {boolean} True when the same cart had a wrap before and has none now.
 */
export function isOrderWrapRemoved(previous, cart) {
  if (!previous?.wrapUid || !cart?.id) return false;
  return previous.cartId === cart.id && selectedOrderWrapUid(cart) === null;
}

/**
 * Builds the JSON body of the gift-wrap-clear action: the cart, the store view and the
 * cart's gift options, which the action saves again without the wrap id.
 * @param {object} options Body inputs.
 * @param {string} options.storeCode Store view code.
 * @param {object} options.cart Cart model of the cart drop-in.
 * @returns {object} The request body.
 */
export function buildGiftWrapClearBody({ storeCode, cart }) {
  return {
    cartId: cart.id,
    storeCode,
    giftMessage: {
      sender: cart.giftMessage?.senderName ?? '',
      recipient: cart.giftMessage?.recipientName ?? '',
      message: cart.giftMessage?.message ?? '',
    },
    giftReceiptIncluded: Boolean(cart.giftReceiptIncluded),
    printedCardIncluded: Boolean(cart.printedCardIncluded),
  };
}

/**
 * Clears the order-level wrap id of a cart through the Stripe App Builder action.
 * @param {object} options Call inputs.
 * @param {string} options.actionUrl URL of the App Builder `gift-wrap-clear` action.
 * @param {string} options.storeCode Store view code.
 * @param {object} options.cart Cart model of the cart drop-in.
 * @param {string|null} [options.customerToken] Token of a logged-in customer.
 * @param {typeof fetch} [options.fetchFn] Fetch implementation.
 * @returns {Promise<void>} Resolves when the action confirms the update.
 * @throws {Error} When the action URL is missing or the update is not confirmed.
 */
export async function clearOrderGiftWrap({
  actionUrl,
  storeCode,
  cart,
  customerToken = null,
  fetchFn = fetch,
}) {
  if (!actionUrl) throw new Error('No gift-wrap-clear action URL is configured.');
  const headers = { [GIFT_WRAP_CLEAR.HEADER_CONTENT_TYPE]: GIFT_WRAP_CLEAR.JSON_CONTENT_TYPE };
  if (customerToken) {
    headers[GIFT_WRAP_CLEAR.HEADER_AUTHORIZATION] = `${GIFT_WRAP_CLEAR.BEARER_PREFIX}${customerToken}`;
  }
  const response = await fetchFn(actionUrl, {
    method: HTTP_METHODS.POST,
    headers,
    body: JSON.stringify(buildGiftWrapClearBody({ storeCode, cart })),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.cleared !== true) {
    throw new Error(`The gift-wrap-clear action answered ${response.status}.`);
  }
}

/**
 * Creates the cart listener that clears the wrap id after the order-level wrap is removed,
 * then reloads the cart so its totals carry the recalculated tax.
 * @param {object} options Listener dependencies.
 * @param {(cart: object) => Promise<void>} options.clear Clears the wrap id of the cart.
 * @param {() => Promise<unknown>} options.refresh Reloads the cart and publishes it.
 * @returns {(cart: object|null) => Promise<boolean>} Listener for cart data; resolves true
 *   when it cleared the wrap id and reloaded the cart.
 */
export function createGiftWrapClearWatcher({ clear, refresh }) {
  /** @type {OrderWrapState|null} */
  let previous = null;
  return async (cart) => {
    const removed = isOrderWrapRemoved(previous, cart);
    previous = cart?.id ? { cartId: cart.id, wrapUid: selectedOrderWrapUid(cart) } : null;
    if (!removed) return false;
    try {
      await clear(cart);
      await refresh();
      return true;
    } catch (error) {
      // The cart stays usable; its tax still includes the removed wrap until Commerce is fixed.
      console.warn(GIFT_WRAP_CLEAR.LOG_PREFIX, 'The removed gift wrap was not cleared.', error.message);
      return false;
    }
  };
}
