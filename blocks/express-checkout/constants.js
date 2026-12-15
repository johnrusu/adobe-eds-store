import {
  ARIA,
  CART_EVENTS,
  CHECKOUT_EVENTS,
  ELEMENT_OPTION_MODE,
  PAYMENT_ELEMENT_EVENTS,
  REDIRECT_IF_REQUIRED,
  STRIPE_JS_V3_URL,
  STRIPE_PAYMENT_METHOD_CODE,
} from '../stripe-shared/constants.js';

/** Stripe and App Builder protocol values shared with the other Stripe blocks. */
export { ARIA, STRIPE_PAYMENT_METHOD_CODE };

/** Stripe and App Builder protocol values. */
export const STRIPE_PAYMENT_METHOD_TITLE = 'Stripe Payment Method';

export const STRIPE_JS_URL = STRIPE_JS_V3_URL;

export const STRIPE = Object.freeze({
  INVALID_PAYMENT_DATA: 'invalid_payment_data',
  FAIL: 'fail',
  ELEMENT_TYPE: 'expressCheckout',
  REDIRECT_IF_REQUIRED,
  // Stripe.js releases such as `dahlia` refuse this option in Stripe() with a VersionError.
  API_VERSION_OPTION: 'apiVersion',
  API_VERSION_REFUSED_PATTERN: /apiVersion/i,
});

export const SUPPORTED_PAYMENT_STATUSES = new Set([
  'processing',
  'requires_capture',
  'succeeded',
]);

/** Request values the block sends to Commerce. */
export const CACHE_NO_CACHE = 'no-cache';

/** Brief pause (ms) showing the completed payment check before displaying the placed order. */
export const ORDER_PLACED_PAUSE_MS = 1200;

/** Presentation values of the checkout markup. */
export const ALERT_VARIANT_PRIMARY = 'primary';
export const BUTTON_TYPE = 'button';
export const FORM_SELECTOR = 'form';

/** Wallets: Stripe payment method names, and the suffixes of their DOM IDs and classes. */
export const WALLET_PAYMENT_METHODS = Object.freeze({
  LINK: 'link',
  AMAZON_PAY: 'amazonPay',
  APPLE_PAY: 'applePay',
  GOOGLE_PAY: 'googlePay',
  PAYPAL: 'paypal',
  KLARNA: 'klarna',
});

export const WALLET_NAMES = Object.freeze({
  LINK: 'link',
  AMAZON: 'amazon',
  APPLE_PAY: 'apple-pay',
  GOOGLE_PAY: 'google-pay',
  PAYPAL: 'paypal',
  KLARNA: 'klarna',
});

// Whether a wallet's payment method is offered by the Express Checkout Element
export const WALLET_METHOD_MODE = Object.freeze({
  ON: ELEMENT_OPTION_MODE.AUTO,
  OFF: ELEMENT_OPTION_MODE.NEVER,
});

/** DOM hooks shared with the block stylesheet and checkout host. */
export const STYLESHEET_URL = '/blocks/express-checkout/stripe-express-checkout.css';

export const ELEMENT_CONTAINER_ID = 'stripe-express-checkout-element';

export const BLOCK_CLASS = 'stripe-express-checkout';

// Prefix of a wallet's container ID and class: the prefix plus a WALLET_NAMES value
export const WALLET_CONTAINER_PREFIX = `${BLOCK_CLASS}-`;

export const HIDDEN_CLASS = 'stripe-express-checkout-hidden';

export const LOADING_CLASS = 'stripe-express-checkout-loading';

export const HEADING_CLASS = 'stripe-express-checkout-heading';

export const STATUS_CLASS = 'stripe-express-checkout-status';

/**
 * Full-screen overlay of every surface while a wallet pays: the
 * backdrop, its card, the spinner and the card's two lines of text.
 */
export const BUSY_OVERLAY_CLASS = 'stripe-express-checkout-busy';
export const BUSY_CARD_CLASS = 'stripe-express-checkout-busy-card';
export const BUSY_SPINNER_CLASS = 'stripe-express-checkout-busy-spinner';
export const BUSY_TITLE_CLASS = 'stripe-express-checkout-busy-title';
export const BUSY_MESSAGE_CLASS = 'stripe-express-checkout-busy-message';

/**
 * Pointer events the busy overlay keeps to itself. The page underneath must not see them:
 * the storefront header closes the mini-cart on a document click outside it.
 */
export const BUSY_OVERLAY_CAPTURED_EVENTS = Object.freeze(['pointerdown', 'mousedown', 'click']);

/** Added to the status container while it shows the payment progress. */
export const STATUS_PROCESSING_CLASS = 'stripe-express-checkout-status-processing';

/** Added to the status container once payment has completed successfully. */
export const STATUS_SUCCESS_CLASS = 'stripe-express-checkout-status-success';

/** Inline spinner rendered beside the processing status heading. */
export const STATUS_SPINNER_CLASS = 'stripe-express-checkout-status-spinner';

/** Inline checkmark badge rendered beside the completed status heading. */
export const STATUS_CHECK_CLASS = 'stripe-express-checkout-status-check';

export const SEPARATOR_CLASS = 'stripe-express-checkout-separator';

export const WALLETS_CLASS = 'stripe-express-checkout-wallets';

export const GATE_CLASS = 'stripe-express-checkout-gate';

export const CHECKOUT_SELECTOR = '.commerce-checkout';

/** Panel of the storefront's mini-cart, which holds the mini-cart surface's wallets. */
export const MINI_CART_PANEL_SELECTOR = '.minicart-panel';

/** Cart surfaces (cart page and mini-cart), where the wallet owns the addresses. */
// Prefix of the mini-cart's wallet container IDs: the prefix plus a WALLET_NAMES value
export const MINI_CART_ID_PREFIX = `${BLOCK_CLASS}-mini-cart-`;

// Prefix of the cart page's wallet container IDs, which differ from the mini-cart's so that
// both surfaces can be on one page
export const CART_PAGE_ID_PREFIX = `${BLOCK_CLASS}-cart-`;

// Prefix of the product page's wallet container IDs
export const PRODUCT_PAGE_ID_PREFIX = `${BLOCK_CLASS}-product-`;

// Surface names each surface sends to the payment-intent action, which saves them in the
// PaymentIntent metadata (express_checkout_surface) so a payment shows where it was made
export const EXPRESS_CHECKOUT_SURFACE = Object.freeze({
  CHECKOUT: 'checkout',
  CART: 'cart',
  MINI_CART: 'mini-cart',
  PRODUCT: 'product',
});

// Product page settings
export const PRODUCT_PAGE = Object.freeze({
  // Commerce GraphQL product types the product page supports. Grouped, bundle and gift
  // card products are left out.
  SUPPORTED_TYPES: Object.freeze([
    'SimpleProduct',
    'VirtualProduct',
    'DownloadableProduct',
    'ConfigurableProduct',
  ]),
  // Product types that need no shipping
  VIRTUAL_TYPES: Object.freeze(['VirtualProduct', 'DownloadableProduct']),
  // URL parameter of the product page's edit mode, opened from the cart to change an item
  EDIT_MODE_PARAM: 'itemUid',
  // init-params query parameter that names the store view
  STORE_CODE_PARAM: 'storeCode',
  // Session storage key prefix of the cached init-params response, per store view
  INIT_PARAMS_CACHE_KEY_PREFIX: 'stripe-express-checkout-init-params:',
  // How long a cached init-params response is used: a change of the Stripe keys, of
  // Enable Stripe or of the Express Checkout locations shows within this time
  INIT_PARAMS_CACHE_TTL_MS: 10 * 60 * 1000,
  // Session storage key of the cart lines that wallet clicks on product pages added
  WALLET_LINES_KEY: 'stripe-express-checkout-wallet-lines',
  // How long a wallet event waits for the checkout data of the new cart
  CHECKOUT_DATA_WAIT_MS: 8000,
  // Cart quantity that removes an item
  REMOVE_QUANTITY: 0,
  // Quantity used when the product page reports none
  DEFAULT_QUANTITY: 1,
});

// Events of the product details Drop-in
export const PDP_EVENTS = Object.freeze({
  DATA: 'pdp/data',
  VALUES: 'pdp/values',
  VALID: 'pdp/valid',
});

// Product facts the product page Drop-in does not give: the product type, required
// customizable options and download links sold separately (Commerce GraphQL).
export const PRODUCT_REQUIREMENTS_QUERY = `query StripeExpressCheckoutProduct($sku: String!) {
  products(filter: { sku: { eq: $sku } }) {
    items {
      __typename
      sku
      ... on CustomizableProductInterface {
        options {
          required
        }
      }
      ... on DownloadableProduct {
        links_purchased_separately
      }
    }
  }
}`;

// Texts of the product page surface
export const PRODUCT_MESSAGES = Object.freeze({
  CHOOSE_OPTIONS: 'Please choose the product options, then pay with your wallet.',
  PRODUCT_NOT_ADDED: 'The product could not be added to the cart. Please try again.',
  CART_NOT_READY: 'The cart is not ready for payment yet. Please try again.',
  STRIPE_NOT_OFFERED:
    'Express Checkout is not available for this cart. Please continue to checkout.',
});

// Fields a cart surface requests from every wallet. PayPal is not asked for the phone:
// it shows its button only when it can provide one, which it normally cannot.
export const CART_REQUESTED_FIELDS = Object.freeze({
  billingAddressRequired: true,
  emailRequired: true,
  phoneNumberRequired: true,
});

// Phone field shown when the wallet gives no phone and the store requires one
export const PHONE_FIELD = Object.freeze({
  CLASS: `${BLOCK_CLASS}-phone`,
  INPUT_TYPE: 'tel',
  AUTOCOMPLETE: 'tel',
  ID_SUFFIX: 'phone',
  // Address form of the account drop-in that tells whether the store requires a phone
  ADDRESS_FORM_CODE: 'customer_register_address',
  TELEPHONE_ATTRIBUTE: 'telephone',
});

// Billing form shown when the wallet gives no billing address. Its form name is not
// one the account drop-in keeps in sessionStorage.
export const BILLING_FORM = Object.freeze({
  CLASS: `${BLOCK_CLASS}-billing`,
  NAME_SUFFIX: 'billing',
  ADDRESS_TYPE: 'billing',
  // Same delay as the checkout page's address forms
  DEBOUNCE_MS: 1000,
});

/** Commerce event bus and Stripe Element event names. */
export const EVENTS = Object.freeze({
  CHECKOUT_INITIALIZED: CHECKOUT_EVENTS.INITIALIZED,
  CHECKOUT_UPDATED: CHECKOUT_EVENTS.UPDATED,
  CHECKOUT_VALUES: 'checkout/values',
  CART_INITIALIZED: CART_EVENTS.INITIALIZED,
  CART_UPDATED: CART_EVENTS.UPDATED,
  CART_DATA: 'cart/data',
  CART_RESET: 'cart/reset',
  CLICK: 'click',
  CONFIRM: 'confirm',
  SHIPPING_ADDRESS_CHANGE: 'shippingaddresschange',
  SHIPPING_RATE_CHANGE: 'shippingratechange',
  CANCEL: 'cancel',
  ESCAPE: 'escape',
  LOAD_ERROR: PAYMENT_ELEMENT_EVENTS.LOAD_ERROR,
  READY: PAYMENT_ELEMENT_EVENTS.READY,
  METHODS_CHANGE: 'availablepaymentmethodschange',
});

/** Customer-facing copy and alert presentation. */
export const STATUS = Object.freeze({
  INFO: 'info',
  SUCCESS: 'success',
  ERROR: 'error',
  // A hint before any payment, such as choosing the product options
  NOTICE: 'notice',
});

/** Order-summary labels and Commerce tax-display values. */
export const ORDER_SUMMARY = Object.freeze({
  SUBTOTAL: 'Subtotal',
  SHIPPING: 'Shipping & Handling',
  TAX: 'Tax',
  DISCOUNT: 'Discount',
  GRAND_TOTAL: 'Grand Total',
});

export const TAX_DISPLAY = Object.freeze({
  EXCLUDING: 'EXCLUDING_TAX',
  INCLUDING: 'INCLUDING_TAX',
  BOTH: 'INCLUDING_EXCLUDING_TAX',
  BOTH_CHECKOUT: 'INCLUDING_AND_EXCLUDING_TAX',
  // Numeric display settings Commerce can also return
  LEGACY_INCLUDING: Object.freeze([2, 3, '2', '3']),
  LEGACY_EXCLUDING: Object.freeze([1, '1']),
});

/** Keys of the cart model that hold prices and taxes. */
export const CART_PRICE_KEYS = Object.freeze({
  INCLUDING_TAX: 'includingTax',
  EXCLUDING_TAX: 'excludingTax',
  TOTAL_TAX: 'totalTax',
  APPLIED_TAXES: 'appliedTaxes',
});

// Joins a shipping method's carrier and title
export const SHIPPING_METHOD_NAME_SEPARATOR = ' - ';

export const PAYMENT_STATUS = Object.freeze({
  info: {
    heading: 'Payment processing',
    icon: 'InfoFilled',
  },
  success: {
    heading: 'Payment successful',
    icon: 'CheckWithCircle',
    type: 'success',
  },
  error: {
    heading: 'Payment failed',
    icon: 'PaymentError',
    type: 'error',
  },
  notice: {
    heading: 'Before you pay',
    icon: 'InfoFilled',
    type: 'warning',
  },
});

export const MESSAGES = Object.freeze({
  WALLET_ADDRESS_INCOMPLETE: 'The wallet address is incomplete.',
  CART_AMOUNT_UNAVAILABLE: 'The authoritative cart amount is unavailable.',
  CURRENCY_CHANGED: 'The cart currency changed during Express Checkout.',
  INIT_UNAVAILABLE: 'Stripe initialization parameters are unavailable.',
  INTENT_FAILED: 'PaymentIntent failed.',
  METHOD_NOT_PERSISTED: 'Adobe Commerce did not select Stripe as the payment method.',
  TOTAL_CHANGED:
    'The order total changed. Please reopen your wallet and approve the updated total.',
  PROCESSING: 'We are processing your wallet details and payment.',
  CART_UNAVAILABLE: 'The active cart is unavailable.',
  TERMS_REQUIRED:
    'Please accept the terms and conditions, then try Express Checkout again.',
  CHECKOUT_FIELDS_REQUIRED:
    'Please fix the highlighted required fields, then try Express Checkout again.',
  SHIPPING_REQUIRED:
    'Please fill in your shipping address and select a shipping method, then try Express Checkout again.',
  SUBMIT_FAILED: 'The wallet could not submit this payment.',
  TOKEN_FAILED: 'The wallet payment details could not be confirmed.',
  ADDRESS_INCOMPLETE:
    'The wallet did not provide a complete billing or shipping address.',
  BILLING_REQUIRED:
    'Your wallet did not share a billing address. Please enter it below, then pay with your wallet again.',
  BILLING_FORM_TITLE: 'Billing address',
  PHONE_REQUIRED:
    'Your wallet did not share a phone number. Please enter it below, then pay with your wallet again.',
  PHONE_LABEL: 'Phone number',
  CONFIRM_FAILED: 'Stripe could not confirm the payment.',
  PAYMENT_INCOMPLETE:
    'The payment was not completed. Please try again or use the card form below.',
  CREATING_ORDER: 'Payment confirmed. We are creating your order.',
  ORDER_FAILED: 'Adobe Commerce did not create the order.',
  ORDER_PLACED: 'Your payment was successful and your order has been placed.',
  CONFIRMATION_IN_PROGRESS: 'Another Express Checkout payment is in progress for this cart.',
  // Shown when the order was placed but the surface could not display it
  ORDER_PLACED_NUMBER: (orderNumber) => `Your payment was successful and your order ${orderNumber} has been placed.`,
  PAYMENT_FAILED: 'Express Checkout could not complete the payment.',
  UNAVAILABLE: 'Express Checkout is unavailable. Please use the card payment form below.',
  HEADING: 'Express checkout',
  SEPARATOR: 'Or pay another way',
  GATE_LABEL: 'Complete the required checkout fields to use Express Checkout',
  ADDRESS_VERIFY_FAILED: 'Unable to verify checkout addresses. Please try again.',
  SAVED_ADDRESS_VERIFY_FAILED: 'Unable to verify saved addresses. Please try again.',
});

// Texts of a cart surface that replace the checkout page's, which point to the card form
export const CART_MESSAGES = Object.freeze({
  PAYMENT_INCOMPLETE:
    'The payment was not completed. Please try again or continue to checkout.',
  UNAVAILABLE: 'Express Checkout is unavailable. Please continue to checkout to pay.',
});

/** Developer diagnostics; never include payment credentials in these messages. */
export const DIAGNOSTICS = Object.freeze({
  SUMMARY_SETTINGS_FAILED: 'Unable to load Express Checkout tax-display settings.',
  SHIPPING_SELECTION_FAILED: 'Unable to persist the selected Magento shipping method.',
  SHIPPING_ESTIMATE_FAILED: 'Unable to estimate wallet shipping methods.',
  SHIPPING_METHOD_FAILED: 'Unable to persist the wallet shipping method.',
  STATUS_RENDER_FAILED: 'Unable to render Express Checkout payment status.',
  ELEMENT_DESTROY_FAILED: 'Unable to destroy Stripe Express Checkout Element.',
  CONFIRMATION_FAILED: 'Stripe Express Checkout confirmation failed.',
  ORDER_DISPLAY_FAILED: 'The placed order could not be displayed.',
  ELEMENT_LOAD_FAILED: 'Stripe Express Checkout Element failed to load.',
  ELEMENT_INIT_FAILED: 'Unable to initialize Stripe Express Checkout Element.',
  BILLING_FORM_FAILED: 'Unable to render the Express Checkout billing address form.',
  PHONE_SETTING_FAILED: 'Unable to read whether the store requires a phone number.',
  CHECKOUT_DATA_FAILED: 'Unable to load the checkout data of the cart.',
  PRODUCT_QUERY_FAILED: 'Unable to read the product type and required options.',
  PRODUCT_ADD_FAILED: 'Unable to add the product to the cart for Express Checkout.',
  WALLET_LINES_FAILED: 'Unable to keep the cart lines added by Express Checkout in the browser session.',
  PRODUCT_REMOVE_FAILED: 'Unable to remove the replaced product items from the cart.',
  INIT_PARAMS_CACHE_FAILED: 'Unable to use the session cache of the init-params response.',
});
