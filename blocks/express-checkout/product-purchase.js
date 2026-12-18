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
 * A cart line a wallet click put the selection on. Cart items show neither who added them
 * nor their entered options, so the product page remembers both.
 * @typedef {Object} WalletLine
 * @property {string} uid Cart item UID.
 * @property {number} quantity Quantity the click left on the line. Another quantity means
 *   the shopper changed the line since: it is theirs then.
 * @property {string} selection Selected options of the click, see getSelectionKey.
 * @property {boolean} added Whether a wallet click added the line. False for a line the
 *   shopper had already added.
 */

/**
 * What a wallet click changes in the cart for a selection.
 * @typedef {Object} CartPlan
 * @property {Object|null} selectedItem Cart item that already holds the selected options.
 * @property {number} quantity Quantity the line of the selection gets.
 * @property {Object[]} replacedItems Items of earlier wallet clicks to remove.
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
 * Describe the lines of a cart, whatever their order: a later change of the cart gives
 * another text.
 * @param {Object} cart Cart Drop-in model.
 * @returns {string}
 */
function getCartContents(cart) {
  return JSON.stringify((cart.items || []).map(({ uid, quantity }) => `${uid}:${quantity}`).sort());
}

/**
 * Read the lines of wallet clicks kept for a cart in this browser session. They count only
 * while the cart is as the latest wallet click left it. Once the shopper changed the cart,
 * for example with Add to Cart, they chose to keep what is in it: every line is theirs.
 * @param {Object|null} cart Cart Drop-in model.
 * @returns {Object<string, WalletLine[]>} Lines by product SKU; none for another cart.
 */
function readWalletLines(cart) {
  try {
    const saved = JSON.parse(
      window.sessionStorage.getItem(PRODUCT_PAGE.WALLET_LINES_KEY) || 'null',
    );
    const isSameCart = Boolean(cart?.id)
      && saved?.cartId === cart.id
      && saved.contents === getCartContents(cart);
    return (isSameCart && saved.products) || {};
  } catch (error) {
    console.warn(DIAGNOSTICS.WALLET_LINES_FAILED, error);
    return {};
  }
}

/**
 * Keep the lines of wallet clicks of a cart for this browser session. When it fails, the
 * lines count as the shopper's, which are never removed.
 * @param {Object} cart Cart Drop-in model, as the wallet click left it.
 * @param {Object<string, WalletLine[]>} products Lines by product SKU.
 * @returns {void}
 */
function writeWalletLines(cart, products) {
  try {
    window.sessionStorage.setItem(
      PRODUCT_PAGE.WALLET_LINES_KEY,
      JSON.stringify({ cartId: cart.id, contents: getCartContents(cart), products }),
    );
  } catch (error) {
    console.warn(DIAGNOSTICS.WALLET_LINES_FAILED, error);
  }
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
 * cart's checkout data. A wallet click replaces only what an earlier wallet click added,
 * while the shopper has not changed the cart since; everything else stays.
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
  /**
   * @type {Object<string, WalletLine[]>|null} Wallet lines as they were when the running
   *   click started. Its own cart changes are not the shopper's.
   */
  let clickLines = null;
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
   * getCartPlan finds the line of an earlier click, and otherwise the selection is added.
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
   * Read the lines of wallet clicks of the surface's cart.
   * @returns {Object<string, WalletLine[]>} Lines by product SKU.
   */
  function getAllWalletLines() {
    return clickLines || readWalletLines(state.cartData);
  }

  /**
   * Read the lines of wallet clicks of the shown product that are still in the cart.
   * @returns {WalletLine[]}
   */
  function getWalletLines() {
    const items = getProductItems();
    if (!items.length) {
      return [];
    }
    return (getAllWalletLines()[getProduct().sku] || [])
      .filter((line) => items.some((item) => item.uid === line.uid));
  }

  /**
   * Check whether a wallet click added a cart item and the shopper left it as it was.
   * @param {Object} item Cart Drop-in item.
   * @param {WalletLine[]} lines Lines of wallet clicks.
   * @returns {boolean}
   */
  function isAddedByWallet(item, lines) {
    return lines.some((line) => line.added
      && line.uid === item.uid
      && line.quantity === item.quantity);
  }

  /**
   * Compute the quantity of a line that holds the selection: the selected quantity. A line
   * the shopper added is never lowered.
   * @param {number} selectedQuantity Quantity selected on the product page.
   * @param {number} currentQuantity Quantity of the line before the click.
   * @param {boolean} addedByWallet Whether a wallet click added the line.
   * @returns {number}
   */
  function getLineQuantity(selectedQuantity, currentQuantity, addedByWallet) {
    return addedByWallet ? selectedQuantity : Math.max(selectedQuantity, currentQuantity);
  }

  /**
   * Work out what a wallet click changes in the cart.
   * @param {Object|null} values Configuration values.
   * @returns {CartPlan}
   */
  function getCartPlan(values) {
    const items = getProductItems();
    const lines = getWalletLines();
    const selection = getSelectionKey(values);
    const selectedItem = items.find((item) => hasSelectedOptions(item, values))
      || items.find((item) => lines.some((line) => line.uid === item.uid
        && line.selection === selection))
      || null;
    const quantity = getQuantity(values);
    return {
      selectedItem,
      quantity: selectedItem
        ? getLineQuantity(quantity, selectedItem.quantity, isAddedByWallet(selectedItem, lines))
        : quantity,
      replacedItems: items
        .filter((item) => item !== selectedItem && isAddedByWallet(item, lines)),
    };
  }

  /**
   * Remember the line of a wallet click. Lines of earlier clicks that are still in the
   * cart, because removing them failed, are kept too, so the next click removes them.
   * @param {Object} clickedItem Item the click put the selection on, as it was found.
   * @param {Object|null} values Configuration values of the click.
   * @param {boolean} added Whether a wallet click added the line.
   * @returns {void}
   */
  function rememberWalletLine(clickedItem, values, added) {
    const items = getProductItems();
    const item = items.find(({ uid }) => uid === clickedItem.uid);
    if (!item) {
      return;
    }
    const lines = getWalletLines();
    writeWalletLines(state.cartData, {
      ...getAllWalletLines(),
      [getProduct().sku]: [
        {
          uid: item.uid, quantity: item.quantity, selection: getSelectionKey(values), added,
        },
        ...lines.filter((line) => line.uid !== item.uid
          && items.some((other) => other.uid === line.uid && isAddedByWallet(other, [line]))),
      ],
    });
  }

  /**
   * Check whether a wallet click would leave the cart as it is: it holds the selection, and
   * no other line of an earlier wallet click. The wallet then pays the cart as it is.
   * @param {Object|null} [values] Configuration values; the page's current ones by default.
   * @returns {boolean}
   */
  function isSelectionInCart(values = getValues()) {
    const { selectedItem, quantity, replacedItems } = getCartPlan(values);
    return Boolean(selectedItem)
      && selectedItem.quantity === quantity
      && !replacedItems.length;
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
   * total. Otherwise it is the cart total, minus the items the click replaces or changes,
   * plus the product's final price times the quantity of the changed or new line.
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
    const { selectedItem, quantity, replacedItems } = getCartPlan(values);
    const keepsLine = selectedItem?.quantity === quantity;
    const productAmount = keepsLine
      ? 0
      : toStripeMinorUnits(unitPrice * quantity, finalPrice.currency);
    const currency = String(finalPrice.currency).toLowerCase();
    if (!cartMoney) {
      return { amount: productAmount, currency };
    }
    // A price in another currency than the cart's cannot be added to the cart total.
    if (cartMoney.currency !== currency) {
      return null;
    }
    const changedItems = selectedItem && !keepsLine ? [selectedItem] : [];
    const replacedAmount = [...replacedItems, ...changedItems].reduce((sum, item) => {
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
   * Give one item its quantity and remove the replaced items, in one update. Nothing is
   * sent when the cart already looks so.
   * @param {Object} keptItem Item that holds the selection.
   * @param {number} quantity Quantity it gets.
   * @param {Object[]} replacedItems Items to remove.
   * @returns {Promise<void>}
   */
  async function updateItems(keptItem, quantity, replacedItems) {
    const changes = [
      ...(keptItem.quantity !== quantity ? [{ uid: keptItem.uid, quantity }] : []),
      ...replacedItems.map((item) => ({
        uid: item.uid,
        quantity: PRODUCT_PAGE.REMOVE_QUANTITY,
      })),
    ];
    if (changes.length) {
      applyCart(await cartApi.updateProductsFromCart(changes));
    }
  }

  /**
   * Put the selection in the cart in place of what an earlier wallet click added. The items
   * the shopper added stay, whatever their options. An item that already holds the selected
   * options keeps its line, and the replaced items are removed in the same update. Otherwise
   * the selection is added first, and the replaced items are removed only after the add
   * succeeded. When Commerce joined the selection to an earlier line (that line's quantity
   * grew), that line keeps the selection.
   * @param {Object} values Configuration values.
   * @returns {Promise<void>}
   */
  async function addOrReplace(values) {
    const earlierItems = getProductItems();
    const lines = getWalletLines();
    const { selectedItem, quantity, replacedItems } = getCartPlan(values);
    if (selectedItem) {
      await updateItems(selectedItem, quantity, replacedItems);
      rememberWalletLine(selectedItem, values, isAddedByWallet(selectedItem, lines));
      return;
    }
    applyCart(await cartApi.addProductsToCart([{
      sku: values.sku,
      quantity,
      ...(values.optionsUIDs?.length ? { optionsUIDs: values.optionsUIDs } : {}),
      ...(values.enteredOptions?.length ? { enteredOptions: values.enteredOptions } : {}),
    }]));
    const findEarlier = (item) => earlierItems.find(({ uid }) => uid === item.uid);
    const newItem = getProductItems().find((item) => !findEarlier(item));
    const joinedItem = newItem
      ? null
      : getProductItems().find((item) => item.quantity > findEarlier(item).quantity);
    if (joinedItem) {
      const earlierItem = findEarlier(joinedItem);
      const addedByWallet = isAddedByWallet(earlierItem, lines);
      try {
        await updateItems(
          joinedItem,
          getLineQuantity(quantity, earlierItem.quantity, addedByWallet),
          replacedItems.filter((item) => item.uid !== joinedItem.uid),
        );
      } catch (error) {
        // The wallet amount then differs from the cart total; the core's check stops it.
        console.warn(DIAGNOSTICS.PRODUCT_REMOVE_FAILED, error);
      }
      rememberWalletLine(joinedItem, values, addedByWallet);
      return;
    }
    await removeItems(replacedItems);
    if (newItem) {
      rememberWalletLine(newItem, values, true);
    }
  }

  /**
   * Run the cart update of a wallet click, see addOrReplace.
   * @returns {Promise<void>}
   */
  async function updateCartForClick() {
    clickLines = readWalletLines(state.cartData);
    try {
      await addOrReplace(getValues());
    } finally {
      clickLines = null;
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
      .then(updateCartForClick)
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
