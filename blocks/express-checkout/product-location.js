import {
  EXPRESS_CHECKOUT_SURFACE,
  MESSAGES,
  PRODUCT_MESSAGES,
  PRODUCT_PAGE,
  PRODUCT_PAGE_ID_PREFIX,
  DIAGNOSTICS,
  STATUS,
} from './constants.js';
import { useModule } from './context.js';
import { createCartLocation } from './cart-location.js';
import { createProductPurchase } from './product-purchase.js';
import { createStripeApi, fetchInitParams } from './stripe-api.js';
import { releaseProductPage } from './page-claim.js';
import { getSelectedStoreView } from '../stripe-shared/stripe-helpers.js';

/**
 * Host settings of the product page surface, filled in when its block renders.
 * @typedef {Object} ProductSurfaceSettings
 * @property {string|null} [initParamsUrl] URL of the init-params action, from the
 *   storefront configuration: a product page may have no cart to read it from.
 * @property {(function(Object): (Promise<void>|void))|null} [onOrderPlaced] Shows the
 *   placed order, as on the cart surfaces.
 */

/**
 * Read the init-params response cached for a store view in this browser session. An entry
 * older than PRODUCT_PAGE.INIT_PARAMS_CACHE_TTL_MS, or without its save time, is not used.
 * @param {string} key Session storage key.
 * @returns {Object|null}
 */
function readCachedInitParams(key) {
  try {
    const cached = JSON.parse(window.sessionStorage.getItem(key) || 'null');
    const age = Date.now() - Number(cached?.savedAt);
    if (!cached?.initParams || !(age >= 0 && age < PRODUCT_PAGE.INIT_PARAMS_CACHE_TTL_MS)) {
      return null;
    }
    return cached.initParams;
  } catch (error) {
    console.warn(DIAGNOSTICS.INIT_PARAMS_CACHE_FAILED, error);
    return null;
  }
}

/**
 * Cache an init-params response for a store view in this browser session, with its save
 * time.
 * @param {string} key Session storage key.
 * @param {Object} initParams init-params response.
 * @returns {void}
 */
function writeCachedInitParams(key, initParams) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), initParams }));
  } catch (error) {
    console.warn(DIAGNOSTICS.INIT_PARAMS_CACHE_FAILED, error);
  }
}

/**
 * Remove the cached init-params response of a store view.
 * @param {string} key Session storage key.
 * @returns {void}
 */
function removeCachedInitParams(key) {
  try {
    window.sessionStorage.removeItem(key);
  } catch (error) {
    console.warn(DIAGNOSTICS.INIT_PARAMS_CACHE_FAILED, error);
  }
}

/**
 * Session storage key of the init-params response of the selected store view.
 * @returns {string}
 */
function getInitParamsCacheKey() {
  return `${PRODUCT_PAGE.INIT_PARAMS_CACHE_KEY_PREFIX}${getSelectedStoreView()}`;
}

/**
 * Add the store view code to the init-params URL.
 * @param {string} url init-params URL.
 * @param {string} storeCode Store view code.
 * @returns {string}
 */
function withStoreCode(url, storeCode) {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${PRODUCT_PAGE.STORE_CODE_PARAM}=${encodeURIComponent(storeCode)}`;
}

/**
 * Create the settings of the product page surface. The wallets show before the product is
 * in the cart: the click resolves at once with an estimated amount, and the product is
 * added in the background. Every later wallet event waits for that cart. Otherwise the
 * surface works as the cart surfaces: the wallet owns the addresses.
 * @param {Object} options Surface options.
 * @param {ProductSurfaceSettings} options.settings Host settings, read when used.
 * @returns {import('./context.js').ExpressCheckoutLocation}
 */
export function createProductLocation({ settings }) {
  const cartLocation = createCartLocation({
    idPrefix: PRODUCT_PAGE_ID_PREFIX,
    settings,
    surface: EXPRESS_CHECKOUT_SURFACE.PRODUCT,
  });
  const purchase = (ctx) => useModule(ctx, createProductPurchase);

  return Object.freeze({
    ...cartLocation,
    // The product page owns the page's wallets; it is never blocked by its own claim.
    isMountBlocked: undefined,
    // "Choose the product options" is a hint before any payment, not a failure.
    gateStatus: STATUS.NOTICE,

    /**
     * The wallets stay shut until the selection is complete.
     * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
     * @returns {boolean}
     */
    isGated: (ctx) => !purchase(ctx).isSelectionValid(),

    /**
     * Ask for the product options first, then check the phone as the cart surfaces do.
     * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
     * @param {Object} [event] Wallet confirm event.
     * @returns {Promise<string|null>}
     */
    async getValidationError(ctx, event) {
      if (!event && !purchase(ctx).isSelectionValid()) {
        return PRODUCT_MESSAGES.CHOOSE_OPTIONS;
      }
      return cartLocation.getValidationError(ctx, event);
    },

    isAvailable: (ctx) => purchase(ctx).getAvailability() === 'available',

    /**
     * Load init-params for the store view, reusing a response cached in this browser
     * session for up to PRODUCT_PAGE.INIT_PARAMS_CACHE_TTL_MS. A failure fails the mount
     * (see onMountFailed).
     * @param {import('./context.js').ExpressCheckoutContext} _ctx Surface context.
     * @returns {Promise<Object>}
     */
    async loadInitParams(_ctx) {
      const cacheKey = getInitParamsCacheKey();
      const cached = readCachedInitParams(cacheKey);
      if (cached) {
        return cached;
      }
      if (!settings.initParamsUrl) {
        throw new Error(MESSAGES.INIT_UNAVAILABLE);
      }
      const initParams = await fetchInitParams(
        withStoreCode(settings.initParamsUrl, getSelectedStoreView()),
      );
      writeCachedInitParams(cacheKey, initParams);
      return initParams;
    },

    /**
     * Stop after a failed mount: free the page for the cart surfaces for the rest of the
     * page view, and drop the cached init-params response, so the next page view loads a
     * fresh one.
     * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
     * @returns {void}
     */
    onMountFailed(ctx) {
      ctx.state.mountFailed = true;
      removeCachedInitParams(getInitParamsCacheKey());
      releaseProductPage();
    },

    /**
     * Show the wallets only when the merchant selected the product page and Stripe is
     * enabled for the store view. An init-params response without these fields, from an
     * App Builder version before the product page, shows none. A disabled product page
     * frees the page for the cart surfaces.
     * @param {Object} initParams init-params response.
     * @returns {boolean}
     */
    isEnabledByInitParams(initParams) {
      const locations = initParams?.expressCheckout?.locations;
      const enabled = initParams?.stripeEnabled === true
        && Array.isArray(locations)
        && locations.includes(EXPRESS_CHECKOUT_SURFACE.PRODUCT);
      if (!enabled) {
        releaseProductPage();
      }
      return enabled;
    },

    getWalletMoney: (ctx) => purchase(ctx).getWalletMoney(),
    isVirtualPurchase: (ctx) => purchase(ctx).isVirtualPurchase(),
    showsCartLineItems: (ctx) => purchase(ctx).isSelectionInCart(),
    onWalletOpened: (ctx) => purchase(ctx).startCartUpdate(),
    prepareWalletEvent: (ctx) => purchase(ctx).prepareCart(),

    /**
     * Wait for the cart, then check that it offers Stripe and read the payment-intent URL
     * from its Stripe method, as the cart surfaces do.
     * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
     * @returns {Promise<string|null>}
     */
    async prepareConfirmation(ctx) {
      const cartError = await purchase(ctx).prepareCart();
      if (cartError) {
        return cartError;
      }
      const { isStripeMethodOffered, parseRuntimeConfig } = useModule(ctx, createStripeApi);
      if (!isStripeMethodOffered()) {
        return PRODUCT_MESSAGES.STRIPE_NOT_OFFERED;
      }
      ctx.state.runtimeConfig = parseRuntimeConfig();
      return null;
    },
  });
}
