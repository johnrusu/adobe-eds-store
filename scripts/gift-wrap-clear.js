/**
 * @file Workaround for a Commerce bug: after an order-level gift wrap is removed through
 * GraphQL (`setGiftOptionsOnCart` with `gift_wrapping_id: null`), the wrap id stays on the
 * quote and Commerce keeps taxing the wrap. The REST gift-message endpoint clears the id.
 *
 * The REST call is sent with its parameters in the query string, with no body and no custom
 * header, so the browser sends it without a CORS preflight: Commerce answers 405 to a
 * preflight on its REST routes. The wrap id is left out of the call, which clears it; the
 * gift message, gift receipt and printed card of the cart are sent again so they are kept.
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
 * Builds the REST URL that clears the order-level wrap id and keeps the other gift options.
 * @param {object} options URL inputs.
 * @param {string} options.graphqlEndpoint Commerce core GraphQL endpoint (not the dev proxy).
 * @param {string} options.storeCode Store view code.
 * @param {object} options.cart Cart model of the cart drop-in.
 * @returns {string} The REST URL, with the gift options in its query string.
 */
export function buildGiftWrapClearUrl({ graphqlEndpoint, storeCode, cart }) {
  const base = graphqlEndpoint.replace(GIFT_WRAP_CLEAR.GRAPHQL_SUFFIX_PATTERN, '');
  const path = [
    GIFT_WRAP_CLEAR.REST_PATH_PREFIX,
    encodeURIComponent(storeCode),
    GIFT_WRAP_CLEAR.REST_VERSION_SEGMENT,
    GIFT_WRAP_CLEAR.GUEST_CARTS_SEGMENT,
    encodeURIComponent(cart.id),
    GIFT_WRAP_CLEAR.GIFT_MESSAGE_SEGMENT,
  ].join('/');
  const flag = (value) => (value ? GIFT_WRAP_CLEAR.FLAG_ON : GIFT_WRAP_CLEAR.FLAG_OFF);
  const query = new URLSearchParams({
    [GIFT_WRAP_CLEAR.PARAM_SENDER]: cart.giftMessage?.senderName ?? '',
    [GIFT_WRAP_CLEAR.PARAM_RECIPIENT]: cart.giftMessage?.recipientName ?? '',
    [GIFT_WRAP_CLEAR.PARAM_MESSAGE]: cart.giftMessage?.message ?? '',
    [GIFT_WRAP_CLEAR.PARAM_GIFT_RECEIPT]: flag(cart.giftReceiptIncluded),
    [GIFT_WRAP_CLEAR.PARAM_PRINTED_CARD]: flag(cart.printedCardIncluded),
  });
  return `${base}${path}?${query}`;
}

/**
 * Clears the order-level wrap id of a cart through the Commerce REST gift-message endpoint.
 * @param {object} options Call inputs.
 * @param {string} options.graphqlEndpoint Commerce core GraphQL endpoint (not the dev proxy).
 * @param {string} options.storeCode Store view code.
 * @param {object} options.cart Cart model of the cart drop-in.
 * @param {typeof fetch} [options.fetchFn] Fetch implementation.
 * @returns {Promise<void>} Resolves when Commerce confirms the update.
 * @throws {Error} When the endpoint is missing or Commerce does not confirm the update.
 */
export async function clearOrderGiftWrap({
  graphqlEndpoint,
  storeCode,
  cart,
  fetchFn = fetch,
}) {
  if (!graphqlEndpoint) throw new Error('No Commerce endpoint is configured.');
  const response = await fetchFn(
    buildGiftWrapClearUrl({ graphqlEndpoint, storeCode, cart }),
    { method: HTTP_METHODS.POST },
  );
  const confirmed = response.ok && (await response.json()) === true;
  if (!confirmed) throw new Error(`Commerce answered ${response.status}.`);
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
