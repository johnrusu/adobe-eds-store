import { createCheckoutState } from './checkout-state.js';

/**
 * Settings that differ between Express Checkout surfaces (checkout page, cart page, mini-cart).
 * @typedef {Object} ExpressCheckoutLocation
 * @property {function(ExpressCheckoutContext): {wallets: Object[], primaryWallet: Object}}
 *   createWallets Create the surface's unmounted wallet descriptors.
 * @property {function(ExpressCheckoutContext): Object} getRequestedFields
 *   Contact and billing fields the wallet sheet must collect.
 * @property {function(ExpressCheckoutContext, Object=): Promise<string|null>}
 *   getValidationError Customer-facing error that blocks a wallet attempt, or null. On
 *   confirm it also receives the wallet's confirm event.
 * @property {function(ExpressCheckoutContext): boolean} isGated
 *   Side-effect free check whether the wallets must stay shut.
 * @property {boolean} [walletOwnsAddresses] The wallet supplies the shipping and billing
 *   addresses, which replace any address already on the cart. Unset on the checkout page,
 *   where the checkout forms own the addresses.
 * @property {function(ExpressCheckoutContext): Promise<string|null>} [onAddressIncomplete]
 *   Called when the wallet left an address incomplete; returns the message to show
 *   instead of the default one, or null.
 * @property {function(ExpressCheckoutContext, Object): (Promise<void>|void)} [onOrderPlaced]
 *   Called with the placed order, for example to leave the page. The core waits for it;
 *   when it fails, the order number is shown instead.
 * @property {function(ExpressCheckoutContext): string} [getFallbackPhone] Phone written
 *   to the cart addresses when the wallet gives none.
 * @property {Object<string, string>} [messages] Customer-facing texts that replace the
 *   default MESSAGES entries of the same keys on this surface.
 * @property {string} [surface] Surface name (an EXPRESS_CHECKOUT_SURFACE value) sent with
 *   the PaymentIntent request.
 */

/**
 * One Express Checkout surface: its state, wallets, location settings, and the
 * module instances created for it.
 * @typedef {Object} ExpressCheckoutContext
 * @property {Object} state Surface state from createCheckoutState().
 * @property {ExpressCheckoutLocation} location Surface settings.
 * @property {Object[]} wallets Wallet descriptors in DOM order.
 * @property {Object} primaryWallet Wallet that owns the primary mount.
 * @property {Map<Function, Object>} modules Module instances keyed by their factory.
 */

/**
 * Create the context of one Express Checkout surface.
 * @param {ExpressCheckoutLocation} location Surface settings.
 * @param {Object} [state] Surface state; a fresh one by default.
 * @returns {ExpressCheckoutContext}
 */
export function createExpressCheckoutContext(location, state = createCheckoutState()) {
  const ctx = {
    state,
    location,
    modules: new Map(),
  };
  // Wallets receive the context so their policies can read the surface's cart later.
  return Object.assign(ctx, location.createWallets(ctx));
}

/**
 * Return the context's instance of a module, creating it on first use so every
 * caller in one surface shares it.
 * @template T
 * @param {ExpressCheckoutContext} ctx Surface context.
 * @param {function(ExpressCheckoutContext): T} factory Module factory.
 * @returns {T}
 */
export function useModule(ctx, factory) {
  if (!ctx.modules.has(factory)) {
    ctx.modules.set(factory, factory(ctx));
  }
  return ctx.modules.get(factory);
}
