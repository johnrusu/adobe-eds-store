/**
 * @file Mappers translating Magento core GraphQL responses into Catalog Service shapes.
 */

/** Internal modules */
import { HTTP_METHODS } from './constants.js';
import { rewriteMediaUrl } from './magento-media-proxy.js';
import {
  ALLOWED_SORT_ATTRIBUTES,
  CATALOG_CONSTANTS,
  CATALOG_SORTABLE_ATTRIBUTES,
  COMPLEX_PRODUCT_TYPES,
  FILTER_ATTRIBUTE_MAP,
  MAGENTO_PRODUCT_BY_SKU,
  MAGENTO_PRODUCT_SEARCH,
  SKIP_FILTER_ATTRIBUTES,
} from './magento-queries.js';

/**
 * Maps Catalog Service sort clauses into Magento core `ProductAttributeSortInput`.
 * @param {Array<{attribute?: string, direction?: string}>} [sort=[]] Sort clauses.
 * @returns {Record<string, string>} Magento sort input object.
 */
export function mapSort(sort = []) {
  if (!Array.isArray(sort) || sort.length === 0) {
    return { relevance: CATALOG_CONSTANTS.SORT_DESC };
  }

  const magentoSort = {};
  sort.forEach(({ attribute, direction }) => {
    if (!attribute || !ALLOWED_SORT_ATTRIBUTES.has(attribute)) return;
    magentoSort[attribute] = (direction || CATALOG_CONSTANTS.SORT_ASC).toUpperCase()
      === CATALOG_CONSTANTS.SORT_DESC
      ? CATALOG_CONSTANTS.SORT_DESC
      : CATALOG_CONSTANTS.SORT_ASC;
  });

  return Object.keys(magentoSort).length ? magentoSort : { relevance: CATALOG_CONSTANTS.SORT_DESC };
}

/**
 * Maps Catalog Service filter clauses into Magento core `ProductAttributeFilterInput`.
 * @param {Array<object>} [filters=[]] Catalog Service filter array.
 * @returns {Record<string, object>|undefined} Magento filter object, or undefined if empty.
 */
export function mapFilters(filters = []) {
  const magentoFilter = {};

  filters.forEach((filter) => {
    if (!filter?.attribute || SKIP_FILTER_ATTRIBUTES.has(filter.attribute)) return;

    const attribute = FILTER_ATTRIBUTE_MAP[filter.attribute] || filter.attribute;

    if (attribute === 'price' && (filter.from !== undefined || filter.to !== undefined)) {
      magentoFilter.price = {
        ...(filter.from !== undefined && filter.from !== null ? { from: String(filter.from) } : {}),
        ...(filter.to !== undefined && filter.to !== null ? { to: String(filter.to) } : {}),
      };
      return;
    }

    if (filter.eq !== undefined) {
      magentoFilter[attribute] = { eq: String(filter.eq) };
      return;
    }

    if (Array.isArray(filter.in) && filter.in.length) {
      magentoFilter[attribute] = { in: filter.in.map(String) };
    }
  });

  return Object.keys(magentoFilter).length ? magentoFilter : undefined;
}

/**
 * Wraps a raw Magento monetary amount into Catalog Service `{ amount: { value, currency } }` shape.
 * @param {{value?: number, currency?: string}|null|undefined} amount Raw Magento money object.
 * @returns {{amount: {value: number, currency: string}}} Normalized price amount wrapper.
 */
export function money(amount) {
  return {
    amount: {
      value: amount?.value ?? 0,
      currency: amount?.currency || CATALOG_CONSTANTS.DEFAULT_CURRENCY,
    },
  };
}

/**
 * Collects deduplicated product images from Magento media gallery, image, and thumbnail fields.
 * @param {object} item Magento product item.
 * @returns {Array<{url: string, label: string, roles: string[]}>} Deduplicated image list.
 */
export function collectImages(item) {
  const images = [];
  const seen = new Set();

  const pushImage = (url, label, roles) => {
    const normalized = rewriteMediaUrl(url);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    images.push({
      label: label || item.name || '',
      url: normalized,
      roles,
    });
  };

  (item.media_gallery || []).forEach((media, index) => {
    pushImage(
      media.url,
      media.label,
      index === 0
        ? [CATALOG_CONSTANTS.ROLE_IMAGE, CATALOG_CONSTANTS.ROLE_THUMBNAIL]
        : [CATALOG_CONSTANTS.ROLE_IMAGE],
    );
  });
  pushImage(item.image?.url, item.image?.label, [CATALOG_CONSTANTS.ROLE_IMAGE]);
  pushImage(
    item.small_image?.url,
    item.small_image?.label,
    [CATALOG_CONSTANTS.ROLE_THUMBNAIL, CATALOG_CONSTANTS.ROLE_SMALL_IMAGE],
  );

  return images;
}

/**
 * Maps Magento `configurable_options` into Catalog Service option definitions.
 * @param {object} item Magento configurable product.
 * @returns {Array<object>} Normalized configurable options array.
 */
export function toConfigurableOptions(item) {
  return (item.configurable_options || []).map((option) => ({
    id: option.attribute_code,
    title: option.label,
    required: true,
    multi: false,
    values: (option.values || []).map((value) => ({
      __typename: CATALOG_CONSTANTS.OPTION_SWATCH_TYPENAME,
      id: value.uid,
      title: value.label,
      inStock: true,
      type: CATALOG_CONSTANTS.OPTION_SWATCH_TYPE,
      value: value.label,
    })),
  }));
}

/**
 * Converts a Magento core product record into a Catalog Service `ProductView` shape.
 * @param {object} item Magento product item.
 * @param {{detailed?: boolean}} [options] Mapping options.
 * @returns {object} Normalized `ProductView` object.
 */
export function toProductView(item, { detailed = false } = {}) {
  const isComplex = COMPLEX_PRODUCT_TYPES.includes(item.__typename);

  const minRegular = item.price_range?.minimum_price?.regular_price;
  const minFinal = item.price_range?.minimum_price?.final_price;
  const maxRegular = item.price_range?.maximum_price?.regular_price;
  const maxFinal = item.price_range?.maximum_price?.final_price;

  const productView = {
    __typename: isComplex
      ? CATALOG_CONSTANTS.COMPLEX_PRODUCT_VIEW
      : CATALOG_CONSTANTS.SIMPLE_PRODUCT_VIEW,
    sku: item.sku,
    name: item.name,
    inStock: item.stock_status === CATALOG_CONSTANTS.IN_STOCK,
    url: item.sku ? `${CATALOG_CONSTANTS.DEFAULT_PDP_PATH}?sku=${encodeURIComponent(item.sku)}` : '',
    urlKey: item.url_key || '',
    attributes: [],
    images: collectImages(item),
    addToCartAllowed: true,
    description: item.description?.html || '',
    shortDescription: item.short_description?.html || '',
  };

  if (isComplex) {
    productView.priceRange = {
      minimum: {
        final: money(minFinal),
        regular: money(minRegular),
        roles: [CATALOG_CONSTANTS.VISIBLE_ROLE],
      },
      maximum: {
        final: money(maxFinal),
        regular: money(maxRegular),
        roles: [CATALOG_CONSTANTS.VISIBLE_ROLE],
      },
    };
    productView.options = detailed ? toConfigurableOptions(item) : [];
  } else {
    productView.price = {
      final: money(minFinal || maxFinal),
      regular: money(minRegular || maxRegular),
      roles: [CATALOG_CONSTANTS.VISIBLE_ROLE],
    };
  }

  return productView;
}

/**
 * Converts a Magento `products` GraphQL payload into a Catalog Service `productSearch` response.
 * @param {object} magentoData Raw Magento GraphQL `data` object.
 * @param {object} variables Original search variables.
 * @returns {object} Catalog Service-compatible search response.
 */
export function toCatalogSearchResponse(magentoData, variables) {
  const products = magentoData?.products;
  const pageInfo = products?.page_info || {};
  const pageSize = pageInfo.page_size || variables.pageSize || 12;
  const currentPage = pageInfo.current_page || variables.currentPage || 1;
  const totalCount = products?.total_count || 0;
  const totalPages = pageInfo.total_pages
    || Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    data: {
      attributeMetadata: {
        sortable: CATALOG_SORTABLE_ATTRIBUTES,
        filterableInSearch: [],
      },
      productSearch: {
        total_count: totalCount,
        items: (products?.items || []).map((item) => ({
          productView: toProductView(item),
          highlights: [],
        })),
        facets: [],
        page_info: {
          current_page: currentPage,
          page_size: pageSize,
          total_pages: totalPages,
          total_items: totalCount,
        },
      },
    },
  };
}

/**
 * Executes a Catalog Service `productSearch` query against Magento core `products` GraphQL.
 * @param {Function} originalFetch Original `FetchGraphQL.prototype.fetchGraphQl`.
 * @param {object} instance `FetchGraphQL` instance.
 * @param {object} [variables={}] Search variables.
 * @returns {Promise<object>} Catalog Service-compatible search response.
 */
export async function productSearchViaMagento(originalFetch, instance, variables = {}) {
  const pageSize = variables.pageSize || 12;
  const currentPage = variables.currentPage || 1;
  const magentoVariables = {
    search: variables.phrase ?? '',
    pageSize,
    currentPage,
    filter: mapFilters(variables.filter),
    sort: mapSort(variables.sort),
  };

  const response = await originalFetch.call(instance, MAGENTO_PRODUCT_SEARCH, {
    method: HTTP_METHODS.POST,
    variables: magentoVariables,
  });

  if (response?.errors?.length && !response?.data?.products) {
    return response;
  }

  return toCatalogSearchResponse(response.data, magentoVariables);
}

/**
 * Converts a Magento configurable variant entry into a `SimpleProductView` shape.
 * @param {object} variant Magento variant entry.
 * @returns {object|null} Variant product view or null when product data is absent.
 */
export function toVariantProductView(variant) {
  const product = variant?.product;
  if (!product) return null;
  const amount = product.price_range?.minimum_price?.final_price
    || product.price_range?.minimum_price?.regular_price;
  const regular = product.price_range?.minimum_price?.regular_price || amount;

  return {
    __typename: CATALOG_CONSTANTS.SIMPLE_PRODUCT_VIEW,
    sku: product.sku,
    name: product.name,
    inStock: product.stock_status === CATALOG_CONSTANTS.IN_STOCK,
    images: collectImages(product),
    price: {
      final: money(amount),
      regular: money(regular),
      roles: [CATALOG_CONSTANTS.VISIBLE_ROLE],
    },
    selections: (variant.attributes || []).map((attr) => attr.uid),
  };
}

/**
 * Finds the configurable variant whose attributes satisfy all selected option UIDs.
 * @param {object} parent Magento configurable parent product.
 * @param {string[]} [optionIds=[]] Selected option UIDs.
 * @returns {object|null} Matching variant or null.
 */
export function findMatchingVariant(parent, optionIds = []) {
  const selected = new Set((optionIds || []).filter(Boolean));
  if (!selected.size || !parent?.variants?.length) return null;

  return parent.variants.find((variant) => {
    const uids = (variant.attributes || []).map((attr) => attr.uid);
    return [...selected].every((id) => uids.includes(id));
  }) || null;
}

/**
 * Merges a matching variant's fields onto the parent `ComplexProductView`.
 * @param {object} productView Base parent product view.
 * @param {object} parent Raw Magento parent product.
 * @param {string[]} [optionIds=[]] Selected option UIDs.
 * @returns {object} Refined product view.
 */
export function applySelectedVariant(productView, parent, optionIds = []) {
  const match = findMatchingVariant(parent, optionIds);
  if (!match?.product) return productView;

  const variantView = toVariantProductView(match);
  return {
    ...productView,
    ...variantView,
    __typename: CATALOG_CONSTANTS.COMPLEX_PRODUCT_VIEW,
    sku: parent.sku,
    name: parent.name,
    variantSku: match.product.sku,
    variantName: match.product.name,
    options: productView.options,
    optionUIDs: optionIds,
    priceRange: productView.priceRange,
    images: variantView.images?.length ? variantView.images : productView.images,
  };
}

/**
 * Fetches Magento core products by SKU list.
 * @param {Function} originalFetch Original `FetchGraphQL.prototype.fetchGraphQl`.
 * @param {object} instance `FetchGraphQL` instance.
 * @param {string[]} [skus=[]] Requested SKUs.
 * @returns {Promise<{errorResponse: object|null, items: Array<object>}>} Fetch result.
 */
export async function fetchMagentoProductsBySku(originalFetch, instance, skus = []) {
  const response = await originalFetch.call(instance, MAGENTO_PRODUCT_BY_SKU, {
    method: HTTP_METHODS.POST,
    variables: { skus },
  });

  if (response?.errors?.length && !response?.data?.products) {
    return { errorResponse: response, items: [] };
  }

  return {
    errorResponse: null,
    items: response?.data?.products?.items || [],
  };
}

/**
 * Bridges Catalog Service `products(skus:)` and `refineProduct` queries to Magento core GraphQL.
 * @param {Function} originalFetch Original `FetchGraphQL.prototype.fetchGraphQl`.
 * @param {object} instance `FetchGraphQL` instance.
 * @param {object} [variables={}] Query variables (`skus`, `sku`, `optionIds`).
 * @returns {Promise<object>} Catalog Service-compatible products response.
 */
export async function productsBySkuViaMagento(originalFetch, instance, variables = {}) {
  const skus = (variables.skus || []).filter(Boolean);
  if (!skus.length && variables.sku) skus.push(variables.sku);

  const { errorResponse, items } = await fetchMagentoProductsBySku(originalFetch, instance, skus);
  if (errorResponse) return errorResponse;

  const bySku = new Map(items.map((item) => [String(item.sku).toLowerCase(), item]));

  // Preserve requested order; Magento `in` filter is unordered.
  const ordered = skus
    .map((sku) => bySku.get(String(sku).toLowerCase()))
    .filter(Boolean)
    .map((item) => toProductView(item, { detailed: true }));

  const result = { data: { products: ordered } };

  // Catalog Service refineProduct: merge selected variant into parent product view.
  if (variables.sku) {
    const parent = bySku.get(String(variables.sku).toLowerCase());
    if (parent) {
      const base = toProductView(parent, { detailed: true });
      result.data.refineProduct = applySelectedVariant(
        base,
        parent,
        variables.optionIds || [],
      );
      if (!result.data.products.length) {
        result.data.products = [base];
      }
    } else {
      result.data.refineProduct = null;
    }
  }

  return result;
}

/**
 * Bridges Catalog Service `variants(sku:)` queries to Magento core GraphQL.
 * @param {Function} originalFetch Original `FetchGraphQL.prototype.fetchGraphQl`.
 * @param {object} instance `FetchGraphQL` instance.
 * @param {object} [variables={}] Query variables containing `sku`.
 * @returns {Promise<object>} Catalog Service-compatible variants response.
 */
export async function variantsViaMagento(originalFetch, instance, variables = {}) {
  const { sku } = variables;
  if (!sku) {
    return { data: { variants: { variants: [] } } };
  }

  const { errorResponse, items } = await fetchMagentoProductsBySku(originalFetch, instance, [sku]);
  if (errorResponse) return errorResponse;

  const parent = items[0];
  const variants = (parent?.variants || [])
    .map((variant) => {
      const product = toVariantProductView(variant);
      return product ? { product, selections: product.selections } : null;
    })
    .filter(Boolean);

  return {
    data: {
      variants: {
        variants,
      },
    },
  };
}
