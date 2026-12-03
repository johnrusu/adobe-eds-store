/**
 * @file Account drop-in initializer.
 */

/** Drop-in APIs */
import { initialize, setEndpoint } from '@dropins/storefront-account/api.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import { PLACEHOLDER_PATHS } from '../constants.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.ACCOUNT,
});
