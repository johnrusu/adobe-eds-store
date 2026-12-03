/**
 * @file Delayed analytics initialization (Adobe Client Data Layer and Commerce events).
 */

/** Drop-in tools */
import { getConfigValue } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import { getConsent } from './commerce.js';
import {
  ANALYTICS_CONFIG_KEYS,
  ANALYTICS_CONSTANTS,
  CONFIG_KEYS,
  EVENT_NAMES,
} from './constants.js';
import { getUserTokenCookie } from './initializers/index.js';

/**
 * Initializes Adobe Commerce analytics contexts in the data layer and loads
 * the Commerce events SDK and collector when configured and consented.
 * @returns {Promise<void>}
 */
async function initAnalytics() {
  try {
    // Load Commerce events SDK and collector
    // only if "analytics" has been added to the config.
    const analyticsConfig = getConfigValue(CONFIG_KEYS.ANALYTICS);

    if (analyticsConfig && getConsent(ANALYTICS_CONSTANTS.CONSENT_TOPIC)) {
      const aepImsOrgId = analyticsConfig[ANALYTICS_CONFIG_KEYS.AEP_IMS_ORG_ID];
      const aepDatastreamId = analyticsConfig[ANALYTICS_CONFIG_KEYS.AEP_DATASTREAM_ID];
      const locale = analyticsConfig[ANALYTICS_CONFIG_KEYS.LOCALE];

      window.adobeDataLayer.push(
        {
          storefrontInstanceContext: {
            baseCurrencyCode: analyticsConfig[ANALYTICS_CONFIG_KEYS.BASE_CURRENCY_CODE],
            environment: analyticsConfig[ANALYTICS_CONFIG_KEYS.ENVIRONMENT],
            environmentId: analyticsConfig[ANALYTICS_CONFIG_KEYS.ENVIRONMENT_ID],
            storeCode: analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_CODE],
            storefrontTemplate: ANALYTICS_CONSTANTS.STOREFRONT_TEMPLATE,
            storeId: parseInt(analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_ID], 10),
            storeName: analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_NAME],
            storeUrl: analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_URL],
            storeViewCode: analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_VIEW_CODE],
            storeViewCurrencyCode: analyticsConfig[ANALYTICS_CONFIG_KEYS.BASE_CURRENCY_CODE],
            storeViewId: parseInt(analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_VIEW_ID], 10),
            storeViewName: analyticsConfig[ANALYTICS_CONFIG_KEYS.STORE_VIEW_NAME],
            websiteCode: analyticsConfig[ANALYTICS_CONFIG_KEYS.WEBSITE_CODE],
            websiteId: parseInt(analyticsConfig[ANALYTICS_CONFIG_KEYS.WEBSITE_ID], 10),
            websiteName: analyticsConfig[ANALYTICS_CONFIG_KEYS.WEBSITE_NAME],
            // applicable for ACO storefronts
            viewId: analyticsConfig[ANALYTICS_CONFIG_KEYS.VIEW_ID],
            // setting locale if defined, applicable for ACO storefronts
            ...(locale && { locale }),
          },
        },
        {
          eventForwardingContext: {
            commerce: true,
            aep: !!(aepImsOrgId && aepDatastreamId),
          },
        },
        {
          shopperContext: {
            shopperId: getUserTokenCookie()
              ? ANALYTICS_CONSTANTS.SHOPPER_LOGGED_IN
              : ANALYTICS_CONSTANTS.SHOPPER_GUEST,
          },
        },
        {
          aepContext: {
            imsOrgId: aepImsOrgId,
            datastreamId: aepDatastreamId,
          },
        },
      );

      // Load events SDK and collector
      import('./commerce-events-sdk.js');
      import('./commerce-events-collector.js');
    }
  } catch (error) {
    console.warn('Error initializing analytics', error);
  }
}

if (document.prerendering) {
  document.addEventListener(EVENT_NAMES.PRERENDERING_CHANGE, initAnalytics, { once: true });
} else {
  initAnalytics();
}

// add delayed functionality here
