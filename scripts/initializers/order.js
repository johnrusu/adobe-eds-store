/**
 * @file Order drop-in initializer and order/return route redirect handler.
 */

/** Drop-in APIs and tools */
import { initialize, setEndpoint } from '@dropins/storefront-order/api.js';
import { events } from '@dropins/tools/event-bus.js';
import { initializers } from '@dropins/tools/initializer.js';

/** Internal modules */
import {
  checkIsAuthenticated,
  CORE_FETCH_GRAPHQL,
  CREATE_RETURN_PATH,
  CUSTOMER_CREATE_RETURN_PATH,
  CUSTOMER_ORDER_DETAILS_PATH,
  CUSTOMER_ORDERS_PATH,
  CUSTOMER_PATH,
  CUSTOMER_RETURN_DETAILS_PATH,
  ORDER_DETAILS_PATH,
  ORDER_STATUS_PATH,
  RETURN_DETAILS_PATH,
  rootLink,
  SALES_GUEST_VIEW_PATH,
  SALES_ORDER_VIEW_PATH,
} from '../commerce.js';
import {
  EVENT_NAMES,
  ORDER_QUERY_PARAMS,
  PLACEHOLDER_PATHS,
} from '../constants.js';
import { ORDER_DROPIN_MODELS } from '../order-item-prices.js';
import { createLangDefinitions, initializeDropin } from './index.js';

/**
 * Paths that require authentication/token redirect checks before mounting the order drop-in.
 * @type {readonly string[]}
 */
const PATHS_REQUIRING_REDIRECTS = Object.freeze([
  ORDER_DETAILS_PATH,
  CUSTOMER_ORDER_DETAILS_PATH,
  RETURN_DETAILS_PATH,
  CUSTOMER_RETURN_DETAILS_PATH,
  CREATE_RETURN_PATH,
  CUSTOMER_CREATE_RETURN_PATH,
  SALES_GUEST_VIEW_PATH,
  SALES_ORDER_VIEW_PATH,
]);

/**
 * Mounts the Order drop-in with shared language definitions and price models.
 * @param {object} options Mount options.
 * @param {object} options.langDefinitions Localized label definitions.
 * @param {string|null} options.orderRef Order reference or guest token.
 * @param {string|null} options.returnRef Return reference.
 * @returns {Promise<*>} Mount result.
 */
async function mountOrderDropin({ langDefinitions, orderRef, returnRef }) {
  return initializers.mountImmediately(initialize, {
    langDefinitions,
    orderRef,
    returnRef,
    models: ORDER_DROPIN_MODELS,
  });
}

/**
 * Handles order-page redirect rules based on authentication state and order token presence,
 * mounting the drop-in when no redirect is needed.
 * @param {boolean} isAccountPage Whether the current route is under the customer account section.
 * @param {string|null} orderRef Order reference or token from the URL.
 * @param {string|null} returnRef Return reference from the URL.
 * @param {boolean} isTokenProvided Whether `orderRef` is a guest order token.
 * @param {object} langDefinitions Localized label definitions.
 * @param {string|null} orderNumber Optional order number from the URL.
 * @returns {Promise<void>}
 */
async function handleUserOrdersRedirects(
  isAccountPage,
  orderRef,
  returnRef,
  isTokenProvided,
  langDefinitions,
  orderNumber,
) {
  let targetPath = null;

  events.on(EVENT_NAMES.ORDER_ERROR, () => {
    if (checkIsAuthenticated()) {
      window.location.href = rootLink(CUSTOMER_ORDERS_PATH);
    } else if (isTokenProvided) {
      window.location.href = orderNumber
        ? rootLink(`${ORDER_STATUS_PATH}?${ORDER_QUERY_PARAMS.ORDER_REF}=${orderNumber}`)
        : rootLink(ORDER_STATUS_PATH);
    } else {
      window.location.href = rootLink(
        `${ORDER_STATUS_PATH}?${ORDER_QUERY_PARAMS.ORDER_REF}=${orderRef}`,
      );
    }
  });

  if (checkIsAuthenticated()) {
    if (!orderRef) {
      targetPath = CUSTOMER_ORDERS_PATH;
    } else if (isAccountPage) {
      targetPath = isTokenProvided
        ? `${ORDER_DETAILS_PATH}?${ORDER_QUERY_PARAMS.ORDER_REF}=${orderRef}`
        : null;
    } else {
      targetPath = isTokenProvided
        ? null
        : `${CUSTOMER_ORDER_DETAILS_PATH}?${ORDER_QUERY_PARAMS.ORDER_REF}=${orderRef}`;
    }
  } else {
    targetPath = !orderRef ? ORDER_STATUS_PATH : null;
  }

  if (targetPath) {
    window.location.href = rootLink(targetPath);
  } else {
    await mountOrderDropin({ langDefinitions, orderRef, returnRef });
  }
}

await initializeDropin(async () => {
  // Set Fetch GraphQL (Core)
  setEndpoint(CORE_FETCH_GRAPHQL);

  const { pathname, searchParams } = new URL(window.location.href);
  if (pathname.includes(CUSTOMER_ORDERS_PATH)) {
    return;
  }
  const isAccountPage = pathname.includes(CUSTOMER_PATH);
  const orderRef = searchParams.get(ORDER_QUERY_PARAMS.ORDER_REF);
  const returnRef = searchParams.get(ORDER_QUERY_PARAMS.RETURN_REF);
  const orderNumber = searchParams.get(ORDER_QUERY_PARAMS.ORDER_NUMBER);
  const isTokenProvided = Boolean(
    orderRef && orderRef.length > ORDER_QUERY_PARAMS.TOKEN_MIN_LENGTH,
  );

  const langDefinitions = await createLangDefinitions(PLACEHOLDER_PATHS.ORDER);

  if (PATHS_REQUIRING_REDIRECTS.includes(pathname)) {
    await handleUserOrdersRedirects(
      isAccountPage,
      orderRef,
      returnRef,
      isTokenProvided,
      langDefinitions,
      orderNumber,
    );
    return;
  }

  await mountOrderDropin({ langDefinitions, orderRef, returnRef });
})();
