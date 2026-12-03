import * as checkoutApi from '@dropins/storefront-checkout/api.js';
import * as cartApi from '@dropins/storefront-cart/api.js';
import { DIAGNOSTICS, MESSAGES } from './constants.js';
import { useModule } from './context.js';
import {
  createShipping,
  getEstimateShippingInput,
  getShippingMethodInput,
} from './shipping.js';
import { buildOrderSummary } from './order-summary.js';

/**
 * Build the cart drop-in's estimated-totals input from a wallet address and a method.
 * @param {Object} address Wallet address, possibly redacted to city, state, postal code
 *   and country.
 * @param {Object} method Commerce shipping method.
 * @returns {Object} Input of cartApi.getEstimatedTotals.
 */
function getEstimateTotalsInput(address, method) {
  const { criteria } = getEstimateShippingInput(address);
  const { carrierCode, methodCode } = getShippingMethodInput(method);
  return {
    countryCode: criteria.country_code,
    postcode: criteria.zip,
    region: { region: criteria.region_name || '' },
    shipping_method: { carrier_code: carrierCode, method_code: methodCode },
  };
}

/**
 * Create the wallet-sheet shipping handlers of a surface whose wallet owns the
 * addresses (cart page, mini-cart). While the sheet is open, the cart keeps no
 * address: Commerce estimates the rates and the totals for the wallet's address
 * and selected rate, and the sheet shows those totals. The full address is written
 * to the cart on confirm, which then checks the real total against the shown one.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Object} Wallet event handlers bound to the surface.
 */
export function createWalletShipping(ctx) {
  const { state } = ctx;
  const {
    getCartMoney,
    setAvailableShippingMethods,
    updateMountedElementsAmount,
  } = useModule(ctx, createShipping);
  /** @type {Object|null} Address of the latest shippingaddresschange in this sheet. */
  let walletAddress = null;

  /**
   * Show Commerce's estimated total for the wallet address and a shipping method.
   * @param {Object} method Commerce shipping method.
   * @returns {Promise<Array<{name: string, amount: number}>>} Wallet line items.
   */
  async function showEstimatedTotals(method) {
    const estimatedCart = await cartApi.getEstimatedTotals(
      getEstimateTotalsInput(walletAddress, method),
    );
    if (!estimatedCart) {
      throw new Error(MESSAGES.CART_AMOUNT_UNAVAILABLE);
    }
    const money = getCartMoney(estimatedCart);
    if (money.currency !== state.currentCurrency) {
      throw new Error(MESSAGES.CURRENCY_CHANGED);
    }
    if (money.amount !== state.currentAmount) {
      await updateMountedElementsAmount(money.amount);
    }
    return buildOrderSummary(estimatedCart, method, state.summaryDisplaySettings, false);
  }

  /**
   * Offer Commerce's rates for the wallet address, with totals for the first rate.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<void>}
   */
  async function handleShippingAddressChange(event) {
    try {
      walletAddress = event.address;
      const methods = (await checkoutApi.estimateShippingMethods(
        getEstimateShippingInput(walletAddress),
      )) || [];
      const shippingRates = setAvailableShippingMethods(methods);
      if (!shippingRates.length) {
        event.reject();
        return;
      }
      state.pendingShippingMethod = state.shippingMethodsByRateId.get(shippingRates[0].id);
      const lineItems = await showEstimatedTotals(state.pendingShippingMethod);
      event.resolve({ shippingRates, lineItems });
    } catch (error) {
      console.warn(DIAGNOSTICS.SHIPPING_ESTIMATE_FAILED, error);
      event.reject();
    }
  }

  /**
   * Show the totals for the rate the shopper selected in the sheet.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<void>}
   */
  async function handleShippingRateChange(event) {
    try {
      const method = state.shippingMethodsByRateId.get(event.shippingRate?.id);
      if (!method || !walletAddress) {
        event.reject();
        return;
      }
      state.pendingShippingMethod = method;
      const lineItems = await showEstimatedTotals(method);
      event.resolve({ shippingRates: state.currentShippingRates, lineItems });
    } catch (error) {
      console.warn(DIAGNOSTICS.SHIPPING_METHOD_FAILED, error);
      event.reject();
    }
  }

  return {
    handleShippingAddressChange,
    handleShippingRateChange,
  };
}
