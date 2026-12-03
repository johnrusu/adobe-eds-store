/**
 * @file Local development Magento media URL rewriter and DOM `src` interceptor.
 */

/** Internal modules */
import { DOM_TAGS, LOCAL_DEV } from './constants.js';
import { CATALOG_CONSTANTS } from './magento-queries.js';
import { getLocalProxyOrigin, isLocalDevHost, walkObjectTree } from './store-utils.js';

/**
 * Checks whether a URL points to Magento `/media/` that should be routed through the local proxy.
 * @param {string} url Candidate URL string.
 * @returns {boolean} True when the URL is an unproxied Magento media URL.
 */
export function isMagentoMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    if (!parsed.pathname.startsWith(LOCAL_DEV.MEDIA_PATH)) return false;
    // Already on local media proxy
    if (parsed.port === String(LOCAL_DEV.PROXY_PORT) && isLocalDevHost()) return false;
    return true;
  } catch {
    return url.includes(LOCAL_DEV.MEDIA_PATH);
  }
}

/**
 * Magento media is reachable from Node but often times out in the browser.
 * On localhost, routes `/media/*` through the local Magento proxy.
 * @param {string} url Raw media URL.
 * @returns {string} Rewritten or normalized media URL.
 */
export function rewriteMediaUrl(url) {
  if (!url || typeof url !== 'string') return url;

  let normalized = url;
  if (normalized.startsWith('//')) {
    const protocol = typeof window !== 'undefined' ? window.location.protocol : 'https:';
    normalized = `${protocol}${normalized}`;
  }

  const proxyOrigin = getLocalProxyOrigin();
  if (!proxyOrigin) {
    return normalized;
  }

  try {
    const parsed = new URL(normalized, proxyOrigin);
    if (!parsed.pathname.startsWith(LOCAL_DEV.MEDIA_PATH)) return normalized;
    // Drop optimizer query params Magento catalog media ignores.
    return `${proxyOrigin}${parsed.pathname}`;
  } catch {
    return normalized;
  }
}

/**
 * Last-resort rewrite for `<img>`/`<link>` tags so Magento media never hits the
 * slow upstream host directly in local browsers.
 * @returns {void}
 */
export function installMagentoMediaUrlInterceptor() {
  if (!isLocalDevHost() || window.__magentoMediaInterceptorInstalled) return;
  window.__magentoMediaInterceptorInstalled = true;

  const patchSrcAccessor = (proto) => {
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'src');
    if (!descriptor?.set || !descriptor?.get) return;
    Object.defineProperty(proto, 'src', {
      configurable: true,
      enumerable: descriptor.enumerable,
      get() {
        return descriptor.get.call(this);
      },
      set(value) {
        descriptor.set.call(this, isMagentoMediaUrl(value) ? rewriteMediaUrl(value) : value);
      },
    });
  };

  patchSrcAccessor(HTMLImageElement.prototype);
  patchSrcAccessor(HTMLLinkElement.prototype);

  // Rewrite any images already in the document (e.g. prerender / cached HTML).
  document.querySelectorAll(CATALOG_CONSTANTS.MEDIA_ELEMENT_SELECTOR).forEach((el) => {
    if (el.tagName === DOM_TAGS.IMG.toUpperCase() && isMagentoMediaUrl(el.getAttribute('src'))) {
      el.src = rewriteMediaUrl(el.getAttribute('src'));
    }
    if (el.tagName === DOM_TAGS.LINK.toUpperCase() && isMagentoMediaUrl(el.getAttribute('href'))) {
      el.href = rewriteMediaUrl(el.getAttribute('href'));
    }
  });
}

/**
 * Rewrites all `/media/` string values recursively within a GraphQL response tree.
 * @param {*} node Response data node.
 * @returns {void}
 */
export function rewriteMediaUrlsInTree(node) {
  walkObjectTree(node, (obj) => {
    Object.keys(obj).forEach((key) => {
      const value = obj[key];
      if (typeof value === 'string' && value.includes(LOCAL_DEV.MEDIA_PATH)) {
        obj[key] = rewriteMediaUrl(value);
      }
    });
  });
}

/**
 * Applies local media proxy rewriting to a GraphQL response object.
 * @param {object} response GraphQL response payload.
 * @returns {object} The response payload with rewritten media URLs.
 */
export function withMediaProxy(response) {
  if (response?.data) {
    rewriteMediaUrlsInTree(response.data);
  }
  return response;
}
