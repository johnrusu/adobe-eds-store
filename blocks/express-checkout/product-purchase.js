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
 * What a wallet click changes in the cart for a selection.
 * @typedef {Object} CartPlan
 * @property {Object|null} selectedItem Cart item that already holds the selected options.
 * @property {number} quantity Quantity the line of the selection gets.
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
 * Identify the selected options, whatever their order. The quantity is not part of it.
 * @param {Object|null} values Configuration values.
 * @returns {string}
 */
function getSelectionKey(values) {
  const entered = (values?.enteredOptions || [])
    .map(({ uid, value }) => JSON.stringify([uid, value]));
  return JSON.stringify([[...(values?.optionsUIDs || [])].sort(), entered.sort()]);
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
 * wallet amount before it is in the cart, putting it in the cart, and the wait for that
 * cart's checkout data. A wallet click never removes a cart item and never lowers a
 * quantity: only the shopper does.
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
  /** @type {Promise<string|null>|null} Cart update of the latest wallet click. */
  let pendingCartUpdate = null;
  /**
   * @type {Map<string, string>} Cart item UID per selection (see getSelectionKey) of the
   *   wallet clicks on this page. Cart items do not list entered options, so this is how a
   *   selection with entered options is found again.
   */
  const clickedItems = new Map();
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
   * Find the cart items of the shown product, whatever their options.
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
   * are not listed on cart items, so a selection with entered options never matches here:
   * getCartPlan finds the item of an earlier click, and otherwise the selection is added.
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
   * Work out what a wallet click changes in the cart.
   * @param {Object|null} values Configuration values.
   * @returns {CartPlan}
   */
  function getCartPlan(values) {
    const items = getProductItems();
    const clickedUid = clickedItems.get(getSelectionKey(values));
    const selectedItem = items.find((item) => hasSelectedOptions(item, values))
      || items.find((item) => item.uid === clickedUid)
      || null;
    return {
      selectedItem,
      quantity: Math.max(getQuantity(values), selectedItem?.quantity || 0),
    };
  }

  /**
   * Check whether a wallet click would leave the cart as it is: it holds the selection, in
   * at least the selected quantity. The wallet then pays the cart as it is.
   * @param {Object|null} [values] Configuration values; the page's current ones by default.
   * @returns {boolean}
   */
  function isSelectionInCart(values = getValues()) {
    const { selectedItem, quantity } = getCartPlan(values);
    return selectedItem?.quantity === quantity;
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
   * Compute the wallet amount. When the click leaves the cart as it is, it is the cart
   * total. Otherwise it is the cart total plus the product's final price times the quantity
   * of the line, minus the current amount of a line whose quantity the click raises.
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
    const { selectedItem, quantity } = getCartPlan(values);
    const productAmount = toStripeMinorUnits(unitPrice * quantity, finalPrice.currency);
    const currency = String(finalPrice.currency).toLowerCase();
    if (!cartMoney) {
      return { amount: productAmount, currency };
    }
    // A price in another currency than the cart's cannot be added to the cart total.
    if (cartMoney.currency !== currency) {
      return null;
    }
    const row = selectedItem && getRowAmount(selectedItem);
    const currentAmount = row ? toStripeMinorUnits(row.value, row.currency) : 0;
    return {
      amount: cartMoney.amount - currentAmount + productAmount,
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
   * Set the quantity of a cart item. Nothing is sent when it already has it.
   * @param {Object} item Cart Drop-in item.
   * @param {number} quantity Quantity it gets.
   * @returns {Promise<void>}
   */
  async function setItemQuantity(item, quantity) {
    if (item.quantity !== quantity) {
      applyCart(await cartApi.updateProductsFromCart([{ uid: item.uid, quantity }]));
    }
  }

  /**
   * Put the selection in the cart. An item that already holds it is raised to the selected
   * quantity; otherwise the selection is added. When Commerce joined the added selection to
   * an earlier item (that item's quantity grew), the item gets the selected quantity, or
   * keeps its earlier one when that is higher. No item is removed.
   * @param {Object} values Configuration values.
   * @returns {Promise<void>}
   */
  async function putInCart(values) {
    const { selectedItem, quantity } = getCartPlan(values);
    if (selectedItem) {
      await setItemQuantity(selectedItem, quantity);
      return;
    }
    const earlierQuantities = new Map(getProductItems().map((item) => [item.uid, item.quantity]));
    applyCart(await cartApi.addProductsToCart([{
      sku: values.sku,
      quantity,
      ...(values.optionsUIDs?.length ? { optionsUIDs: values.optionsUIDs } : {}),
      ...(values.enteredOptions?.length ? { enteredOptions: values.enteredOptions } : {}),
    }]));
    const addedItem = getProductItems()
      .find((item) => item.quantity > (earlierQuantities.get(item.uid) || 0));
    if (!addedItem) {
      return;
    }
    clickedItems.set(getSelectionKey(values), addedItem.uid);
    const earlierQuantity = earlierQuantities.get(addedItem.uid);
    if (earlierQuantity) {
      try {
        await setItemQuantity(addedItem, Math.max(quantity, earlierQuantity));
      } catch (error) {
        // The wallet amount then differs from the cart total; the core's check stops it.
        console.warn(DIAGNOSTICS.PRODUCT_QUANTITY_FAILED, error);
      }
    }
  }

  /**
   * Start putting the selection in the cart, right after a wallet click. The update runs
   * after the one of an earlier click and reads the selection and the cart only then, so
   * two quick clicks never add the product twice. The chained promise never rejects.
   * @returns {void}
   */
  function startCartUpdate() {
    pendingCartUpdate = (pendingCartUpdate || Promise.resolve())
      .then(() => putInCart(getValues()))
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
