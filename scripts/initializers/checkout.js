/**
 * @file Checkout drop-in initializer and payment method model transformer.
 */

/** Drop-in APIs */
import { initialize, setEndpoint } from '@dropins/storefront-checkout/api.js';

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from '../commerce.js';
import { PLACEHOLDER_PATHS } from '../constants.js';
import { mountStandardDropin } from './index.js';

/**
 * Normalizes a raw GraphQL payment method object for the checkout drop-in CartModel.
 * @param {object|null|undefined} method Raw GraphQL payment method.
 * @returns {object|null|undefined} Normalized payment method.
 */
const transformPaymentMethod = (method) => {
  if (!method) return method;

  const {
    code,
    title,
    purchase_order_number: purchaseOrderNumber,
    oope_payment_method_config: oopePaymentMethodConfig,
  } = method;

  return {
    code,
    title,
    additionalData: null,
    ...(purchaseOrderNumber ? { purchase_order_number: purchaseOrderNumber } : {}),
    ...(oopePaymentMethodConfig ? { oope_payment_method_config: oopePaymentMethodConfig } : {}),
  };
};

/**
 * Normalizes an array of GraphQL payment methods.
 * @param {Array<object>|undefined} methods Raw GraphQL payment methods list.
 * @returns {Array<object>|undefined} Normalized payment methods list.
 */
const transformPaymentMethods = (methods) => methods?.map(transformPaymentMethod);

await mountStandardDropin({
  initialize,
  setEndpoint,
  endpoint: CORE_FETCH_GRAPHQL,
  placeholderPath: PLACEHOLDER_PATHS.CHECKOUT,
  getOptions: () => ({
    models: {
      CartModel: {
        transformer: (data) => ({
          ...data,
          availablePaymentMethods: transformPaymentMethods(data?.available_payment_methods),
          selectedPaymentMethod: transformPaymentMethod(data?.selected_payment_method),
        }),
      },
    },
  }),
});
