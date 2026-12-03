/**
 * @file Wishlist drop-in initializer.
 */

/** Drop-in APIs and tools */
import { initialize, setEndpoint } from '@dropins/storefront-wishlist/api.js';
import { getHeaders } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import { HEADER_SCOPES, PLACEHOLDER_PATHS } from '../constants.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.WISHLIST,
  getOptions: () => {
    const headers = getHeaders(HEADER_SCOPES.WISHLIST);
    return {
      isGuestWishlistEnabled: true,
      storeCode: headers.Store,
    };
  },
});
