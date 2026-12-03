/**
 * @file Personalization drop-in initializer.
 */

/** Drop-in APIs */
import { initialize, setEndpoint } from '@dropins/storefront-personalization/api.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import { mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
});
