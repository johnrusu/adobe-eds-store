/**
 * @file Constants for the Commerce Mini-PDP modal component.
 */

/**
 * Isolated PDP drop-in scope used for the Mini-PDP modal instance.
 * @type {string}
 */
export const MINI_PDP_SCOPE = 'modal';

/**
 * Stylesheet path (relative to `window.hlx.codeBasePath`) for the Mini-PDP component.
 * @type {string}
 */
export const MINI_PDP_CSS_PATH = '/scripts/components/commerce-mini-pdp/commerce-mini-pdp.css';

/**
 * Default image dimensions (px) for the Mini-PDP thumbnail preview.
 * @type {number}
 */
export const MINI_PDP_IMAGE_SIZE = 400;

/**
 * CSS class names used by the Mini-PDP component.
 * @type {Readonly<Record<string, string>>}
 */
export const MINI_PDP_CLASSES = Object.freeze({
  ROOT: 'commerce-mini-pdp',
  ERROR_ROOT: 'commerce-mini-pdp commerce-mini-pdp--error',
  UPDATE_BUSY: 'mini-pdp__update-button-wrapper--busy',
  UPDATE_SPINNER_ICON: 'mini-pdp__update-spinner-icon',
});

/**
 * DOM selectors inside the Mini-PDP layout fragment.
 * @type {Readonly<Record<string, string>>}
 */
export const MINI_PDP_SELECTORS = Object.freeze({
  ALERT: '.mini-pdp__alert',
  PRICE: '.mini-pdp__price',
  GALLERY: '.mini-pdp__gallery',
  OPTIONS: '.mini-pdp__options',
  QUANTITY: '.mini-pdp__quantity',
  UPDATE_BUTTON_WRAPPER: '.mini-pdp__update-button-wrapper',
  UPDATE_BUTTON: '.mini-pdp__update-button',
  UPDATE_SPINNER: '.mini-pdp__update-spinner',
  CANCEL_BUTTON: '.mini-pdp__cancel-button',
  REDIRECT_BUTTON: '.mini-pdp__buttons__redirect-to-pdp',
  CLOSE_BUTTON: '.mini-pdp__close-button',
});

/**
 * Fallback user-facing copy for Mini-PDP alerts and error states.
 * @type {Readonly<Record<string, string>>}
 */
export const MINI_PDP_MESSAGES = Object.freeze({
  PRODUCT_UNAVAILABLE: 'Product data not available',
  SELECT_REQUIRED_OPTIONS: 'Please select all required options',
  SUCCESS_HEADING: 'Success',
  SUCCESS_DESCRIPTION: 'Cart updated successfully',
  ERROR_HEADING: 'Error',
  CLOSE_LABEL: 'Close',
});

/**
 * UI component props (button variants/sizes, icons, scroll behavior) for Mini-PDP.
 * @type {Readonly<Record<string, string>>}
 */
export const MINI_PDP_UI = Object.freeze({
  VARIANT_PRIMARY: 'primary',
  VARIANT_SECONDARY: 'secondary',
  VARIANT_TERTIARY: 'tertiary',
  SIZE_MEDIUM: 'medium',
  ICON_CHECK: 'Check',
  ICON_WARNING: 'Warning',
  SCROLL_SMOOTH: 'smooth',
  SCROLL_CENTER: 'center',
});
