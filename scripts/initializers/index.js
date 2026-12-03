/**
 * @file Global Commerce drop-in bootstrapper, shared initializer helpers,
 * and store-view cart migration utilities.
 */

/** Drop-in tools */
import { events } from '@dropins/tools/event-bus.js';
import { FetchGraphQL } from '@dropins/tools/fetch-graphql.js';
import { initializers } from '@dropins/tools/initializer.js';
import { getCookie } from '@dropins/tools/lib.js';
import { isAemAssetsEnabled } from '@dropins/tools/lib/aem/assets.js';
import { getConfigValue, getRootPath } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import {
  CORE_FETCH_GRAPHQL,
  CS_FETCH_GRAPHQL,
  fetchPlaceholders,
  getCommerceCoreEndpoint,
} from '../commerce.js';
import {
  CONFIG_KEYS,
  COOKIE_NAMES,
  EVENT_NAMES,
  HTTP_HEADERS,
  IMAGE_PARAM_KEYS,
  PLACEHOLDER_PATHS,
  STORAGE_KEYS,
} from '../constants.js';
import { getActiveStoreCode, getActiveStoreView } from '../store-utils.js';

/**
 * GraphQL mutation to create a guest cart for a target store view.
 * @type {string}
 */
const CREATE_GUEST_CART = `mutation CreateStoreCart {
  createGuestCart {
    cart {
      id
    }
  }
}`;

/**
 * GraphQL mutation to assign the authenticated customer to a guest cart.
 * @type {string}
 */
const ASSIGN_CUSTOMER_CART = `mutation AssignCustomerCart($cartId: String!) {
  assignCustomerToGuestCart(cart_id: $cartId) {
    id
  }
}`;

/**
 * Returns the configured website root path or `'/'`.
 * @returns {string} Root website path.
 */
const getWebsitePath = () => getRootPath() || '/';

/**
 * Expires a browser cookie on the root path.
 * @param {string} name Cookie name to clear.
 * @returns {void}
 */
const clearCookie = (name) => {
  document.cookie = `${name}=; path=/; Max-Age=0`;
};

/**
 * Clears cached cart cookies, session storage, and local storage entries.
 * @returns {void}
 */
const clearCartState = () => {
  clearCookie(COOKIE_NAMES.CART_ID);
  sessionStorage.removeItem(STORAGE_KEYS.CART_ID_SESSION);
  sessionStorage.removeItem(STORAGE_KEYS.CART_DATA);
  sessionStorage.removeItem(STORAGE_KEYS.SHIPPING_DATA);
  localStorage.removeItem(STORAGE_KEYS.CART_AUTHENTICATED);
};

/**
 * Reads the currency code from the cached cart data in session storage.
 * @returns {string|null|undefined} ISO currency code if present, otherwise null/undefined.
 */
const getCachedCartCurrency = () => {
  try {
    const cartData = JSON.parse(sessionStorage.getItem(STORAGE_KEYS.CART_DATA));
    return cartData?.total?.includingTax?.currency
      || cartData?.subtotal?.includingTax?.currency
      || cartData?.subtotal?.excludingTax?.currency;
  } catch {
    return null;
  }
};

/**
 * Creates a fresh guest cart in the target store view and assigns the authenticated customer to it.
 * @param {string} storeCode Target Commerce store view code.
 * @returns {Promise<void>}
 * @throws {Error} When creating or assigning the store cart fails.
 */
async function migrateCustomerCartToStore(storeCode) {
  const guestFetchGraphQL = new FetchGraphQL();
  guestFetchGraphQL.setEndpoint(getCommerceCoreEndpoint());
  guestFetchGraphQL.setFetchGraphQlHeader(HTTP_HEADERS.STORE, storeCode);

  const guestResponse = await guestFetchGraphQL.fetchGraphQl(CREATE_GUEST_CART);
  const guestCartId = guestResponse?.data?.createGuestCart?.cart?.id;
  if (!guestCartId || guestResponse?.errors?.length) {
    throw new Error(guestResponse?.errors?.[0]?.message || 'Unable to create store cart.');
  }

  const assignResponse = await CORE_FETCH_GRAPHQL.fetchGraphQl(ASSIGN_CUSTOMER_CART, {
    variables: { cartId: guestCartId },
  });
  if (!assignResponse?.data?.assignCustomerToGuestCart || assignResponse?.errors?.length) {
    throw new Error(assignResponse?.errors?.[0]?.message || 'Unable to migrate customer cart.');
  }
}

/**
 * Reads the authenticated customer token cookie.
 * @returns {string|undefined} Auth token string if present.
 */
export const getUserTokenCookie = () => getCookie(COOKIE_NAMES.AUTH_USER_TOKEN);

/**
 * Applies or removes the `Authorization` header on the core GraphQL client.
 * @param {boolean} state Whether the user is authenticated.
 * @returns {void}
 */
const setAuthHeaders = (state) => {
  if (state) {
    const token = getUserTokenCookie();
    CORE_FETCH_GRAPHQL.setFetchGraphQlHeader(HTTP_HEADERS.AUTHORIZATION, `Bearer ${token}`);
  } else {
    CORE_FETCH_GRAPHQL.removeFetchGraphQlHeader(HTTP_HEADERS.AUTHORIZATION);
  }
};

/**
 * Sets the `Magento-Customer-Group` header on the Catalog Service GraphQL client.
 * @param {string} customerGroupId Customer group UID.
 * @returns {void}
 */
const setCustomerGroupHeader = (customerGroupId) => {
  CS_FETCH_GRAPHQL.setFetchGraphQlHeader(HTTP_HEADERS.MAGENTO_CUSTOMER_GROUP, customerGroupId);
};

/**
 * Sets or removes the `AC-Price-Book-ID` header for Adobe Commerce Optimizer.
 * @param {{ priceBookId?: string }|null|undefined} adobeCommerceOptimizer Optimizer payload.
 * @returns {void}
 */
const setAdobeCommerceOptimizerHeader = (adobeCommerceOptimizer) => {
  if (adobeCommerceOptimizer?.priceBookId) {
    CS_FETCH_GRAPHQL.setFetchGraphQlHeader(
      HTTP_HEADERS.AC_PRICE_BOOK_ID,
      adobeCommerceOptimizer.priceBookId,
    );
  } else {
    CS_FETCH_GRAPHQL.removeFetchGraphQlHeader(HTTP_HEADERS.AC_PRICE_BOOK_ID);
  }
};

/**
 * Persists or clears the active cart ID in session storage when cart data updates.
 * @param {{ id?: string }|null|undefined} data Cart data payload.
 * @returns {void}
 */
const persistCartDataInSession = (data) => {
  if (data?.id) {
    sessionStorage.setItem(STORAGE_KEYS.CART_ID_SESSION, data.id);
  } else {
    sessionStorage.removeItem(STORAGE_KEYS.CART_ID_SESSION);
  }
};

/**
 * Configures drop-in image parameter key mappers for AEM Assets or standard Magento media.
 * @returns {void}
 */
const setupAemAssetsImageParams = () => {
  /**
   * Coerces a numeric dimension to a positive integer fallback of at least 1.
   * @param {number|string} value Raw image dimension.
   * @returns {number} Positive integer dimension.
   */
  const positiveInteger = (value) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : 1;
  };

  if (isAemAssetsEnabled()) {
    // Convert decimal values to integers for AEM Assets compatibility
    initializers.setImageParamKeys({
      width: (value) => [IMAGE_PARAM_KEYS.WIDTH, positiveInteger(value)],
      height: (value) => [IMAGE_PARAM_KEYS.HEIGHT, positiveInteger(value)],
      quality: IMAGE_PARAM_KEYS.QUALITY,
      auto: IMAGE_PARAM_KEYS.AUTO,
      crop: IMAGE_PARAM_KEYS.CROP,
      fit: IMAGE_PARAM_KEYS.FIT,
    });
    return;
  }

  // Magento catalog media ignores these params; normalize non-finite values so
  // we do not append height=NaN to product image URLs. Image parameter mappers
  // must always return a [key, value] tuple; returning undefined crashes the
  // drop-in Image component before it can render.
  initializers.setImageParamKeys({
    width: (value) => [IMAGE_PARAM_KEYS.WIDTH, positiveInteger(value)],
    height: (value) => [IMAGE_PARAM_KEYS.HEIGHT, positiveInteger(value)],
  });
};

/**
 * Fetches placeholders from the given path and wraps them in a drop-in `langDefinitions` object.
 * @param {string} placeholderPath Relative placeholder JSON path.
 * @returns {Promise<{ default: Record<string, string> }>} Drop-in language definitions object.
 */
export async function createLangDefinitions(placeholderPath) {
  const labels = await fetchPlaceholders(placeholderPath);
  return {
    default: {
      ...labels,
    },
  };
}

/**
 * Initializes global Commerce drop-in state, auth/cart listeners, placeholders,
 * and core drop-in modules.
 * @returns {Promise<void>}
 */
export default async function initializeDropins() {
  const init = async () => {
    const selectedStoreView = getActiveStoreCode(false);
    const cartStoreView = localStorage.getItem(STORAGE_KEYS.CART_STORE_VIEW);
    const selectedCurrency = getActiveStoreView(selectedStoreView)?.currency;
    const cachedCartCurrency = getCachedCartCurrency();
    const isCurrencyMismatch = Boolean(
      cachedCartCurrency
      && selectedCurrency
      && cachedCartCurrency !== selectedCurrency,
    );
    const isStoreChange = cartStoreView !== selectedStoreView || isCurrencyMismatch;
    const token = getUserTokenCookie();

    // A cart belongs to the store view and currency in which it was created.
    // Never reuse a cart after the selected Commerce store changes.
    if (isStoreChange) {
      clearCartState();
    }

    // The customer token exists independently from the cart-authenticated flag.
    setAuthHeaders(!!token);

    if (isStoreChange && token) {
      try {
        await migrateCustomerCartToStore(selectedStoreView);
      } catch (error) {
        localStorage.removeItem(STORAGE_KEYS.CART_STORE_VIEW);
        console.error('Unable to migrate the customer cart to the selected store.', error);
        throw error;
      }
    }
    localStorage.setItem(STORAGE_KEYS.CART_STORE_VIEW, selectedStoreView);

    // Set Customer-Group-ID header
    if (getConfigValue(CONFIG_KEYS.ADOBE_COMMERCE_OPTIMIZER)) {
      events.on(EVENT_NAMES.AUTH_ACO, setAdobeCommerceOptimizerHeader, { eager: true });
    } else {
      events.on(EVENT_NAMES.AUTH_GROUP_UID, setCustomerGroupHeader, { eager: true });
    }

    // Clear cart state when switching between websites to avoid stale cart IDs
    // and authentication state from a different website causing errors.
    const storedWebsitePath = getCookie(COOKIE_NAMES.WEBSITE_PATH);
    const currentWebsitePath = getWebsitePath();
    if (storedWebsitePath && storedWebsitePath !== currentWebsitePath) {
      clearCartState();
    }
    document.cookie = `${COOKIE_NAMES.WEBSITE_PATH}=${currentWebsitePath}; path=/`;

    // Set auth headers on authenticated event
    events.on(EVENT_NAMES.AUTHENTICATED, setAuthHeaders, { eager: true });

    // Cache cart data in session storage
    events.on(EVENT_NAMES.CART_DATA, persistCartDataInSession, { eager: true });

    // on page load, check if user is authenticated
    // Event Bus Logger
    events.enableLogger(true);

    // Set up AEM Assets image parameter conversion
    setupAemAssetsImageParams();

    // Fetch global placeholders
    await fetchPlaceholders(PLACEHOLDER_PATHS.GLOBAL);

    // Initialize Global Drop-ins
    await import('./auth.js');

    await import('./personalization.js');

    import('./cart.js');

    events.on(EVENT_NAMES.AEM_LCP, async () => {
      // Recaptcha
      await import('@dropins/tools/recaptcha.js').then((recaptcha) => {
        recaptcha.setEndpoint(CORE_FETCH_GRAPHQL);
        recaptcha.enableLogger(true);
        return recaptcha.setConfig();
      });
    }, { eager: true });
  };

  // re-initialize on prerendering changes
  document.addEventListener(EVENT_NAMES.PRERENDERING_CHANGE, initializeDropins, { once: true });

  return init();
}

/**
 * Wraps a drop-in initialization callback so it runs once per lifecycle and re-runs
 * when a prerendered page activates.
 * @param {() => Promise<*>} cb Async drop-in initializer callback.
 * @returns {(force?: boolean) => Promise<void>} Idempotent initializer runner.
 */
export function initializeDropin(cb) {
  let initialized = false;

  const init = async (force = false) => {
    // prevent re-initialization
    if (initialized && !force) return;
    // initialize drop-in
    await cb();
    initialized = true;
  };

  // re-initialize on prerendering changes
  document.addEventListener(EVENT_NAMES.PRERENDERING_CHANGE, () => init(true), { once: true });

  return init;
}

/**
 * Standard helper to configure a drop-in endpoint, load its placeholders, and mount it
 * via `initializeDropin`.
 * @param {object} config Drop-in mount configuration.
 * @param {Function} config.initialize Drop-in `initialize` function.
 * @param {Function} [config.setEndpoint] Optional drop-in `setEndpoint` function.
 * @param {object} [config.endpoint] GraphQL client instance passed to `setEndpoint`.
 * @param {string} [config.placeholderPath] Optional placeholder JSON path for `langDefinitions`.
 * @param {() => (object|Promise<object>)} [config.getOptions] Optional extra options factory.
 * @returns {Promise<void>}
 */
export async function mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint,
  placeholderPath,
  getOptions,
}) {
  await initializeDropin(async () => {
    if (setEndpoint && endpoint) {
      setEndpoint(endpoint);
    }

    const langDefinitions = placeholderPath
      ? await createLangDefinitions(placeholderPath)
      : undefined;
    const extraOptions = getOptions ? await getOptions() : {};

    return initializers.mountImmediately(initialize, {
      ...(langDefinitions ? { langDefinitions } : {}),
      ...extraOptions,
    });
  })();
}
