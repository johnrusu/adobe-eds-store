import { buildOrderDetailsUrl } from '../commerce-checkout/utils.js';
import { MINI_CART_PANEL_SELECTOR } from './constants.js';

/**
 * Show an order placed by a cart-surface Express Checkout (the cart page or the mini-cart)
 * as the checkout page does: from the order data placeOrder returned, without reading the
 * order again, under the order's URL. Commerce refuses a guest the order lookup that the
 * order details page would make for some orders, so navigating there could lose the
 * confirmation.
 *
 * The success page loads before the page content is replaced: when it cannot load, the page
 * stays intact and the Express Checkout block shows the order number instead.
 *
 * It relies on the storefront's commerce-checkout and commerce-checkout-success blocks,
 * which the Adobe Commerce boilerplate provides.
 *
 * @param {Object} orderData Order returned by the order drop-in.
 * @returns {Promise<void>}
 */
export async function showExpressCheckoutOrder(orderData) {
  const { preloadCheckoutSuccess, renderCheckoutSuccess } = await import(
    '../commerce-checkout-success/commerce-checkout-success.js'
  );
  window.history.replaceState({}, '', buildOrderDetailsUrl(orderData));
  document.querySelector(MINI_CART_PANEL_SELECTOR)?.classList.remove('nav-tools-panel--show');
  document.querySelector('.nav-cart-button')?.setAttribute('aria-expanded', 'false');
  const main = document.querySelector('main');
  if (!main) return;
  // The page's own section and wrapper give the view its width and padding, as they do
  // for the checkout block on the checkout page.
  const section = document.createElement('div');
  section.className = 'section';
  const wrapper = document.createElement('div');
  wrapper.className = 'commerce-checkout-success-wrapper';
  const container = document.createElement('div');
  container.className = 'commerce-checkout-success block';
  wrapper.append(container);
  section.append(wrapper);
  main.replaceChildren(section);
  preloadCheckoutSuccess();
  await renderCheckoutSuccess(container, { orderData });
}
