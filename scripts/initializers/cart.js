/**
 * @file Cart drop-in initializer.
 */

/** Drop-in APIs */
import { initialize, refreshCart, setEndpoint } from '@dropins/storefront-cart/api.js';
import { events } from '@dropins/tools/event-bus.js';
import { getConfigValue } from '@dropins/tools/lib/aem/configs.js';
import { getCookie } from '@dropins/tools/lib.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import {
  CONFIG_KEYS, COOKIE_NAMES, EVENT_NAMES, PLACEHOLDER_PATHS,
} from '../constants.js';
import { clearOrderGiftWrap, createGiftWrapClearWatcher } from '../gift-wrap-clear.js';
import { getActiveStoreCode } from '../store-utils.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.CART,
});

// Commerce keeps taxing an order-level gift wrap removed through GraphQL: clear it through
// the Stripe App Builder action.
events.on(
  EVENT_NAMES.CART_DATA,
  createGiftWrapClearWatcher({
    clear: (cart) => clearOrderGiftWrap({
      actionUrl: getConfigValue(CONFIG_KEYS.STRIPE_GIFT_WRAP_CLEAR_URL),
      storeCode: getActiveStoreCode(),
      cart,
      customerToken: getCookie(COOKIE_NAMES.AUTH_USER_TOKEN) || null,
    }),
    refresh: refreshCart,
  }),
  { eager: true },
);
