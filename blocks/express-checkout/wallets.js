import {
  ELEMENT_CONTAINER_ID,
  WALLET_CONTAINER_PREFIX,
  WALLET_METHOD_MODE,
  WALLET_NAMES,
  WALLET_PAYMENT_METHODS,
} from './constants.js';
import { createAmazonPayWallet } from './amazon-pay.js';
import { useModule } from './context.js';
import { createAddresses } from './addresses.js';

/**
 * A wallet's configuration and mounted resources. Policy callbacks are pure;
 * mounted resources are updated by the shared checkout lifecycle.
 * @typedef {Object} WalletDescriptor
 * @property {string} containerId Stable DOM mount ID.
 * @property {string} containerClassName Additional wallet-specific styling class.
 * @property {boolean} collectsShipping Whether Stripe requests shipping in the sheet.
 * @property {function(boolean): boolean} isEnabled Check eligibility for a virtual cart.
 * @property {function(Object, Object[]): Object} getOptions Build Stripe create options.
 * @property {Element|null} container Host DOM node.
 * @property {Object|null} element Mounted Express Checkout Element.
 * @property {Object|null} elements Owning Stripe Elements instance.
 * @property {boolean} available Most recently reported wallet availability.
 */

const PAYMENT_METHODS = Object.values(WALLET_PAYMENT_METHODS);

/**
 * Turn on one Stripe payment method and turn off the others in an Express Checkout Element.
 * @param {string} method Stripe payment method name.
 * @returns {Object} `paymentMethods` option of the element.
 */
function onlyPaymentMethod(method) {
  return Object.fromEntries(PAYMENT_METHODS.map((key) => [
    key, key === method ? WALLET_METHOD_MODE.ON : WALLET_METHOD_MODE.OFF,
  ]));
}

/**
 * Give each payment-only wallet its own grid item while keeping Magento shipping.
 * @param {string} method Stripe payment method name.
 * @param {string} name CSS suffix for the wallet.
 * @returns {WalletDescriptor} Unmounted wallet.
 */
function createPaymentWallet(method, name) {
  return {
    containerId: method === WALLET_PAYMENT_METHODS.LINK
      ? ELEMENT_CONTAINER_ID
      : `${WALLET_CONTAINER_PREFIX}${name}`,
    containerClassName: `${WALLET_CONTAINER_PREFIX}${name}`,
    collectsShipping: false,
    isEnabled: () => true,
    getOptions: (fields) => ({
      ...fields,
      shippingAddressRequired: false,
      paymentMethods: onlyPaymentMethod(method),
    }),
    container: null,
    element: null,
    elements: null,
    available: false,
  };
}

/**
 * Create the checkout page's wallet descriptors. Link retains the primary
 * mount; the list's order is the visual and keyboard order.
 * @returns {{wallets: WalletDescriptor[], primaryWallet: WalletDescriptor}} Unmounted wallets.
 */
export function createCheckoutWallets() {
  const primaryWallet = createPaymentWallet(WALLET_PAYMENT_METHODS.LINK, WALLET_NAMES.LINK);
  return {
    primaryWallet,
    wallets: [
      primaryWallet,
      createAmazonPayWallet(),
      createPaymentWallet(WALLET_PAYMENT_METHODS.APPLE_PAY, WALLET_NAMES.APPLE_PAY),
      createPaymentWallet(WALLET_PAYMENT_METHODS.GOOGLE_PAY, WALLET_NAMES.GOOGLE_PAY),
      createPaymentWallet(WALLET_PAYMENT_METHODS.PAYPAL, WALLET_NAMES.PAYPAL),
      createPaymentWallet(WALLET_PAYMENT_METHODS.KLARNA, WALLET_NAMES.KLARNA),
    ],
  };
}

/**
 * Create a cart-surface wallet that collects shipping in its sheet for a physical
 * cart and collects none for a virtual cart.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @param {string} method Stripe payment method name.
 * @param {string} name CSS suffix for the wallet.
 * @param {string} idPrefix DOM ID prefix of the surface.
 * @returns {WalletDescriptor} Unmounted wallet.
 */
function createShippingWallet(ctx, method, name, idPrefix) {
  const isPhysicalCart = () => !useModule(ctx, createAddresses).isVirtualCart();
  return {
    containerId: `${idPrefix}${name}`,
    containerClassName: `${WALLET_CONTAINER_PREFIX}${name}`,
    get collectsShipping() {
      return isPhysicalCart();
    },
    isEnabled: () => true,
    getOptions: (fields, shippingRates = []) => ({
      ...fields,
      // PayPal hides its button when asked for a phone it cannot provide.
      ...(method === WALLET_PAYMENT_METHODS.PAYPAL ? { phoneNumberRequired: false } : {}),
      shippingAddressRequired: isPhysicalCart(),
      // Rates for the shopper's address arrive with the shippingaddresschange event.
      ...(isPhysicalCart() && shippingRates.length ? { shippingRates } : {}),
      paymentMethods: onlyPaymentMethod(method),
    }),
    container: null,
    element: null,
    elements: null,
    available: false,
  };
}

/**
 * Create the wallet descriptors of a cart surface (cart page or mini-cart), in the
 * checkout page's order. The prefix keeps their DOM IDs apart from other surfaces.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @param {string} idPrefix DOM ID prefix of the surface.
 * @returns {{wallets: WalletDescriptor[], primaryWallet: WalletDescriptor}} Unmounted wallets.
 */
export function createCartWallets(ctx, idPrefix) {
  const wallet = (method, name) => createShippingWallet(ctx, method, name, idPrefix);
  const primaryWallet = wallet(WALLET_PAYMENT_METHODS.LINK, WALLET_NAMES.LINK);
  return {
    primaryWallet,
    wallets: [
      primaryWallet,
      createAmazonPayWallet(`${idPrefix}${WALLET_NAMES.AMAZON}`),
      wallet(WALLET_PAYMENT_METHODS.APPLE_PAY, WALLET_NAMES.APPLE_PAY),
      wallet(WALLET_PAYMENT_METHODS.GOOGLE_PAY, WALLET_NAMES.GOOGLE_PAY),
      wallet(WALLET_PAYMENT_METHODS.PAYPAL, WALLET_NAMES.PAYPAL),
      wallet(WALLET_PAYMENT_METHODS.KLARNA, WALLET_NAMES.KLARNA),
    ],
  };
}
