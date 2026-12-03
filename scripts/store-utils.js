/**
 * @file Shared store-view resolution, local development proxy helpers,
 * and recursive object traversal utilities.
 */

/** Drop-in tools */
import { getConfigValue } from '@dropins/tools/lib/aem/configs.js';

/** Internal modules */
import {
  CONFIG_KEYS,
  DEFAULT_STORE_VIEW,
  LOCAL_DEV,
  STORAGE_KEYS,
} from './constants.js';

/**
 * Checks whether the current browser location is a local development host.
 * @returns {boolean} True when running on localhost or 127.0.0.1.
 */
export function isLocalDevHost() {
  return typeof window !== 'undefined'
    && LOCAL_DEV.HOSTS.includes(window.location.hostname);
}

/**
 * Returns the origin URL of the local development GraphQL/media proxy, or null outside local dev.
 * @returns {string|null} Proxy origin (e.g. `http://localhost:3001`) or null.
 */
export function getLocalProxyOrigin() {
  if (!isLocalDevHost()) return null;
  return `${window.location.protocol}//${window.location.hostname}:${LOCAL_DEV.PROXY_PORT}`;
}

/**
 * Resolves the active store view code from localStorage, config, or the default fallback.
 * @param {boolean} [includeConfigFallback=true] Whether to fall back to configured default store.
 * @returns {string} Active store view code.
 */
export function getActiveStoreCode(includeConfigFallback = true) {
  const storedCode = window.localStorage.getItem(STORAGE_KEYS.STORE_VIEW);
  if (storedCode) return storedCode;
  if (includeConfigFallback) {
    return getConfigValue(CONFIG_KEYS.DEFAULT_STORE_HEADER) || DEFAULT_STORE_VIEW;
  }
  return DEFAULT_STORE_VIEW;
}

/**
 * Looks up the configured store view metadata entry for a store code.
 * @param {string} [storeCode] Store view code (defaults to the active store code).
 * @returns {object|undefined} Matching store view configuration entry, if any.
 */
export function getActiveStoreView(storeCode = getActiveStoreCode()) {
  const storeViews = getConfigValue(CONFIG_KEYS.STORE_VIEWS) || [];
  return storeViews.find(({ code }) => code === storeCode);
}

/**
 * Recursively traverses plain objects and arrays in depth-first order, invoking a visitor
 * callback on every non-null object node.
 * @param {*} node Root value to traverse.
 * @param {(obj: object) => void} visitor Callback executed for each non-array object node.
 * @returns {void}
 */
export function walkObjectTree(node, visitor) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => walkObjectTree(item, visitor));
    return;
  }
  visitor(node);
  Object.values(node).forEach((value) => walkObjectTree(value, visitor));
}
