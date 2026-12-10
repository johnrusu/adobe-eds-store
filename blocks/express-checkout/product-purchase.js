import * as cartApi from '@dropins/storefront-cart/api.js';
import * as checkoutApi from '@dropins/storefront-checkout/api.js';
import * as pdpApi from '@dropins/storefront-pdp/api.js';
import { events } from '@dropins/tools/event-bus.js';
import { toStripeMinorUnits } from '../stripe-shared/stripe-helpers.js';
import {
  DIAGNOSTICS,
  EVENTS,
  PDP_EVENTS,
  PRODUCT_MESSAGES,
  PRODUCT_PAGE,
  PRODUCT_REQUIREMENTS_QUERY,
} from './constants.js';
import { useModule } from './context.js';
import { createShipping } from './shipping.js';

/**
 * Product facts read with PRODUCT_REQUIREMENTS_QUERY.
 * @typedef {Object} ProductRequirements
 * @property {string} sku Product SKU the facts belong to.
 * @property {boolean} supported Whether the product page offers Express Checkout for it:
 *   a supported type, no required customizable option and no download links sold
 *   separately, which the product page cannot choose yet.
 * @property {boolean} virtual Whether the product type needs no shipping.
 */

/**
 * Read the cart row amount of an item, as the cart total counts it.
 * @param {Object} item Cart Drop-in item.
 * @returns {Object|null} Price with value and currency.
 */
function getRowAmount(item) {
  return item.rowTotalIncludingTax || item.rowTotal || item.total || null;
}

/**
 * Read the configurable option value UIDs of a cart item, sorted.
 * @param {Object} item Cart Drop-in item.
 * @returns {string[]}
 */
function getItemOptionUids(item) {
  return Object.values(item.selectedOptionsUIDs || {}).sort();
}

/**
 * Turn the Commerce GraphQL product into the facts the product page needs.
 * @param {string} sku Product SKU.
 * @param {Object|undefined} product First product of the query result.
 * @returns {ProductRequirements}
 */
function toRequirements(sku, product) {
  const type = product?.__typename;
  const hasRequiredOption = (product?.options || []).some((option) => option?.required);
  const linksSoldSeparately = Boolean(Number(product?.links_purchased_separately));
  return {
    sku,
    supported: PRODUCT_PAGE.SUPPORTED_TYPES.includes(type)
      && !hasRequiredOption
      && !linksSoldSeparately,
    virtual: PRODUCT_PAGE.VIRTUAL_TYPES.includes(type),
  };
}

/**
 * Create the product purchase of the product page surface: the selected product, the
 * wallet amount before it is in the cart, adding or replacing it in the cart, and the
 * wait for that cart's checkout data.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Object} Functions bound to the surface.
 */
export function createProductPurchase(ctx) {
  const { state } = ctx;
  const { getCartMoney } = useModule(ctx, createShipping);
  /** @type {ProductRequirements|null} */
  let requirements = null;
  /** @type {Promise<ProductRequirements>|null} */
  let requirementsRequest = null;
  /** @type {Promise<string|null>|null} Add or replace of the latest wallet click. */
  let pendingCartUpdate = null;
  /** @type {Set<function(Object): void>} Callbacks waiting for checkout data. */
  const checkoutDataWaiters = new Set();
  /** @type {number} Counts the product page's writes to the cart. */
  let cartVersion = 0;
  /**
   * @type {number} The cartVersion when checkout data of the surface's cart last arrived.
   *   Lower than cartVersion while the checkout Drop-in has not refetched the cart since
   *   the product page changed it.
   */
  let checkoutVersion = 0;

  /**
   * Pass a checkout model to the callbacks waiting for one, and note that the checkout data
   * of the cart is as recent as the product page's last write.
   * @param {Object} data Checkout Drop-in model.
   * @returns {void}
   */
  function notifyCheckoutData(data) {
    if (data?.id && data.id === state.cartData?.id) {
      checkoutVersion = cartVersion;
    }
    checkoutDataWaiters.forEach((waiter) => waiter(data));
  }
  events.on(EVENTS.CHECKOUT_INITIALIZED, notifyCheckoutData);
  events.on(EVENTS.CHECKOUT_UPDATED, notifyCheckoutData);

  /**
   * Read the product the product page shows.
   * @returns {Object|null} Product Drop-in model, or null while none is loaded.
   */
  function getProduct() {
    const product = events.lastPayload(PDP_EVENTS.DATA);
    return product?.sku ? product : null;
  }

  /**
   * Read the shopper's selection on the product page.
   * @returns {Object|null} Configuration values: sku, quantity, optionsUIDs, enteredOptions.
   */
  function getValues() {
    return pdpApi.getProductConfigurationValues() || null;
  }

  /**
   * Read the selected quantity.
   * @param {Object|null} values Configuration values.
   * @returns {number}
   */
  function getQuantity(values) {
    const quantity = Number(values?.quantity);
    return Number.isFinite(quantity) && quantity > 0 ? quantity : PRODUCT_PAGE.DEFAULT_QUANTITY;
  }

  /**
   * Check whether the selection is complete, for example a size is chosen.
   * @returns {boolean}
   */
  function isSelectionValid() {
    return Boolean(pdpApi.isProductConfigurationValid());
  }

  /**
   * Find the cart items of the shown product, whatever their options. They are the items
   * a wallet payment replaces, as in the Stripe Payments module.
   * @returns {Object[]} Cart Drop-in items.
   */
  function getProductItems() {
    const product = getProduct();
    if (!product) {
      return [];
    }
    return (state.cartData?.items || []).filter((item) => item.topLevelSku === product.sku);
  }

  /**
   * Check whether a cart item has the selected options. Entered options (text fields)
   * are not listed on cart items, so a selection with entered options never matches: it
   * is added, and Commerce decides whether it joins a line (see addOrReplace).
   * @param {Object} item Cart Drop-in item.
   * @param {Object|null} values Configuration values.
   * @returns {boolean}
   */
  function hasSelectedOptions(item, values) {
    if (values?.enteredOptions?.length) {
      return false;
    }
    const itemUids = getItemOptionUids(item);
    const selectedUids = [...(values?.optionsUIDs || [])].sort();
    return itemUids.length === selectedUids.length
      && itemUids.every((uid, index) => uid === selectedUids[index]);
  }

  /**
   * Check whether the cart already holds exactly the selection: one item of the product,
   * with the selected options and quantity. The wallet then pays the cart as it is.
   * @param {Object|null} [values] Configuration values; the page's current ones by default.
   * @returns {boolean}
   */
  function isSelectionInCart(values = getValues()) {
    const items = getProductItems();
    return items.length === 1
      && hasSelectedOptions(items[0], values)
      && items[0].quantity === getQuantity(values);
  }

  /**
   * Read the cart amount, or null when there is no cart with a total.
   * @returns {{amount: number, currency: string}|null}
   */
  function readCartMoney() {
    if (!state.cartData) {
      return null;
    }
    try {
      return getCartMoney();
    } catch {
      return null;
    }
  }

  /**
   * Compute the wallet amount. When the cart holds exactly the selection, it is the cart
   * total. Otherwise it is the cart total, minus the items of the product, plus the
   * product's final price times the quantity.
   * @returns {{amount: number, currency: string}|null} Amount in Stripe minor units, or
   *   null while the product or its price is unknown, or when the price is in another
   *   currency than the cart.
   */
  function getWalletMoney() {
    const values = getValues();
    const cartMoney = readCartMoney();
    if (cartMoney && isSelectionInCart(values)) {
      return cartMoney;
    }
    const finalPrice = getProduct()?.prices?.final;
    const unitPrice = Number(finalPrice?.amount);
    if (!Number.isFinite(unitPrice) || !finalPrice?.currency) {
      return null;
    }
    const productAmount = toStripeMinorUnits(
      unitPrice * getQuantity(values),
      finalPrice.currency,
    );
    const currency = String(finalPrice.currency).toLowerCase();
    if (!cartMoney) {
      return { amount: productAmount, currency };
    }
    // A price in another currency than the cart's cannot be added to the cart total.
    if (cartMoney.currency !== currency) {
      return null;
    }
    const replacedAmount = getProductItems().reduce((sum, item) => {
      const row = getRowAmount(item);
      return row ? sum + toStripeMinorUnits(row.value, row.currency) : sum;
    }, 0);
    return {
      amount: cartMoney.amount - replacedAmount + productAmount,
      currency: cartMoney.currency,
    };
  }

  /**
   * Check whether the purchase needs no shipping: a virtual or downloadable product and
   * no other physical item in the cart. Once the cart holds the selection, the cart says.
   * @returns {boolean}
   */
  function isVirtualPurchase() {
    if (isSelectionInCart()) {
      return Boolean(state.checkoutData?.isVirtual || state.cartData?.isVirtual);
    }
    if (!requirements?.virtual) {
      return false;
    }
    const product = getProduct();
    const otherItems = (state.cartData?.items || [])
      .filter((item) => item.topLevelSku !== product?.sku);
    return !otherItems.length || Boolean(state.cartData?.isVirtual);
  }

  /**
   * Read the product facts of the shown product, once per SKU.
   * @returns {Promise<ProductRequirements|null>} Null while no product is shown.
   */
  function loadRequirements() {
    const product = getProduct();
    if (!product) {
      return Promise.resolve(null);
    }
    if (requirements?.sku === product.sku) {
      return Promise.resolve(requirements);
    }
    if (!requirementsRequest) {
      requirementsRequest = cartApi.fetchGraphQl(PRODUCT_REQUIREMENTS_QUERY, {
        variables: { sku: product.sku },
      })
        .then(({ data, errors } = {}) => {
          if (errors?.length) {
            throw new Error(errors[0]?.message);
          }
          return toRequirements(product.sku, data?.products?.items?.[0]);
        })
        // Unknown facts never show the wallets.
        .catch((error) => {
          console.warn(DIAGNOSTICS.PRODUCT_QUERY_FAILED, error);
          return { sku: product.sku, supported: false, virtual: false };
        })
        .then((result) => {
          requirements = result;
          requirementsRequest = null;
          return result;
        });
    }
    return requirementsRequest;
  }

  /**
   * Report the state of the shown product for the wallets.
   * @returns {'loading'|'available'|'unavailable'} Loading while the product or its facts
   *   are not known yet.
   */
  function getAvailability() {
    const product = getProduct();
    if (!product || requirements?.sku !== product.sku) {
      return 'loading';
    }
    if (!requirements.supported || product.inStock === false) {
      return 'unavailable';
    }
    const money = getWalletMoney();
    if (!money || money.amount <= 0) {
      return 'unavailable';
    }
    return 'available';
  }

  /**
   * Take a cart Drop-in result as the surface's cart.
   * @param {Object|null} cart Cart Drop-in model returned by the call.
   * @returns {void}
   * @throws {Error} When the call returned no cart.
   */
  function applyCart(cart) {
    if (!cart) {
      throw new Error(PRODUCT_MESSAGES.PRODUCT_NOT_ADDED);
    }
    state.cartData = cart;
    // The checkout Drop-in refetches the changed cart on its own (cart/updated): its
    // current data describes the cart before this write.
    cartVersion += 1;
  }

  /**
   * Remove cart items, logging a failure. The wallet amount then differs from the cart
   * total, and the core's total check stops the payment.
   * @param {Object[]} items Cart Drop-in items.
   * @returns {Promise<void>}
   */
  async function removeItems(items) {
    if (!items.length) {
      return;
    }
    try {
      applyCart(await cartApi.updateProductsFromCart(items.map((item) => ({
        uid: item.uid,
        quantity: PRODUCT_PAGE.REMOVE_QUANTITY,
      }))));
    } catch (error) {
      console.warn(DIAGNOSTICS.PRODUCT_REMOVE_FAILED, error);
    }
  }

  /**
   * Keep one item of the product with the selected quantity and remove the others, in one
   * update. Nothing is sent when the cart already looks so.
   * @param {Object} keptItem Item that holds the selection.
   * @param {Object[]} items Items of the product.
   * @param {number} quantity Selected quantity.
   * @returns {Promise<void>}
   */
  async function keepOnly(keptItem, items, quantity) {
    const changes = [
      ...(keptItem.quantity !== quantity ? [{ uid: keptItem.uid, quantity }] : []),
      ...items.filter((item) => item.uid !== keptItem.uid).map((item) => ({
        uid: item.uid,
        quantity: PRODUCT_PAGE.REMOVE_QUANTITY,
      })),
    ];
    if (changes.length) {
      applyCart(await cartApi.updateProductsFromCart(changes));
    }
  }

  /**
   * Put the selection in the cart in place of the product's items. An item with the
   * selected options keeps its line and gets the selected quantity, and the other items
   * of the product are removed, in one update. Otherwise the selection is added first,
   * and the product's items are changed only after the add succeeded, from what the add
   * did: when it made a new line, the earlier items are removed; when Commerce joined it
   * to an earlier line (that line's quantity grew), that line keeps the selection with the
   * selected quantity and the other earlier items are removed.
   * @param {Object} values Configuration values.
   * @returns {Promise<void>}
   */
  async function addOrReplace(values) {
    const quantity = getQuantity(values);
    const items = getProductItems();
    const sameItem = items.find((item) => hasSelectedOptions(item, values));
    if (sameItem) {
      await keepOnly(sameItem, items, quantity);
      return;
    }
    applyCart(await cartApi.addProductsToCart([{
      sku: values.sku,
      quantity,
      ...(values.optionsUIDs?.length ? { optionsUIDs: values.optionsUIDs } : {}),
      ...(values.enteredOptions?.length ? { enteredOptions: values.enteredOptions } : {}),
    }]));
    const quantityBefore = new Map(items.map((item) => [item.uid, item.quantity]));
    const joinedItem = getProductItems().find((item) => quantityBefore.has(item.uid)
      && item.quantity > quantityBefore.get(item.uid));
    if (joinedItem && !getProductItems().some((item) => !quantityBefore.has(item.uid))) {
      try {
        await keepOnly(joinedItem, getProductItems(), quantity);
      } catch (error) {
        // The wallet amount then differs from the cart total; the core's check stops it.
        console.warn(DIAGNOSTICS.PRODUCT_REMOVE_FAILED, error);
      }
      return;
    }
    await removeItems(items);
  }

  /**
   * Start putting the selection in the cart, right after a wallet click. The update runs
   * after the one of an earlier click and reads the selection and the cart only then, so
   * two quick clicks never add the product twice. The chained promise never rejects.
   * @returns {void}
   */
  function startCartUpdate() {
    pendingCartUpdate = (pendingCartUpdate || Promise.resolve())
      .then(() => addOrReplace(getValues()))
      .then(
        () => null,
        (error) => {
          console.warn(DIAGNOSTICS.PRODUCT_ADD_FAILED, error);
          return PRODUCT_MESSAGES.PRODUCT_NOT_ADDED;
        },
      );
  }

  /**
   * Wait for the checkout Drop-in's data of a cart.
   * @param {string} cartId Commerce cart ID.
   * @returns {Promise<boolean>} Whether the data arrived in time.
   */
  function waitForCheckoutData(cartId) {
    return new Promise((resolve) => {
      let timer = null;
      const waiter = (data) => {
        if (data?.id !== cartId) {
          return;
        }
        clearTimeout(timer);
        checkoutDataWaiters.delete(waiter);
        resolve(true);
      };
      checkoutDataWaiters.add(waiter);
      timer = setTimeout(() => {
        checkoutDataWaiters.delete(waiter);
        resolve(false);
      }, PRODUCT_PAGE.CHECKOUT_DATA_WAIT_MS);
    });
  }

  /**
   * Make sure the checkout Drop-in has the data of the cart as the product page left it. On
   * a first visit the cart is new, and the Drop-in started without it (see
   * requestMissingCheckoutData in core.js): it is asked for it. After the product page
   * changed a cart the Drop-in already had, the Drop-in refetches it on its own; its data
   * from before the change is not used.
   * @returns {Promise<boolean>} Whether the current checkout data of the cart is there.
   */
  async function ensureCheckoutData() {
    const cartId = state.cartData?.id;
    if (!cartId) {
      return false;
    }
    if (state.checkoutData?.id === cartId) {
      return checkoutVersion === cartVersion || waitForCheckoutData(cartId);
    }
    const arrived = waitForCheckoutData(cartId);
    Promise.resolve(checkoutApi.initializeCheckout(state.cartData)).catch((error) => {
      console.warn(DIAGNOSTICS.CHECKOUT_DATA_FAILED, error);
    });
    return arrived;
  }

  /**
   * Wait until the selection is in the cart and the cart's checkout data is loaded.
   * @returns {Promise<string|null>} Message for the shopper, or null when ready.
   */
  async function prepareCart() {
    if (!pendingCartUpdate) {
      startCartUpdate();
    }
    const cartError = await pendingCartUpdate;
    if (cartError) {
      return cartError;
    }
    return (await ensureCheckoutData()) ? null : PRODUCT_MESSAGES.CART_NOT_READY;
  }

  return {
    getAvailability,
    getWalletMoney,
    isSelectionInCart,
    isSelectionValid,
    isVirtualPurchase,
    loadRequirements,
    prepareCart,
    startCartUpdate,
  };
}
