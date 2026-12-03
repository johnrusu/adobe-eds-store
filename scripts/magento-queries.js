/**
 * GraphQL query for Magento core product search (bridged from Catalog Service `productSearch`).
 * @type {string}
 */
export const MAGENTO_PRODUCT_SEARCH = `query MagentoProductSearch(
  $search: String!
  $pageSize: Int!
  $currentPage: Int!
  $filter: ProductAttributeFilterInput
  $sort: ProductAttributeSortInput
) {
  products(
    search: $search
    pageSize: $pageSize
    currentPage: $currentPage
    filter: $filter
    sort: $sort
  ) {
    total_count
    page_info {
      current_page
      page_size
      total_pages
    }
    items {
      __typename
      sku
      name
      url_key
      stock_status
      small_image {
        url
        label
      }
      image {
        url
        label
      }
      price_range {
        minimum_price {
          regular_price {
            value
            currency
          }
          final_price {
            value
            currency
          }
        }
        maximum_price {
          regular_price {
            value
            currency
          }
          final_price {
            value
            currency
          }
        }
      }
    }
  }
}`;

/**
 * GraphQL query for Magento core product lookup by SKU list (bridged from Catalog Service
 * `products(skus:)`, `refineProduct`, and `variants`).
 * @type {string}
 */
export const MAGENTO_PRODUCT_BY_SKU = `query MagentoProductBySku($skus: [String]) {
  products(filter: { sku: { in: $skus } }) {
    items {
      __typename
      sku
      name
      url_key
      stock_status
      description {
        html
      }
      short_description {
        html
      }
      small_image {
        url
        label
      }
      image {
        url
        label
      }
      media_gallery {
        url
        label
      }
      price_range {
        minimum_price {
          regular_price {
            value
            currency
          }
          final_price {
            value
            currency
          }
        }
        maximum_price {
          regular_price {
            value
            currency
          }
          final_price {
            value
            currency
          }
        }
      }
      ... on ConfigurableProduct {
        configurable_options {
          attribute_code
          label
          values {
            value_index
            label
            uid
          }
        }
        variants {
          product {
            sku
            name
            stock_status
            small_image {
              url
              label
            }
            image {
              url
              label
            }
            price_range {
              minimum_price {
                regular_price {
                  value
                  currency
                }
                final_price {
                  value
                  currency
                }
              }
            }
          }
          attributes {
            code
            label
            uid
            value_index
          }
        }
      }
    }
  }
}`;

/**
 * Catalog Service filter attributes ignored when mapping to Magento core `products` filters.
 * @type {Set<string>}
 */
export const SKIP_FILTER_ATTRIBUTES = new Set(['visibility']);

/**
 * Attribute name mapping from Catalog Service filters to Magento core filter keys.
 * @type {Readonly<Record<string, string>>}
 */
export const FILTER_ATTRIBUTE_MAP = Object.freeze({
  categoryPath: 'category_url_path',
  category_path: 'category_url_path',
  sku: 'sku',
  name: 'name',
  price: 'price',
});

/**
 * Magento GraphQL `__typename` values treated as complex Catalog Service products.
 * @type {readonly string[]}
 */
export const COMPLEX_PRODUCT_TYPES = Object.freeze([
  'ConfigurableProduct',
  'GroupedProduct',
  'BundleProduct',
]);

/**
 * Shared Catalog Service product-view constants used by Magento mappers.
 * @type {Readonly<Record<string, string>>}
 */
export const CATALOG_CONSTANTS = Object.freeze({
  DEFAULT_CURRENCY: 'USD',
  IN_STOCK: 'IN_STOCK',
  COMPLEX_PRODUCT_VIEW: 'ComplexProductView',
  SIMPLE_PRODUCT_VIEW: 'SimpleProductView',
  OPTION_SWATCH_TYPENAME: 'ProductViewOptionValueSwatch',
  OPTION_SWATCH_TYPE: 'TEXT',
  VISIBLE_ROLE: 'visible',
  DEFAULT_PDP_PATH: '/products/default',
  SORT_ASC: 'ASC',
  SORT_DESC: 'DESC',
  ROLE_IMAGE: 'image',
  ROLE_THUMBNAIL: 'thumbnail',
  ROLE_SMALL_IMAGE: 'small_image',
  MEDIA_ELEMENT_SELECTOR: 'img[src*="/media/"], link[rel="preload"][href*="/media/"]',
  CATALOG_SERVICE_HOST_FRAGMENT: 'catalog-service',
  ADOBE_COMMERCE_API_HOST: 'api.commerce.adobe.com',
});

/**
 * Sortable attribute metadata returned by the Magento catalog search bridge.
 * @type {readonly Readonly<{label: string, attribute: string, numeric: boolean}>[]}
 */
export const CATALOG_SORTABLE_ATTRIBUTES = Object.freeze([
  Object.freeze({ label: 'Relevance', attribute: 'relevance', numeric: false }),
  Object.freeze({ label: 'Product Name', attribute: 'name', numeric: false }),
  Object.freeze({ label: 'Price', attribute: 'price', numeric: true }),
  Object.freeze({ label: 'Position', attribute: 'position', numeric: true }),
]);

/**
 * Allowed sort attribute keys for Magento core `ProductAttributeSortInput`.
 * @type {Set<string>}
 */
export const ALLOWED_SORT_ATTRIBUTES = new Set(['position', 'name', 'price', 'relevance']);
