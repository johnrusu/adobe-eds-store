/**
 * @file PaaS Magento GraphQL schema compatibility query rewriters and response normalizers.
 */

/** Internal modules */
import { MAGENTO_COMPAT_FIELDS } from './constants.js';
import { withMediaProxy } from './magento-media-proxy.js';
import { walkObjectTree } from './store-utils.js';

/**
 * Checks whether a GraphQL query is a Catalog Service `products(skus:)` query.
 * @param {string} query GraphQL query string.
 * @returns {boolean} True if matched.
 */
export function isCatalogProductsBySkuQuery(query) {
  return typeof query === 'string'
    && /\bproducts\s*\(\s*skus\s*:/.test(query);
}

/**
 * Checks whether a GraphQL query is a Catalog Service `refineProduct` query.
 * @param {string} query GraphQL query string.
 * @returns {boolean} True if matched.
 */
export function isRefineProductQuery(query) {
  return typeof query === 'string' && /\brefineProduct\s*\(/.test(query);
}

/**
 * Checks whether a GraphQL query is a Catalog Service `variants(sku:)` query.
 * @param {string} query GraphQL query string.
 * @returns {boolean} True if matched.
 */
export function isVariantsQuery(query) {
  return typeof query === 'string' && /\bvariants\s*\(\s*sku\s*:/.test(query);
}

/**
 * Checks whether a GraphQL query requests Adobe Personalization `storeConfig` fields.
 * @param {string} query GraphQL query string.
 * @returns {boolean} True if matched.
 */
export function isPersonalizationStoreConfigQuery(query) {
  return typeof query === 'string' && query.includes('share_active_segments');
}

/**
 * Adobe Personalization expects StoreConfig fields that PaaS Magento does not expose.
 * Return disabled defaults so the drop-in does not throw.
 * @returns {object} Stubbed `storeConfig` GraphQL response.
 */
export function personalizationStoreConfigStub() {
  return {
    data: {
      storeConfig: {
        share_active_segments: false,
        graphql_share_customer_group: false,
        share_applied_cart_rule: false,
        customer_access_token_lifetime: 1,
      },
    },
  };
}

/**
 * Auth drop-ins query `CustomerGroup.uid` (ACCS). PaaS Magento only exposes `name`.
 * Rewrites the selection set so sign-in can complete.
 * @param {string} query GraphQL query string.
 * @returns {{query: string, mapGroupUid: boolean}} Rewritten query and mapping flag.
 */
export function rewriteCustomerGroupUidQuery(query) {
  if (typeof query !== 'string' || !/\bgroup\s*\{\s*uid\s*\}/.test(query)) {
    return { query, mapGroupUid: false };
  }
  return {
    query: query.replace(/\bgroup\s*\{\s*uid\s*\}/g, 'group { name }'),
    mapGroupUid: true,
  };
}

/**
 * Newer account drop-ins query `CustomerAddress.uid`, while older PaaS Magento
 * schemas expose only `CustomerAddress.id`. Aliases `id` as `uid` for affected operations.
 * @param {string} query GraphQL query string.
 * @returns {string} Rewritten or original query string.
 */
export function rewriteCustomerAddressUidQuery(query) {
  if (
    typeof query !== 'string'
    || !/\b(?:GET_CUSTOMER_ADDRESS|CREATE_CUSTOMER_ADDRESS)\b/.test(query)
    || !/\buid\b/.test(query)
  ) {
    return query;
  }

  return query.replace(/\buid\b/g, 'uid: id');
}

/**
 * Backfills `group.uid` from `group.name` across a GraphQL response tree for PaaS compatibility.
 * @param {*} node Response data node.
 * @returns {void}
 */
export function mapCustomerGroupNameToUid(node) {
  walkObjectTree(node, (obj) => {
    if (
      obj.group
      && typeof obj.group === 'object'
      && obj.group.name !== undefined
      && obj.group.uid === undefined
    ) {
      obj.group.uid = obj.group.name || '';
    }
  });
}

/**
 * Checks whether a substring at `[index, index + length)` is surrounded by non-word boundaries.
 * @param {string} source Source query string.
 * @param {number} index Start index of the candidate match.
 * @param {number} length Length of the candidate match.
 * @returns {boolean} True when both sides are word boundaries.
 */
function isWordBoundaryMatch(source, index, length) {
  const before = index === 0 ? '' : source[index - 1];
  const after = source[index + length] || '';
  const isBoundaryBefore = index === 0 || !/\w/.test(before);
  const isBoundaryAfter = !/\w/.test(after);
  return isBoundaryBefore && isBoundaryAfter;
}

/**
 * Finds the start index of a GraphQL selection set for `fieldName` (followed by `{`).
 * @param {string} query GraphQL query string.
 * @param {string} fieldName Field name to locate.
 * @param {number} [fromIndex=0] Character offset to start searching from.
 * @returns {number} Matching index or `-1` if not found.
 */
function findFieldSelectionStart(query, fieldName, fromIndex = 0) {
  let searchFrom = fromIndex;

  while (searchFrom < query.length) {
    const idx = query.indexOf(fieldName, searchFrom);
    if (idx === -1) return -1;

    const afterPos = idx + fieldName.length;
    if (isWordBoundaryMatch(query, idx, fieldName.length)) {
      // Allow whitespace between the field name and "{"
      let cursor = afterPos;
      while (cursor < query.length && /\s/.test(query[cursor])) cursor += 1;
      if (query[cursor] === '{') return idx;
    }

    searchFrom = afterPos;
  }

  return -1;
}

/**
 * Removes all selection sets matching `fieldName { ... }` from a GraphQL query string.
 * @param {string} query GraphQL query string.
 * @param {string} fieldName Field name whose selection set should be removed.
 * @returns {string} Patched query string.
 */
function stripSelectionSet(query, fieldName) {
  let result = query;
  let fieldStart = findFieldSelectionStart(result, fieldName);

  while (fieldStart !== -1) {
    let braceStart = fieldStart + fieldName.length;
    while (braceStart < result.length && result[braceStart] !== '{') braceStart += 1;

    let depth = 0;
    let end = braceStart;
    for (; end < result.length; end += 1) {
      if (result[end] === '{') depth += 1;
      else if (result[end] === '}') {
        depth -= 1;
        if (depth === 0) {
          end += 1;
          break;
        }
      }
    }

    result = `${result.slice(0, fieldStart)}${result.slice(end)}`;
    fieldStart = findFieldSelectionStart(result, fieldName);
  }

  return result;
}

/**
 * Removes all standalone scalar occurrences of `fieldName` from a GraphQL query string.
 * @param {string} query GraphQL query string.
 * @param {string} fieldName Scalar field name to strip.
 * @returns {string} Patched query string.
 */
function stripScalarField(query, fieldName) {
  let result = query;
  let idx = result.indexOf(fieldName);

  while (idx !== -1) {
    const afterPos = idx + fieldName.length;
    if (isWordBoundaryMatch(result, idx, fieldName.length)) {
      let end = afterPos;
      while (end < result.length && /\s/.test(result[end])) end += 1;
      result = `${result.slice(0, idx)}${result.slice(end)}`;
      idx = result.indexOf(fieldName, idx);
    } else {
      idx = result.indexOf(fieldName, afterPos);
    }
  }

  return result;
}

/**
 * Strips PaaS-unsupported order scalar and selection fields from a GraphQL query.
 * @param {string} query GraphQL query document.
 * @returns {{query: string, patched: boolean}} Rewritten query and whether any edits were applied.
 */
export function stripUnsupportedOrderFields(query) {
  if (typeof query !== 'string') {
    return { query, patched: false };
  }

  const needsPatch = MAGENTO_COMPAT_FIELDS.UNSUPPORTED_ORDER_SCALARS
    .some((field) => query.includes(field))
    || MAGENTO_COMPAT_FIELDS.UNSUPPORTED_ORDER_SELECTIONS
      .some((field) => query.includes(field));

  if (!needsPatch) {
    return { query, patched: false };
  }

  let nextQuery = query;
  MAGENTO_COMPAT_FIELDS.UNSUPPORTED_ORDER_SCALARS.forEach((field) => {
    nextQuery = stripScalarField(nextQuery, field);
  });
  MAGENTO_COMPAT_FIELDS.UNSUPPORTED_ORDER_SELECTIONS.forEach((field) => {
    nextQuery = stripSelectionSet(nextQuery, field);
  });

  return { query: nextQuery, patched: true };
}

/**
 * Populates safe defaults for stripped order fields on PaaS GraphQL order responses.
 * @param {*} node Response data node.
 * @returns {void}
 */
export function fillUnsupportedOrderFields(node) {
  walkObjectTree(node, (obj) => {
    // CustomerOrder-shaped objects
    if (
      Object.prototype.hasOwnProperty.call(obj, 'is_virtual')
      && Object.prototype.hasOwnProperty.call(obj, 'status')
      && obj.admin_assisted_order === undefined
    ) {
      obj.admin_assisted_order = false;
    }

    // OrderTotal-shaped objects
    if (obj.grand_total && obj.grand_total_excl_tax === undefined) {
      obj.grand_total_excl_tax = obj.grand_total;
    }
  });
}

/**
 * Magento can round `selected_shipping_method.amount` while leaving the matching
 * `available_shipping_methods` amount unrounded. The checkout drop-in includes
 * amount in its equality check, so that mismatch causes it to submit the same
 * shipping method after every checkout update.
 * @param {*} node Response data node.
 * @returns {void}
 */
export function normalizeSelectedShippingMethodAmount(node) {
  walkObjectTree(node, (obj) => {
    const availableMethods = obj.available_shipping_methods;
    const selectedMethod = obj.selected_shipping_method;
    if (Array.isArray(availableMethods) && selectedMethod) {
      const matchingMethod = availableMethods.find((method) => (
        method.carrier_code === selectedMethod.carrier_code
        && method.method_code === selectedMethod.method_code
      ));

      if (matchingMethod?.amount && selectedMethod.amount) {
        selectedMethod.amount.value = matchingMethod.amount.value;
      }
    }
  });
}

/**
 * Executes a GraphQL request with PaaS compatibility query rewrites and response normalization.
 * @param {Function} originalFetch Original `FetchGraphQL.prototype.fetchGraphQl` method.
 * @param {object} instance `FetchGraphQL` instance.
 * @param {string} query GraphQL query document.
 * @param {object} [options] GraphQL request options.
 * @returns {Promise<object>} Normalized GraphQL response.
 */
export async function fetchWithMagentoCompat(originalFetch, instance, query, options) {
  const addressCompatibleQuery = rewriteCustomerAddressUidQuery(query);
  const groupRewrite = rewriteCustomerGroupUidQuery(addressCompatibleQuery);
  const orderRewrite = stripUnsupportedOrderFields(groupRewrite.query);
  const response = await originalFetch.call(instance, orderRewrite.query, options);

  if (response?.data) {
    normalizeSelectedShippingMethodAmount(response.data);
    if (groupRewrite.mapGroupUid) {
      mapCustomerGroupNameToUid(response.data);
    }
    if (orderRewrite.patched) {
      fillUnsupportedOrderFields(response.data);
    }
  }

  return withMediaProxy(response);
}
