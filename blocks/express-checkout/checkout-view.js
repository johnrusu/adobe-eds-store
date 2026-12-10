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
  STATUS_SUCCESS_CLASS,
  STATUS_SPINNER_CLASS,
  STATUS_CHECK_CLASS,
  BUSY_OVERLAY_CLASS,
  BUSY_CARD_CLASS,
  BUSY_SPINNER_CLASS,
  BUSY_TITLE_CLASS,
  BUSY_MESSAGE_CLASS,
  BUSY_OVERLAY_CAPTURED_EVENTS,
  MESSAGES,
  HIDDEN_CLASS,
  LOADING_CLASS,
} from './constants.js';

/**
 * Keep an event from reaching the elements and listeners outside the target.
 * @param {Event} event DOM event.
 * @returns {void}
 */
function stopEventPropagation(event) {
  event.stopPropagation();
}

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
 * Build the alert icon node for a payment status: an animated spinner while processing,
 * a checkmark badge when completed, or the configured drop-in icon for other states.
 * @param {string} status Payment feedback status key.
 * @param {{ icon: string }} config Status presentation configuration.
 * @returns {Object} Preact VNode for the InLineAlert icon slot.
 */
function createStatusIcon(status, config) {
  if (status === STATUS.INFO) {
    return h('span', {
      className: STATUS_SPINNER_CLASS,
      [ARIA.HIDDEN]: ARIA.TRUE,
    });
  }
  if (status === STATUS.SUCCESS) {
    return h('span', {
      className: STATUS_CHECK_CLASS,
      [ARIA.HIDDEN]: ARIA.TRUE,
    });
  }
  return h(Icon, {
    source: config.icon,
  });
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
   * Checkout element blocked while a wallet attempt is active. The checkout success view
   * replaces the checkout's children, wallets included, so the element to unblock cannot be
   * found again from the wallet container once the order is placed.
   * @type {Element|null}
   */
  let blockedTarget = null;
  /** Cart surfaces cover the whole page while a wallet pays; the checkout page covers its form. */
  const usesBusyOverlay = Boolean(ctx.location?.walletOwnsAddresses);
  /**
   * Overlay shown while a wallet pays.
   * @type {{root: Element, title: Element, message: Element}|null}
   */
  let busyOverlay = null;

  /**
   * Remove the current inline payment feedback.
   * @returns {void}
   */
  function clearPaymentStatus() {
    state.statusAlert?.remove();
    state.statusAlert = null;
    state.statusContainer?.classList.remove(STATUS_PROCESSING_CLASS, STATUS_SUCCESS_CLASS);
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
    if (status === STATUS.INFO || message === MESSAGES.CREATING_ORDER) {
      setBusyMessage(message, status);
    }
    state.statusContainer.classList.toggle(STATUS_PROCESSING_CLASS, status === STATUS.INFO);
    state.statusContainer.classList.toggle(STATUS_SUCCESS_CLASS, status === STATUS.SUCCESS);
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
        icon: createStatusIcon(status, config),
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
   * Replace the progress text and visual state of the overlay, when it is showing.
   * @param {string} message Text under the heading.
   * @param {string} [status] Current payment status key.
   * @returns {void}
   */
  function setBusyMessage(message, status = STATUS.INFO) {
    if (!busyOverlay) {
      return;
    }
    busyOverlay.message.textContent = message;
    const isSuccess = status === STATUS.SUCCESS;
    busyOverlay.root.classList.toggle(STATUS_SUCCESS_CLASS, isSuccess);
    busyOverlay.title.textContent = isSuccess
      ? PAYMENT_STATUS.success.heading
      : PAYMENT_STATUS.info.heading;
  }

  /**
   * Show or remove the full-screen overlay of a cart surface. It sits above the whole page,
   * the cart menu included, so nothing under it can be clicked, and shows the progress until
   * the payment ends. Its clicks stop at the overlay, so the page does not take them as a
   * click outside the open mini-cart and close it.
   * @param {boolean} blocked Whether a wallet attempt is active.
   * @returns {void}
   */
  function setBusyOverlayShown(blocked) {
    if (!blocked) {
      busyOverlay?.root.remove();
      busyOverlay = null;
      return;
    }
    if (busyOverlay) {
      return;
    }
    const root = document.createElement('div');
    root.className = BUSY_OVERLAY_CLASS;
    root.setAttribute(ARIA.ROLE, ARIA.ROLE_STATUS);
    root.setAttribute(ARIA.LIVE, ARIA.LIVE_POLITE);
    BUSY_OVERLAY_CAPTURED_EVENTS.forEach((type) => {
      root.addEventListener(type, stopEventPropagation);
    });
    const card = document.createElement('div');
    card.className = BUSY_CARD_CLASS;
    const spinner = document.createElement('span');
    spinner.className = BUSY_SPINNER_CLASS;
    spinner.setAttribute(ARIA.HIDDEN, ARIA.TRUE);
    const title = document.createElement('p');
    title.className = BUSY_TITLE_CLASS;
    title.textContent = PAYMENT_STATUS.info.heading;
    const message = document.createElement('p');
    message.className = BUSY_MESSAGE_CLASS;
    message.textContent = MESSAGES.PROCESSING;
    [spinner, title, message].forEach((child) => card.appendChild(child));
    root.appendChild(card);
    document.body.appendChild(root);
    busyOverlay = { root, title, message };
  }

  /**
   * Block the page while a wallet attempt is active: a full-screen overlay on a cart
   * surface, which also locks the mini-cart panel when the wallets are in it, and the
   * checkout overlay with its accessible busy state on the checkout page. The element
   * blocked earlier is the one unblocked, even when the wallet container has left the page.
   * @param {boolean} blocked Whether to block checkout interaction.
   * @returns {void}
   */
  function setCheckoutBlocked(blocked) {
    if (usesBusyOverlay) {
      setMiniCartPanelLocked(blocked);
      setBusyOverlayShown(blocked);
      return;
    }
    const target = blocked ? getBlockingTarget() : blockedTarget;
    if (blocked && blockedTarget && blockedTarget !== target) {
      blockedTarget.classList.remove(BLOCKED_CLASS);
      blockedTarget.removeAttribute(ARIA.BUSY);
    }
    blockedTarget = blocked ? target || null : null;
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
