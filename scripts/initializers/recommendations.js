/**
 * @file Product Recommendations drop-in initializer.
 */

/** Drop-in APIs */
import { initialize, setEndpoint } from '@dropins/storefront-recommendations/api.js';

/** Internal modules */
import { CS_FETCH_GRAPHQL } from '../commerce.js';
import { PLACEHOLDER_PATHS } from '../constants.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CS_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.RECOMMENDATIONS,
});
