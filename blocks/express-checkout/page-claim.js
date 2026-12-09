/**
 * Page-wide claim of the product page's Express Checkout. A page shows one set of wallets:
 * while the product block claims the page (it is loading or shows its wallets), the cart
 * surfaces, such as the mini-cart, stay hidden. Without a product block nothing claims the
 * page and the cart surfaces behave as before. Browsers load this module once per page.
 */

/** @type {boolean} Whether the product block claims the page. */
let claimed = false;

/** @type {Set<function(): void>} Callbacks run when the claim starts or ends. */
const changeListeners = new Set();

/**
 * Set the claim and tell the listeners when it changed.
 * @param {boolean} next New claim state.
 * @returns {void}
 */
function setClaimed(next) {
  if (claimed === next) {
    return;
  }
  claimed = next;
  changeListeners.forEach((listener) => listener());
}

/**
 * Claim the page for the product block's wallets.
 * @returns {void}
 */
export function claimProductPage() {
  setClaimed(true);
}

/**
 * End the product block's claim, so the cart surfaces may show their wallets.
 * @returns {void}
 */
export function releaseProductPage() {
  setClaimed(false);
}

/**
 * Report whether the product block claims the page.
 * @returns {boolean}
 */
export function isProductPageClaimed() {
  return claimed;
}

/**
 * Run a callback each time the claim starts or ends.
 * @param {function(): void} listener Called after the claim changed.
 * @returns {function(): void} Function that removes the listener.
 */
export function onProductPageClaimChanged(listener) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}
