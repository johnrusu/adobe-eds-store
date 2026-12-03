import { provider as UI, InLineAlert, Icon } from '@dropins/tools/components.js';
import { h } from '@dropins/tools/preact.js';
import {
  ALERT_VARIANT_PRIMARY,
  ARIA,
  FORM_SELECTOR,
  STATUS,
  PAYMENT_STATUS,
  DIAGNOSTICS,
  CHECKOUT_SELECTOR,
  MINI_CART_PANEL_SELECTOR,
  BLOCKED_CLASS,
  STATUS_PROCESSING_CLASS,
  HIDDEN_CLASS,
  LOADING_CLASS,
} from './constants.js';

/**
 * Toggle a wallet container and remove its initial loading state.
 * @param {Element} container Wallet container to update.
 * @param {boolean} visible Whether the wallet container should be visible.
 * @returns {void}
 */
function setWalletContainerVisible(container, visible) {
  if (!container) {
    return;
  }
  container.classList.toggle(HIDDEN_CLASS, !visible);
  container.classList.remove(LOADING_CLASS);
  container.hidden = !visible;
}

/**
 * Create the status, overlay and wallet-visibility functions of one Express Checkout surface.
 * @param {import('./context.js').ExpressCheckoutContext} ctx Surface context.
 * @returns {Object} Functions bound to the surface.
 */
export function createCheckoutView(ctx) {
  const { state, wallets, primaryWallet } = ctx;
  /** @type {Element|null} Mini-cart panel locked while a wallet attempt is active. */
  let lockedPanel = null;

  /**
   * Remove the current inline payment feedback.
   * @returns {void}
   */
  function clearPaymentStatus() {
    state.statusAlert?.remove();
    state.statusAlert = null;
    state.statusContainer?.classList.remove(STATUS_PROCESSING_CLASS);
    state.statusContainer?.replaceChildren();
  }

  /**
   * Render accessible payment feedback using the storefront alert component.
   * @param {string} message Customer-facing payment feedback.
   * @param {string} [status] Payment feedback presentation key.
   * @returns {Promise<Object|null>}
   */
  async function setPaymentStatus(message, status = STATUS.INFO) {
    if (!state.statusContainer) return null;
    const config = PAYMENT_STATUS[status] || PAYMENT_STATUS.info;
    clearPaymentStatus();
    state.statusContainer.classList.toggle(STATUS_PROCESSING_CLASS, status === STATUS.INFO);
    try {
      state.statusAlert = await UI.render(InLineAlert, {
        heading: config.heading,
        description: message,
        ...(config.type
          ? {
            type: config.type,
          }
          : {}),
        variant: ALERT_VARIANT_PRIMARY,
        icon: h(Icon, {
          source: config.icon,
        }),
        [ARIA.LIVE]: status === STATUS.ERROR ? ARIA.LIVE_ASSERTIVE : ARIA.LIVE_POLITE,
        [ARIA.ROLE]: status === STATUS.ERROR ? ARIA.ROLE_ALERT : ARIA.ROLE_STATUS,
      })(state.statusContainer);
    } catch (error) {
      console.warn(DIAGNOSTICS.STATUS_RENDER_FAILED, error);
    }
    return state.statusAlert;
  }

  /**
   * Find the checkout surface covered while a wallet attempt is active.
   * @returns {Element}
   */
  function getBlockingTarget() {
    return (
      primaryWallet.container?.closest?.(CHECKOUT_SELECTOR)
      || primaryWallet.container?.closest?.(FORM_SELECTOR)
      || document.body
    );
  }

  /**
   * Lock or unlock the mini-cart panel, which sits above the page overlay: the wallets, the
   * checkout and cart links and every other control in it stop responding while a wallet
   * attempt is active. A panel locked earlier is the one unlocked, even when the wallet
   * container has left the page since.
   * @param {boolean} locked Whether to lock the panel.
   * @returns {void}
   */
  function setMiniCartPanelLocked(locked) {
    const panel = locked
      ? primaryWallet.container?.closest?.(MINI_CART_PANEL_SELECTOR)
      : lockedPanel;
    lockedPanel = locked ? panel || null : null;
    if (!panel) {
      return;
    }
    panel.inert = locked;
    if (locked) {
      panel.setAttribute(ARIA.BUSY, ARIA.TRUE);
    } else {
      panel.removeAttribute(ARIA.BUSY);
    }
  }

  /**
   * Toggle the checkout overlay and its accessible busy state, and lock the mini-cart panel
   * when the wallets are in it.
   * @param {boolean} blocked Whether to block checkout interaction.
   * @returns {void}
   */
  function setCheckoutBlocked(blocked) {
    setMiniCartPanelLocked(blocked);
    const target = getBlockingTarget();
    if (!target) {
      return;
    }
    target.classList.toggle(BLOCKED_CLASS, blocked);
    if (blocked) {
      target.setAttribute(ARIA.BUSY, ARIA.TRUE);
    } else {
      target.removeAttribute(ARIA.BUSY);
    }
  }

  /**
   * Render availability for each wallet and the surrounding Express section.
   * @returns {void}
   */
  function syncWalletVisibility() {
    wallets.forEach((wallet) => setWalletContainerVisible(wallet.container, wallet.available));
    if (state.blockContainer) {
      state.blockContainer.hidden = !wallets.some((wallet) => wallet.available);
    }
  }

  /**
   * Hide wallet containers and optionally the whole Express section.
   * @param {boolean} [hideBlock] Whether to hide the surrounding Express section.
   * @returns {void}
   */
  function hideExpressCheckout(hideBlock = true) {
    wallets.forEach((wallet) => {
      wallet.available = false;
      setWalletContainerVisible(wallet.container, false);
    });
    if (state.blockContainer) state.blockContainer.hidden = hideBlock;
  }

  return {
    setCheckoutBlocked,
    setPaymentStatus,
    clearPaymentStatus,
    syncWalletVisibility,
    hideExpressCheckout,
  };
}
