/**
 * @file Authentication drop-in initializer.
 */

/** Drop-in APIs and tools */
import { initialize, setEndpoint } from '@dropins/storefront-auth/api.js';
import { getConfigValue } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import { CONFIG_KEYS, PLACEHOLDER_PATHS } from '../constants.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.AUTH,
  getOptions: () => ({
    adobeCommerceOptimizer: getConfigValue(CONFIG_KEYS.ADOBE_COMMERCE_OPTIMIZER),
  }),
});
