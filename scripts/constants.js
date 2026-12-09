/**
 * @file Centralized constants for core scripts, drop-in initializers,
 * Universal Editor helpers, analytics, and the local development proxy.
 */

/**
 * Shared storage keys used across core scripts and drop-in initializers.
 * @type {Readonly<Record<string, string>>}
 */
export const STORAGE_KEYS = Object.freeze({
  STORE_VIEW: 'store-view',
  CART_STORE_VIEW: 'DROPIN__CART__STORE_VIEW',
  CART_ID_SESSION: 'DROPINS_CART_ID',
  CART_DATA: 'DROPIN__CART__CART__DATA',
  SHIPPING_DATA: 'DROPIN__CART__SHIPPING__DATA',
  CART_AUTHENTICATED: 'DROPIN__CART__CART__AUTHENTICATED',
  SESSION_CONFIG: 'config',
  FONTS_LOADED: 'fonts-loaded',
  PRODUCT_VIEW_HISTORY_SUFFIX: ':productViewHistory',
  PURCHASE_HISTORY_SUFFIX: ':purchaseHistory',
});

/**
 * Shared browser cookie names used by Commerce drop-ins.
 * @type {Readonly<Record<string, string>>}
 */
export const COOKIE_NAMES = Object.freeze({
  AUTH_USER_TOKEN: 'auth_dropin_user_token',
  CART_ID: 'DROPIN__CART__CART-ID',
  WEBSITE_PATH: 'dropin_website_path',
});

/**
 * Shared configuration keys read from `config.json`.
 * @type {Readonly<Record<string, string>>}
 */
export const CONFIG_KEYS = Object.freeze({
  COMMERCE_CORE_ENDPOINT: 'commerce-core-endpoint',
  COMMERCE_ENDPOINT: 'commerce-endpoint',
  STORE_VIEWS: 'store-views',
  DEFAULT_STORE_HEADER: 'headers.all.Store',
  ADOBE_COMMERCE_OPTIMIZER: 'adobe-commerce-optimizer',
  COMMERCE_CATALOG_BRIDGE: 'commerce-catalog-bridge',
  ANALYTICS: 'analytics',
  // URL of the Stripe App Builder init-params action, for the product page's Express
  // Checkout, which may have no cart to read it from
  STRIPE_INIT_PARAMS_URL: 'stripe-init-params-url',
});

/**
 * Shared HTTP / GraphQL header names.
 * @type {Readonly<Record<string, string>>}
 */
export const HTTP_HEADERS = Object.freeze({
  STORE: 'Store',
  AUTHORIZATION: 'Authorization',
  MAGENTO_STORE_CODE: 'Magento-Store-Code',
  MAGENTO_STORE_VIEW_CODE: 'Magento-Store-View-Code',
  MAGENTO_CUSTOMER_GROUP: 'Magento-Customer-Group',
  AC_PRICE_BOOK_ID: 'AC-Price-Book-ID',
  LOWER_MAGENTO_STORE_VIEW_CODE: 'magento-store-view-code',
  LOWER_AC_VIEW_ID: 'ac-view-id',
});

/**
 * Drop-in header scope identifiers passed to `getHeaders(...)`.
 * @type {Readonly<Record<string, string>>}
 */
export const HEADER_SCOPES = Object.freeze({
  ALL: 'all',
  CATALOG_SERVICE: 'cs',
  PAYMENT_SERVICES: 'payment-services',
  WISHLIST: 'wishlist',
});

/**
 * Local development proxy hostnames, port, and endpoint paths.
 * @type {Readonly<{
 *   HOSTS: readonly string[],
 *   PROXY_PORT: number,
 *   GRAPHQL_PATH: string,
 *   MEDIA_PATH: string,
 *   DEFAULT_ORIGIN: string,
 *   GRAPHQL_TIMEOUT_MS: number,
 *   MEDIA_TIMEOUT_MS: number,
 *   MEDIA_CACHE_CONTROL: string,
 * }>}
 */
export const LOCAL_DEV = Object.freeze({
  HOSTS: Object.freeze(['localhost', '127.0.0.1']),
  PROXY_PORT: 3001,
  GRAPHQL_PATH: '/graphql',
  MEDIA_PATH: '/media/',
  DEFAULT_ORIGIN: 'http://localhost:3000',
  GRAPHQL_TIMEOUT_MS: 15000,
  MEDIA_TIMEOUT_MS: 60000,
  MEDIA_CACHE_CONTROL: 'public, max-age=86400',
});

/**
 * Incoming request headers forwarded by the local dev proxy to upstream Magento GraphQL.
 * @type {readonly string[]}
 */
export const PROXY_FORWARDED_HEADERS = Object.freeze([
  'accept',
  'ac-price-book-id',
  'authorization',
  'content-type',
  'cookie',
  'magento-environment-id',
  'magento-customer-group',
  'magento-store-code',
  'magento-store-view-code',
  'magento-website-code',
  'store',
  'x-api-key',
  'x-requested-with',
]);

/**
 * File-extension to MIME type lookup for cached Magento media responses.
 * @type {Readonly<Record<string, string>>}
 */
export const MEDIA_CONTENT_TYPES = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
});

/**
 * Shared browser, drop-in event bus, ACDL, and Universal Editor event names.
 * @type {Readonly<Record<string, string>>}
 */
export const EVENT_NAMES = Object.freeze({
  PRERENDERING_CHANGE: 'prerenderingchange',
  AEM_LCP: 'aem/lcp',
  AUTH_ACO: 'auth/adobe-commerce-optimizer',
  AUTH_GROUP_UID: 'auth/group-uid',
  AUTHENTICATED: 'authenticated',
  CART_DATA: 'cart/data',
  CART_UPDATED: 'cart/updated',
  ORDER_ERROR: 'order/error',
  PDP_VALID: 'pdp/valid',
  ACDL_PAGE_VIEW: 'page-view',
  ACDL_CHANGE: 'adobeDataLayer:change',
  ACDL_PLACE_ORDER: 'place-order',
  UE_CONTENT_PATCH: 'aue:content-patch',
  UE_UI_SELECT: 'aue:ui-select',
  UE_CONTENT_MOVE: 'aue:content-move',
});

/**
 * Placeholder JSON paths for Commerce drop-in localization.
 * @type {Readonly<Record<string, string>>}
 */
export const PLACEHOLDER_PATHS = Object.freeze({
  GLOBAL: 'placeholders/global.json',
  ACCOUNT: 'placeholders/account.json',
  AUTH: 'placeholders/auth.json',
  CART: 'placeholders/cart.json',
  CHECKOUT: 'placeholders/checkout.json',
  ORDER: 'placeholders/order.json',
  PAYMENT_SERVICES: 'placeholders/payment-services.json',
  PDP: 'placeholders/pdp.json',
  RECOMMENDATIONS: 'placeholders/recommendations.json',
  SEARCH: 'placeholders/search.json',
  WISHLIST: 'placeholders/wishlist.json',
});

/**
 * Default Commerce store view code when none is selected.
 * @type {string}
 */
export const DEFAULT_STORE_VIEW = 'default';

/**
 * UI selectors, class names, paths, and status copy used during EDS page decoration.
 * @type {Readonly<Record<string, string>>}
 */
export const PAGE_CONSTANTS = Object.freeze({
  WIDGET_LINK_SELECTOR: 'a[href*="/widgets/"]',
  FRAGMENT_LINK_SELECTOR: 'a[href*="/fragments/"]',
  WIDGET_CLASS: '.widget',
  FRAGMENT_CLASS: '.fragment',
  WIDGET_BLOCK_NAME: 'widget',
  BUTTON_WRAPPER_CLASS: 'button-wrapper',
  BUTTON_CLASS: 'button',
  BUTTON_ACCENT_CLASS: 'accent',
  BUTTON_PRIMARY_CLASS: 'primary',
  BUTTON_SECONDARY_CLASS: 'secondary',
  LOADER_CLASS: 'commerce-page-loader',
  LOADER_SPINNER_CLASS: 'commerce-page-loader__spinner',
  LOADER_MESSAGE_CLASS: 'commerce-page-loader__message',
  LOADING_BODY_CLASS: 'commerce-page-loading',
  APPEAR_CLASS: 'appear',
  SECTION_SELECTOR: '.section',
  PLP_SELECTOR: '.product-list-page',
  PDP_SELECTOR: '.product-details',
  LOCALHOST: 'localhost',
  DEFAULT_LANG: 'en',
  LOADING_PAGE_TEXT: 'Loading page…',
  LOADING_PRODUCTS_TEXT: 'Loading products…',
  LOADING_PRODUCT_TEXT: 'Loading product…',
  FONTS_CSS_PATH: '/styles/fonts.css',
  LAZY_CSS_PATH: '/styles/lazy-styles.css',
  UE_SCRIPT_PATH: '/scripts/ue.js',
  DA_PREVIEW_SCRIPT_URL: 'https://da.live/scripts/dapreview.js',
});

/**
 * Shared HTTP method names.
 * @type {Readonly<Record<string, string>>}
 */
export const HTTP_METHODS = Object.freeze({
  GET: 'GET',
  HEAD: 'HEAD',
  OPTIONS: 'OPTIONS',
  POST: 'POST',
});

/**
 * Shared Fetch API cache mode values.
 * @type {Readonly<Record<string, string>>}
 */
export const FETCH_CACHE = Object.freeze({
  FORCE_CACHE: 'force-cache',
});

/**
 * Shared MIME content type strings.
 * @type {Readonly<Record<string, string>>}
 */
export const MIME_TYPES = Object.freeze({
  HTML: 'text/html',
  JSON: 'application/json',
  JSON_LD: 'application/ld+json',
  OCTET_STREAM: 'application/octet-stream',
  PLAIN_TEXT: 'text/plain',
});

/**
 * Image parameter keys configured on Commerce drop-ins.
 * @type {Readonly<Record<string, string>>}
 */
export const IMAGE_PARAM_KEYS = Object.freeze({
  WIDTH: 'width',
  HEIGHT: 'height',
  QUALITY: 'quality',
  AUTO: 'auto',
  CROP: 'crop',
  FIT: 'fit',
});

/**
 * Local development proxy HTTP headers, status values, and host binding constants.
 * @type {Readonly<Record<string, string>>}
 */
export const PROXY_CONSTANTS = Object.freeze({
  BIND_HOST: '127.0.0.1',
  CACHE_DIR_NAME: '.media-cache',
  CONFIG_FILE_NAME: 'config.json',
  CACHE_HIT: 'HIT',
  CACHE_MISS: 'MISS',
  CORS_METHODS: 'GET, POST, OPTIONS, HEAD',
  CORS_DEFAULT_HEADERS: 'Content-Type, Authorization, Store, X-Requested-With, Magento-Store-Code, Magento-Store-View-Code, Magento-Website-Code, Magento-Environment-Id, x-api-key',
  CORS_MAX_AGE: '86400',
  CORP_CROSS_ORIGIN: 'cross-origin',
  TIMEOUT_ERROR_NAME: 'TimeoutError',
  HEADER_CONTENT_TYPE: 'Content-Type',
  HEADER_CONTENT_TYPE_LOWER: 'content-type',
  HEADER_CACHE_CONTROL: 'Cache-Control',
  HEADER_CORP: 'Cross-Origin-Resource-Policy',
  HEADER_MEDIA_CACHE: 'X-Media-Cache',
  HEADER_AC_ALLOW_ORIGIN: 'Access-Control-Allow-Origin',
  HEADER_AC_ALLOW_METHODS: 'Access-Control-Allow-Methods',
  HEADER_AC_ALLOW_HEADERS: 'Access-Control-Allow-Headers',
  HEADER_AC_ALLOW_CREDENTIALS: 'Access-Control-Allow-Credentials',
  HEADER_AC_MAX_AGE: 'Access-Control-Max-Age',
  HEADER_AC_REQUEST_HEADERS: 'access-control-request-headers',
  HEADER_VARY: 'Vary',
  VARY_ORIGIN: 'Origin',
});

/**
 * Commerce page types, selectors, query params, and section decoration constants.
 * @type {Readonly<Record<string, string>>}
 */
export const COMMERCE_CONSTANTS = Object.freeze({
  SELECTOR_PDP: 'main .product-details',
  SELECTOR_PLP: 'main .product-list-page',
  SELECTOR_CART: 'main .commerce-cart',
  SELECTOR_CHECKOUT: 'main .commerce-checkout',
  SELECTOR_PDP_BLOCK: '.product-details.block',
  SELECTOR_COLUMN_SECTION: 'main > div.section[data-column-width]',
  SELECTOR_DIRECT_DIV: ':scope > div',
  SELECTOR_SECTION_META: 'div.section-metadata',
  SELECTOR_DROPIN_STYLE: 'style[data-dropin]',
  PAGE_TYPE_PRODUCT: 'Product',
  PAGE_TYPE_CATEGORY: 'Category',
  PAGE_TYPE_CART: 'Cart',
  PAGE_TYPE_CHECKOUT: 'Checkout',
  PAGE_TYPE_CMS: 'CMS',
  EVENT_LCP: 'lcp',
  HASH_NO_LOCAL: '#nolocal',
  ATTR_COLUMN_WIDTH: 'data-column-width',
  ATTR_GAP: 'data-gap',
  CSS_VAR_COLUMN_WIDTH: '--column-width',
  CSS_VAR_GAP: '--gap',
  CLASS_COLUMNS: 'columns',
  CLASS_RICHTEXT: 'richtext',
  CLASS_DEFAULT_CONTENT: 'default-content-wrapper',
  CLASS_SECTION: 'section',
  SECTION_STATUS_INITIALIZED: 'initialized',
  META_KEY_STYLE: 'style',
  CONFIG_EXPIRY_KEY: ':expiry',
  QUERY_CACHE_BUST: 'cb',
  QUERY_SKU: 'sku',
  QUERY_URL_KEY: 'urlKey',
  QUERY_OPTIONS_UIDS: 'optionsUIDs',
  DEFAULT_PDP_PATH: '/products/default',
  NOT_FOUND_PATH: '/notfound',
  MODALS_PATH_SEGMENT: '/modals/',
  CONSENT_RECOMMENDATIONS: 'commerce-recommendations',
  ACDL_PRODUCT_CONTEXT: 'productContext',
  ACDL_CART_CONTEXT: 'shoppingCartContext',
  SCRIPT_TYPE_IMPORTMAP: 'importmap',
  PRELOAD_REL: 'preload',
  CROSSORIGIN_ANONYMOUS: 'anonymous',
  PLACEHOLDERS_DIR: 'placeholders',
  EVENT_CLICK: 'click',
});

/**
 * Common HTML tag names used for DOM creation and traversal.
 * @type {Readonly<Record<string, string>>}
 */
export const DOM_TAGS = Object.freeze({
  A: 'a',
  BUTTON: 'button',
  DETAILS: 'details',
  DIV: 'div',
  EM: 'em',
  FOOTER: 'footer',
  HEADER: 'header',
  IMG: 'img',
  LINK: 'link',
  MAIN: 'main',
  P: 'p',
  PICTURE: 'picture',
  SCRIPT: 'script',
  SOURCE: 'source',
  SPAN: 'span',
  STRONG: 'strong',
  SUMMARY: 'summary',
  UL: 'ul',
});

/**
 * Common CSS selectors used during EDS page decoration.
 * @type {Readonly<Record<string, string>>}
 */
export const DOM_SELECTORS = Object.freeze({
  PARAGRAPH_LINK: 'p a[href]',
});

/**
 * Shared ARIA attribute names and values used for accessible loading and status states.
 * @type {Readonly<Record<string, string>>}
 */
export const ARIA_ATTRS = Object.freeze({
  ROLE: 'role',
  ROLE_ALERT: 'alert',
  ROLE_STATUS: 'status',
  LIVE: 'aria-live',
  LIVE_ASSERTIVE: 'assertive',
  LIVE_POLITE: 'polite',
  HIDDEN: 'aria-hidden',
  SELECTED: 'aria-selected',
  TRUE: 'true',
});

/**
 * Timing, breakpoint, and HTTP status constants for EDS page loading.
 * @type {Readonly<{
 *   DESKTOP_FONT_BREAKPOINT_PX: number,
 *   DELAYED_LOAD_TIMEOUT_MS: number,
 *   CONFIG_ERROR_STATUS: number,
 * }>}
 */
export const PAGE_LOAD_SETTINGS = Object.freeze({
  DESKTOP_FONT_BREAKPOINT_PX: 900,
  DELAYED_LOAD_TIMEOUT_MS: 3000,
  CONFIG_ERROR_STATUS: 418,
});

/**
 * PDP drop-in script paths preloaded eagerly for optimal LCP.
 * @type {readonly string[]}
 */
export const PDP_PRELOAD_SCRIPTS = Object.freeze([
  '/scripts/__dropins__/storefront-pdp/api.js',
  '/scripts/__dropins__/storefront-pdp/render.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductHeader.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductPrice.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductShortDescription.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductOptions.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductQuantity.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductDescription.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductAttributes.js',
  '/scripts/__dropins__/storefront-pdp/containers/ProductGallery.js',
]);

/**
 * Metadata and structured data constants for PDP image extraction and preloading.
 * @type {Readonly<Record<string, string>>}
 */
export const PDP_META = Object.freeze({
  JSON_LD_SELECTOR: 'script[type="application/ld+json"]',
  SCHEMA_TYPE_KEY: '@type',
  SCHEMA_PRODUCT_TYPE: 'Product',
  OG_IMAGE: 'og:image',
  IMAGE: 'image',
  DEFAULT_META_IMAGE_SUFFIX: '/default-meta-image.png',
  PRELOAD_SCRIPT: 'script',
  PRELOAD_IMAGE: 'image',
  LOADING_EAGER: 'eager',
});

/**
 * URL query parameter names and token threshold used by the Order drop-in initializer.
 * @type {Readonly<{
 *   ORDER_REF: string,
 *   RETURN_REF: string,
 *   ORDER_NUMBER: string,
 *   TOKEN_MIN_LENGTH: number,
 * }>}
 */
export const ORDER_QUERY_PARAMS = Object.freeze({
  ORDER_REF: 'orderRef',
  RETURN_REF: 'returnRef',
  ORDER_NUMBER: 'orderNumber',
  TOKEN_MIN_LENGTH: 20,
});

/**
 * Analytics constants for Adobe Client Data Layer context initialization.
 * @type {Readonly<Record<string, string>>}
 */
export const ANALYTICS_CONSTANTS = Object.freeze({
  CONSENT_TOPIC: 'commerce-collection',
  STOREFRONT_TEMPLATE: 'EDS',
  SHOPPER_LOGGED_IN: 'logged-in',
  SHOPPER_GUEST: 'guest',
});

/**
 * Config keys inside the `analytics` section of `config.json`.
 * @type {Readonly<Record<string, string>>}
 */
export const ANALYTICS_CONFIG_KEYS = Object.freeze({
  BASE_CURRENCY_CODE: 'base-currency-code',
  ENVIRONMENT: 'environment',
  ENVIRONMENT_ID: 'environment-id',
  STORE_CODE: 'store-code',
  STORE_ID: 'store-id',
  STORE_NAME: 'store-name',
  STORE_URL: 'store-url',
  STORE_VIEW_CODE: 'store-view-code',
  STORE_VIEW_ID: 'store-view-id',
  STORE_VIEW_NAME: 'store-view-name',
  WEBSITE_CODE: 'website-code',
  WEBSITE_ID: 'website-id',
  WEBSITE_NAME: 'website-name',
  VIEW_ID: 'view-id',
  LOCALE: 'locale',
  AEP_IMS_ORG_ID: 'aep-ims-org-id',
  AEP_DATASTREAM_ID: 'aep-datastream-id',
});

/**
 * Universal Editor DOM attributes, component names, prefixes, and selectors.
 * @type {Readonly<Record<string, string|readonly string[]>>}
 */
export const UE_CONSTANTS = Object.freeze({
  MUTATING_BLOCKS_SELECTOR: 'div.cards, div.carousel, div.accordion',
  CARDS_IMAGE_CLASS: 'cards-card-image',
  ATTR_COMPONENT: 'data-aue-component',
  ATTR_RESOURCE: 'data-aue-resource',
  ATTR_SLIDE_INDEX: 'data-slide-index',
  COMPONENT_CARDS: 'cards',
  COMPONENT_CARDS_IMAGE: 'cards-image',
  COMPONENT_ACCORDION: 'accordion',
  COMPONENT_CAROUSEL: 'carousel',
  COMPONENT_CAROUSEL_ITEM: 'carousel-item',
  COMPONENT_TABS: 'tabs',
  BLOCK_RESOURCE_SELECTOR: '.block[data-aue-resource]',
  CAROUSEL_SLIDE_SELECTOR: 'li.carousel-slide',
  TABS_PANEL_SELECTOR: '[role=tabpanel]',
  TABS_LIST_SELECTOR: '.tabs-list',
  MUTATION_CHILD_LIST: 'childList',
  ATTR_SRCSET: 'srcset',
  INSTRUMENTATION_PREFIXES: Object.freeze(['data-aue-', 'data-richtext-']),
});

/**
 * PaaS Magento schema compatibility field lists stripped from ACCS order queries.
 * @type {Readonly<{
 *   UNSUPPORTED_ORDER_SCALARS: readonly string[],
 *   UNSUPPORTED_ORDER_SELECTIONS: readonly string[],
 * }>}
 */
export const MAGENTO_COMPAT_FIELDS = Object.freeze({
  UNSUPPORTED_ORDER_SCALARS: Object.freeze(['admin_assisted_order']),
  UNSUPPORTED_ORDER_SELECTIONS: Object.freeze(['grand_total_excl_tax']),
});

/**
 * Commerce REST call that clears the order-level gift wrap id from the cart.
 * GraphQL `setGiftOptionsOnCart` with `gift_wrapping_id: null` leaves the id on the quote,
 * so Commerce keeps taxing the removed wrap (docs: gift-wrap-stale-tax-bug.md).
 * @type {Readonly<{
 *   GRAPHQL_SUFFIX_PATTERN: RegExp,
 *   REST_PATH_PREFIX: string,
 *   REST_VERSION_SEGMENT: string,
 *   GUEST_CARTS_SEGMENT: string,
 *   GIFT_MESSAGE_SEGMENT: string,
 *   PARAM_SENDER: string,
 *   PARAM_RECIPIENT: string,
 *   PARAM_MESSAGE: string,
 *   PARAM_GIFT_RECEIPT: string,
 *   PARAM_PRINTED_CARD: string,
 *   FLAG_ON: string,
 *   FLAG_OFF: string,
 *   LOG_PREFIX: string,
 * }>}
 */
export const GIFT_WRAP_CLEAR = Object.freeze({
  GRAPHQL_SUFFIX_PATTERN: /\/graphql\/?$/,
  REST_PATH_PREFIX: '/rest',
  REST_VERSION_SEGMENT: 'V1',
  GUEST_CARTS_SEGMENT: 'guest-carts',
  GIFT_MESSAGE_SEGMENT: 'gift-message',
  PARAM_SENDER: 'giftMessage[sender]',
  PARAM_RECIPIENT: 'giftMessage[recipient]',
  PARAM_MESSAGE: 'giftMessage[message]',
  PARAM_GIFT_RECEIPT: 'giftMessage[extension_attributes][wrapping_allow_gift_receipt]',
  PARAM_PRINTED_CARD: 'giftMessage[extension_attributes][wrapping_add_printed_card]',
  FLAG_ON: '1',
  FLAG_OFF: '0',
  LOG_PREFIX: '[gift-wrap-clear]',
});
