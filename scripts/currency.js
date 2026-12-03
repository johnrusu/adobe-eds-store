/**
 * @file Commerce currency exchange-rate loader and product price converter.
 */

/** Internal modules */
import { CORE_FETCH_GRAPHQL } from './commerce.js';
import { FETCH_CACHE, HTTP_METHODS } from './constants.js';

/**
 * GraphQL query for Commerce base currency and exchange rates.
 * @type {string}
 */
const CURRENCY_QUERY = `query CurrencyQuery {
  currency {
    base_currency_code
    exchange_rates {
      currency_to
      rate
    }
  }
}`;

/**
 * Fetches Commerce currency configuration and exchange rates.
 * @returns {Promise<object|null>} Currency config object or null on failure.
 */
export async function fetchCurrencyConfig() {
  try {
    const response = await CORE_FETCH_GRAPHQL.fetchGraphQl(CURRENCY_QUERY, {
      method: HTTP_METHODS.GET,
      cache: FETCH_CACHE.FORCE_CACHE,
    });
    return response?.data?.currency;
  } catch (error) {
    console.warn('Unable to fetch currency exchange rates.', error);
    return null;
  }
}

/**
 * Creates a product transformer that converts product prices into the target currency
 * using the configured exchange rates.
 * @param {string} targetCurrency ISO 4217 target currency code.
 * @param {object|null} currencyConfig Commerce currency config containing `base_currency_code`
 *   and `exchange_rates`.
 * @returns {(product: object) => object} Product transformer function.
 */
export function createPriceConverter(targetCurrency, currencyConfig) {
  const baseCurrency = currencyConfig?.base_currency_code;
  const exchangeRate = currencyConfig?.exchange_rates?.find(
    ({ currency_to: currencyTo }) => currencyTo === targetCurrency,
  )?.rate;

  /**
   * Converts a single monetary amount to the target currency when applicable.
   * @param {object|null|undefined} amount Monetary amount with `value` and `currency`.
   * @returns {object|null|undefined} Converted or original amount.
   */
  const convertAmount = (amount) => {
    if (!amount || !targetCurrency || amount.currency === targetCurrency) return amount;
    if (amount.currency !== baseCurrency || !exchangeRate) return amount;
    return {
      ...amount,
      value: Number((amount.value * exchangeRate).toFixed(2)),
      currency: targetCurrency,
    };
  };

  /**
   * Converts final and regular prices on a price object.
   * @param {object|null|undefined} price Price object containing `final` and `regular`.
   * @returns {object|null|undefined} Converted or original price object.
   */
  const convertPrice = (price) => (price ? {
    ...price,
    final: price.final
      ? { ...price.final, amount: convertAmount(price.final.amount) }
      : price.final,
    regular: price.regular
      ? { ...price.regular, amount: convertAmount(price.regular.amount) }
      : price.regular,
  } : price);

  return (product) => ({
    ...product,
    price: convertPrice(product?.price),
    priceRange: product?.priceRange ? {
      ...product.priceRange,
      minimum: convertPrice(product.priceRange.minimum),
      maximum: convertPrice(product.priceRange.maximum),
    } : product?.priceRange,
  });
}
