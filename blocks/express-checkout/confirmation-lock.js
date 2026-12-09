/**
 * Page-wide lock that lets one Express Checkout surface confirm a payment at a time.
 * The cart page and the mini-cart can both show wallets for the same cart, and a
 * confirmation writes the wallet's addresses and shipping method to that cart.
 * Browsers load this module once per page, so every surface shares the lock.
 */

/** @type {Object|null} Surface that is confirming a payment, or null. */
let holder = null;

/** @type {Set<function(): void>} Callbacks to run when the lock is released. */
const releaseListeners = new Set();

/**
 * Take the lock for a surface.
 * @param {Object} surface Express Checkout surface (its context).
 * @returns {boolean} Whether the surface holds the lock now. False when another surface does.
 */
export function acquireConfirmationLock(surface) {
  if (holder && holder !== surface) {
    return false;
  }
  holder = surface;
  return true;
}

/**
 * Release the lock if the surface holds it, then tell the waiting surfaces.
 * @param {Object} surface Express Checkout surface (its context).
 * @returns {void}
 */
export function releaseConfirmationLock(surface) {
  if (holder !== surface) {
    return;
  }
  holder = null;
  releaseListeners.forEach((listener) => listener());
}

/**
 * Report whether a surface other than the given one is confirming a payment.
 * @param {Object} surface Express Checkout surface (its context).
 * @returns {boolean}
 */
export function isConfirmationLockedByOther(surface) {
  return Boolean(holder && holder !== surface);
}

/**
 * Run a callback each time the lock is released.
 * @param {function(): void} listener Called after a surface released the lock.
 * @returns {function(): void} Function that removes the listener.
 */
export function onConfirmationLockReleased(listener) {
  releaseListeners.add(listener);
  return () => releaseListeners.delete(listener);
}
