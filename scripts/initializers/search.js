/**
 * @file Product Discovery (Search) drop-in initializer with store-view currency conversion.
 */

/** Drop-in APIs */
import { initialize, setEndpoint } from '@dropins/storefront-product-discovery/api.js';

/** Internal modules */
import { CS_FETCH_GRAPHQL } from '../commerce.js';
import { PLACEHOLDER_PATHS } from '../constants.js';
import { createPriceConverter, fetchCurrencyConfig } from '../currency.js';
import { getActiveStoreView } from '../store-utils.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CS_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.SEARCH,
  getOptions: async () => {
    const activeStoreView = getActiveStoreView();
    const currencyConfig = activeStoreView?.currency ? await fetchCurrencyConfig() : null;
    const models = activeStoreView?.currency ? {
      Product: {
        transformer: createPriceConverter(activeStoreView.currency, currencyConfig),
      },
    } : undefined;
    return { models };
  },
});
