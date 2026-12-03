/**
 * @file Payment Services drop-in initializer.
 */

/** Drop-in APIs and tools */
import * as paymentServicesApi from '@dropins/storefront-payment-services/api.js';
import { getHeaders } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import { getCommerceCoreEndpoint } from '../commerce.js';
import { HEADER_SCOPES, PLACEHOLDER_PATHS } from '../constants.js';
import { getUserTokenCookie, mountStandardDropin } from './index.js';

await mountStandardDropin({
  initialize: paymentServicesApi.initialize,
  placeholderPath: PLACEHOLDER_PATHS.PAYMENT_SERVICES,
  getOptions: () => {
    const headers = getHeaders(HEADER_SCOPES.PAYMENT_SERVICES);
    return {
      apiUrl: getCommerceCoreEndpoint(),
      getCustomerToken: getUserTokenCookie,
      storeViewCode: headers.Store,
    };
  },
});
