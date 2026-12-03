/**
 * @file Entry point for the PaaS Magento Catalog Service GraphQL bridge.
 */

/** Drop-in tools */
import { FetchGraphQL } from '@dropins/tools/fetch-graphql.js';
import { getConfigValue } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import { CONFIG_KEYS } from './constants.js';
import {
  productSearchViaMagento,
  productsBySkuViaMagento,
  variantsViaMagento,
} from './magento-catalog-mappers.js';
import {
  installMagentoMediaUrlInterceptor,
  rewriteMediaUrl,
  withMediaProxy,
} from './magento-media-proxy.js';
import { CATALOG_CONSTANTS } from './magento-queries.js';
import {
  fetchWithMagentoCompat,
  isCatalogProductsBySkuQuery,
  isPersonalizationStoreConfigQuery,
  isRefineProductQuery,
  isVariantsQuery,
  personalizationStoreConfigStub,
} from './magento-schema-compat.js';

export { installMagentoMediaUrlInterceptor, rewriteMediaUrl };

/**
 * Detects when `commerce-endpoint` points to Magento core GraphQL
 * (no Catalog Service / Live Search).
 * @returns {boolean} True when the Magento catalog bridge should be enabled.
 */
export function shouldUseMagentoCatalogBridge() {
  const bridgeFlag = getConfigValue(CONFIG_KEYS.COMMERCE_CATALOG_BRIDGE);
  if (bridgeFlag === true) return true;
  if (bridgeFlag === false) return false;

  const endpoint = getConfigValue(CONFIG_KEYS.COMMERCE_ENDPOINT) || '';
  try {
    const { hostname } = new URL(endpoint);
    return !hostname.includes(CATALOG_CONSTANTS.CATALOG_SERVICE_HOST_FRAGMENT)
      && !hostname.includes(CATALOG_CONSTANTS.ADOBE_COMMERCE_API_HOST);
  } catch {
    return false;
  }
}

/**
 * Routes Catalog Service productSearch/products/variants calls through Magento core GraphQL.
 * Also patches PaaS schema gaps (CustomerGroup.uid, personalization StoreConfig)
 * and rewrites Magento media URLs through the local proxy on localhost.
 * @returns {void}
 */
export function installMagentoCatalogBridge() {
  if (FetchGraphQL.prototype.__magentoCatalogBridgeInstalled) return;

  const originalFetch = FetchGraphQL.prototype.fetchGraphQl;

  FetchGraphQL.prototype.fetchGraphQl = async function magentoCatalogBridgeFetch(query, options) {
    if (typeof query === 'string' && /\bproductSearch\s*\(/.test(query)) {
      return withMediaProxy(
        await productSearchViaMagento(originalFetch, this, options?.variables || {}),
      );
    }
    if (isPersonalizationStoreConfigQuery(query)) {
      return personalizationStoreConfigStub();
    }
    if (isVariantsQuery(query)) {
      return withMediaProxy(
        await variantsViaMagento(originalFetch, this, options?.variables || {}),
      );
    }
    if (isCatalogProductsBySkuQuery(query) || isRefineProductQuery(query)) {
      return withMediaProxy(
        await productsBySkuViaMagento(originalFetch, this, options?.variables || {}),
      );
    }
    return fetchWithMagentoCompat(originalFetch, this, query, options);
  };

  FetchGraphQL.prototype.__magentoCatalogBridgeInstalled = true;
}
