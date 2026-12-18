/* global Stripe */

import * as checkoutApi from '@dropins/storefront-checkout/api.js';
import * as orderApi from '@dropins/storefront-order/api.js';
import { events } from '@dropins/tools/event-bus.js';
import {
  ARIA,
  BUTTON_TYPE,
  STATUS,
  STRIPE_JS_URL,
  STYLESHEET_URL,
  DIAGNOSTICS,
  STRIPE,
  MESSAGES,
  ORDER_PLACED_PAUSE_MS,
  SUPPORTED_PAYMENT_STATUSES,
  EVENTS,
  HIDDEN_CLASS,
  LOADING_CLASS,
  BLOCK_CLASS,
  HEADING_CLASS,
  STATUS_CLASS,
  SEPARATOR_CLASS,
  WALLETS_CLASS,
  GATE_CLASS,
} from './constants.js';
import { ELEMENTS_MODE_PAYMENT } from '../stripe-shared/constants.js';
import { loadCSS } from '../../scripts/aem.js';
import { reuseCustomerAddresses } from './checkout-addresses.js';
import { useModule } from './context.js';
import {
  createAddresses,
  toStripeBillingDetails,
  toStripeShippingDetails,
  toStripeShippingDetailsFromCommerce,
  toWalletAddress,
} from './addresses.js';
import { createShipping } from './shipping.js';
import { createWalletShipping } from './wallet-shipping.js';
import {
  createStripeApi,
  fetchInitParams,
  isExpressCheckoutLocationEnabled,
} from './stripe-api.js';
import { destroyStripeElement, loadStripeJs } from '../stripe-shared/stripe-helpers.js';
import { createOrderSummary } from './order-summary.js';
import { createCheckoutView } from './checkout-view.js';
import {
  acquireConfirmationLock,
  isConfirmationLockedByOther,
  onConfirmationLockReleased,
  releaseConfirmationLock,
} from './confirmation-lock.js';

loadCSS(STYLESHEET_URL);

/**
 * Pause briefly so the shopper sees the completed payment checkmark before navigation.
 * @param {number} delayMs Delay duration in milliseconds.
 * @returns {Promise<void>}
 */
function waitForConfirmationDisplay(delayMs) {
  if (!delayMs || delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

/**
 * Confirm events Stripe no longer accepts paymentFailed() for: their payment was
 * submitted (a ConfirmationToken was created), or they were already reported as failed.
 * Stripe allows either a submitted payment or one paymentFailed() call per confirm event.
 * @type {WeakSet<Object>}
 */
const settledConfirmEvents = new WeakSet();

/**
 * Report a failure to Stripe when the wallet event supports it and is not settled.
 * After the payment was submitted, the block's own status message is the only report.
 * @param {Object} event Stripe Express Checkout event.
 * @param {string} [reason] Stripe payment failure reason.
 * @returns {void}
 */
function notifyPaymentFailure(event, reason = STRIPE.FAIL) {
  if (typeof event?.paymentFailed !== 'function' || settledConfirmEvents.has(event)) {
    return;
  }
  settledConfirmEvents.add(event);
  event.paymentFailed({
    reason,
  });
}

/**
 * Create the Stripe instance from the init-params options. Newer Stripe.js releases, such as the
 * `dahlia` one the stripe-payment-ewcs block loads, refuse an `apiVersion` here and throw a
 * VersionError; the release then uses its own API version, so the instance is created without it.
 * @param {string} publishableKey Stripe publishable key.
 * @param {Object} [options] Stripe.js options from init-params.
 * @returns {Object} Stripe instance.
 */
function createStripe(publishableKey, options) {
  try {
    return Stripe(publishableKey, options);
  } catch (error) {
    if (
      !options?.[STRIPE.API_VERSION_OPTION]
      || !STRIPE.API_VERSION_REFUSED_PATTERN.test(error?.message || '')
    ) {
      throw error;
    }
    const releaseOptions = { ...options };
    delete releaseOptions[STRIPE.API_VERSION_OPTION];
    return Stripe(publishableKey, releaseOptions);
  }
}

/**
 * Create one Express Checkout surface: its wallet handlers, mounting, payment
 * confirmation and Drop-in event subscriptions. The surface's location settings
 * decide which fields the wallets collect and what blocks a wallet attempt.
 * @param {import('./context.js').ExpressCheckoutContext} surface Surface context.
 * @returns {{
 *   decorate: function(Element, Object=): void,
 *   renderStripePaymentMethod: function(Object, Object=): void,
 *   handleStripePayment: function(string): Promise<boolean>,
 *   validateStripePayment: function(): boolean,
 *   synchronize: function(): Promise<void>,
 *   clearStatus: function(): void,
 * }} Public integration functions of the surface. synchronize() refreshes the wallets
 *   after a change the Drop-in events do not report, such as a product selection.
 */
export function createExpressCheckout(surface) {
  const {
    state,
    wallets,
    primaryWallet,
    location,
  } = surface;
  // Customer-facing texts, with the surface's replacements
  const messages = { ...MESSAGES, ...location.messages };
  // Cart surfaces share a cart on one page, so only one of them confirms at a time.
  // The checkout page has a single surface and does not use the lock.
  const usesPageLock = Boolean(location.walletOwnsAddresses);
  // Whether the checkout drop-in has started, and the cart whose checkout data this
  // surface asked it for (see requestMissingCheckoutData).
  let checkoutDropinStarted = false;
  let checkoutDataRequestedCartId = null;
  const {
    getCheckoutPhone,
    isVirtualCart,
    hasRequiredMagentoShipping,
    getCheckoutShippingAddress,
    cartNeedsWalletAddresses,
  } = useModule(surface, createAddresses);
  const {
    syncMagentoShippingRates,
    getCartMoney,
    updateMountedElementsAmount,
    ensureSelectedShippingOnCart,
    getWalletElementsAmount,
    synchronizeWalletDetails,
    handleShippingAddressChange,
    handleShippingRateChange,
  } = useModule(surface, createShipping);
  const {
    getCurrentCartId,
    createPaymentIntent,
    selectStripePaymentMethod,
    isStripeMethodOffered,
    parseRuntimeConfig,
  } = useModule(surface, createStripeApi);
  // Where the wallet owns the addresses, the sheet's shipping events estimate
  // totals instead of reading the checkout's shipping address.
  const walletShipping = location.walletOwnsAddresses
    ? useModule(surface, createWalletShipping)
    : { handleShippingAddressChange, handleShippingRateChange };
  const { getWalletLineItems, loadOrderSummarySettings } = useModule(surface, createOrderSummary);
  const {
    setCheckoutBlocked,
    setPaymentStatus,
    clearPaymentStatus,
    syncWalletVisibility,
    hideExpressCheckout,
  } = useModule(surface, createCheckoutView);

  /**
   * Whether the surface's wallets can be offered now. A location without its own check
   * needs the cart, the checkout data and the Stripe payment method on them.
   * @param {boolean} [stripeMethodOnly] Check only the Stripe payment method, as the
   *   synchronization of a mounted surface does.
   * @returns {boolean}
   */
  function isSurfaceAvailable(stripeMethodOnly = false) {
    if (location.isAvailable) {
      return location.isAvailable(surface);
    }
    if (stripeMethodOnly) {
      return isStripeMethodOffered();
    }
    return Boolean(state.checkoutData && state.cartData && isStripeMethodOffered());
  }

  /**
   * Put the checkout's selected shipping method on the cart. A location that mounts
   * before there is a cart (see isAvailable) has nothing to update until it has one.
   * @returns {Promise<Object|void>}
   */
  function ensureCartShippingSelection() {
    if (location.isAvailable && !state.cartData) {
      return Promise.resolve();
    }
    return ensureSelectedShippingOnCart();
  }

  /**
   * Run a wallet shipping handler after the location's preparation, such as adding the
   * product to the cart. A preparation error is shown and the wallet event rejected.
   * @param {function(Object): Promise<void>} handler Wallet shipping handler.
   * @returns {function(Object): Promise<void>} The handler for the wallet element.
   */
  function afterWalletPreparation(handler) {
    if (!location.prepareWalletEvent) {
      return handler;
    }
    return async (event) => {
      const preparationError = await location.prepareWalletEvent(surface);
      if (preparationError) {
        await setPaymentStatus(preparationError, STATUS.ERROR);
        event.reject();
        return;
      }
      await handler(event);
    };
  }

  /**
   * Build deferred Elements options from cart totals and backend payment settings.
   * @returns {Object}
   */
  function getElementsOptions() {
    const money = getWalletElementsAmount();
    const { captureMethod, paymentMethodOptions } = state.initParams?.elementsOptions || {};
    return {
      mode: ELEMENTS_MODE_PAYMENT,
      amount: money.amount,
      currency: money.currency,
      ...(captureMethod ? { captureMethod } : {}),
      ...(paymentMethodOptions
        ? {
          paymentMethodOptions,
        }
        : {}),
    };
  }

  /**
   * Cover the wallets so a click cannot reach the button inside Stripe's iframe.
   * Stripe opens Amazon Pay from the raw click gesture, before the `click` event
   * we handle, so `reject()` cannot keep that window shut. Blocking the click
   * itself is the only way to validate before any wallet appears.
   * @returns {void}
   */
  function syncWalletGate() {
    const gated = location.isGated(surface);
    if (state.gateOverlay) {
      state.gateOverlay.hidden = !gated;
    }
    wallets.forEach((wallet) => {
      if (wallet.container) {
        wallet.container.inert = gated;
      }
    });
  }

  /**
   * Explain an intercepted click with the same errors a real click would raise.
   * @returns {Promise<void>}
   */
  async function handleGatedWalletClick() {
    const validationError = await location.getValidationError(surface);
    if (!validationError) {
      syncWalletGate();
      return;
    }
    await setPaymentStatus(validationError, location.gateStatus || STATUS.ERROR);
  }

  /**
   * Supply rates only for a wallet configured to collect shipping.
   * @param {boolean} collectShipping Whether this wallet collects shipping.
   * @returns {Object}
   */
  function getClickResolvePayload(collectShipping) {
    // A cart without an address has no rates yet; the wallet asks for them with
    // the shippingaddresschange event.
    const ratesPending = location.walletOwnsAddresses && !state.currentShippingRates.length;
    return {
      lineItems: getWalletLineItems(),
      ...(collectShipping && !ratesPending ? { shippingRates: state.currentShippingRates } : {}),
    };
  }

  /**
   * Identify changes that require remounting the wallet elements.
   * @returns {string}
   */
  function getConfigurationKey() {
    syncMagentoShippingRates();
    const options = location.getRequestedFields(surface);
    return JSON.stringify({
      cartId: getCurrentCartId(),
      billingAddressRequired: options.billingAddressRequired,
      emailRequired: options.emailRequired,
      phoneNumberRequired: options.phoneNumberRequired,
      shippingWallet: wallets.some(
        (wallet) => wallet.collectsShipping && wallet.isEnabled(isVirtualCart()),
      ),
    });
  }

  /**
   * Dispose of mounted wallets and reset the per-mount payment state.
   * @returns {void}
   */
  function destroyExpressCheckout() {
    wallets.forEach((wallet) => {
      destroyStripeElement(wallet.element, DIAGNOSTICS.ELEMENT_DESTROY_FAILED);
      wallet.element = null;
      wallet.elements = null;
      wallet.available = false;
    });
    state.elements = null;
    state.stripe = null;
    state.initParams = null;
    state.runtimeConfig = null;
    state.mountedConfigurationKey = null;
    state.currentAmount = null;
    state.currentCurrency = null;
    state.currentShippingRates = [];
    state.shippingMethodsByRateId = new Map();
    state.pendingShippingMethod = null;
    state.walletShippingRequired = false;
    state.walletShippingAddressPersisted = false;
    state.walletReauthorizationRequired = false;
    state.modalOpen = false;
    state.confirmationInProgress = false;
    state.activeConfirmation = null;
    setCheckoutBlocked(false);
  }

  /**
   * Require another authorization if refreshed totals differ from the wallet amount.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<boolean>}
   */
  async function syncAmountAfterWalletUpdate(event) {
    const money = getCartMoney();
    if (money.currency !== state.currentCurrency || money.amount !== state.currentAmount) {
      if (money.currency === state.currentCurrency) {
        await updateMountedElementsAmount(money.amount);
      }
      state.walletReauthorizationRequired = true;
      await setPaymentStatus(MESSAGES.TOTAL_CHANGED, STATUS.ERROR);
      notifyPaymentFailure(event);
      return false;
    }
    return true;
  }

  /**
   * Submit the wallet's Elements and create a Confirmation Token from the wallet's
   * billing and shipping details. A failure is shown and reported to the wallet.
   * @param {Object} event Stripe Express Checkout confirm event.
   * @returns {Promise<Object|null>} Confirmation Token, or null after a failure.
   */
  async function submitAndCreateConfirmationToken(event) {
    const submitResult = await state.elements.submit();
    if (submitResult?.error) {
      await setPaymentStatus(
        submitResult.error.message || MESSAGES.SUBMIT_FAILED,
        STATUS.ERROR,
      );
      notifyPaymentFailure(event, STRIPE.INVALID_PAYMENT_DATA);
      return null;
    }
    const billingDetails = toStripeBillingDetails(event.billingDetails);
    const shippingDetails = (state.walletShippingRequired
      ? toStripeShippingDetails(event.shippingAddress, event.billingDetails?.phone)
      : null)
      || toStripeShippingDetailsFromCommerce(
        getCheckoutShippingAddress(),
        event.billingDetails?.phone || getCheckoutPhone(),
      );
    const confirmationTokenResult = await state.stripe.createConfirmationToken({
      elements: state.elements,
      params: {
        ...(billingDetails
          ? {
            payment_method_data: {
              billing_details: billingDetails,
            },
          }
          : {}),
        ...(shippingDetails
          ? {
            shipping: shippingDetails,
          }
          : {}),
      },
    });
    if (confirmationTokenResult.error || !confirmationTokenResult.confirmationToken?.id) {
      await setPaymentStatus(
        confirmationTokenResult.error?.message || MESSAGES.TOKEN_FAILED,
        STATUS.ERROR,
      );
      notifyPaymentFailure(event, STRIPE.INVALID_PAYMENT_DATA);
      return null;
    }
    // The payment is submitted: Stripe refuses a later paymentFailed() for this event.
    settledConfirmEvents.add(event);
    return confirmationTokenResult.confirmationToken;
  }

  /**
   * Hand the placed order to the surface, which may replace the page content. The order
   * exists and is paid, so a failure to display it is not a payment failure: it is
   * logged and the order number is shown in the status instead.
   * @param {Object} order Order returned by the order drop-in.
   * @returns {Promise<void>}
   */
  async function showPlacedOrder(order) {
    try {
      await location.onOrderPlaced?.(surface, order);
    } catch (error) {
      console.warn(DIAGNOSTICS.ORDER_DISPLAY_FAILED, error);
      await setPaymentStatus(MESSAGES.ORDER_PLACED_NUMBER(order.number), STATUS.SUCCESS);
    }
  }

  /**
   * Execute the validation, token, payment, and Commerce order sequence.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<boolean>}
   */
  async function runConfirmation(event) {
    state.confirmationInProgress = true;
    state.modalOpen = true;
    setCheckoutBlocked(true);
    try {
      await setPaymentStatus(MESSAGES.PROCESSING);
      // The product page adds the product on click: wait for that cart, and report
      // a failure before any ConfirmationToken exists.
      const preparationError = await location.prepareConfirmation?.(surface);
      if (preparationError) {
        await setPaymentStatus(preparationError, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }
      const cartId = getCurrentCartId();
      if (!cartId) {
        throw new Error(MESSAGES.CART_UNAVAILABLE);
      }
      const validationError = await location.getValidationError(surface, event);
      if (validationError) {
        await setPaymentStatus(validationError, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }
      if (!location.walletOwnsAddresses && !hasRequiredMagentoShipping()) {
        await setPaymentStatus(MESSAGES.SHIPPING_REQUIRED, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }
      if (!state.walletShippingRequired) {
        await ensureCartShippingSelection();
        const money = getWalletElementsAmount();
        if (
          money.currency === state.currentCurrency
          && money.amount !== state.currentAmount
        ) {
          await updateMountedElementsAmount(money.amount);
          state.walletReauthorizationRequired = true;
        }
      }
      if (state.walletReauthorizationRequired) {
        await setPaymentStatus(MESSAGES.TOTAL_CHANGED, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }
      // Cart surfaces write the wallet's details to the cart first, which takes several
      // seconds. Link stops answering createConfirmationToken when it comes that long
      // after Pay, so they take the token first. The checkout page keeps its order.
      const tokenBeforeCartWrites = Boolean(location.walletOwnsAddresses);
      let confirmationToken = tokenBeforeCartWrites
        ? await submitAndCreateConfirmationToken(event)
        : null;
      if (tokenBeforeCartWrites && !confirmationToken) {
        return false;
      }
      await reuseCustomerAddresses(state.checkoutData);
      await synchronizeWalletDetails(event);
      if (!(await syncAmountAfterWalletUpdate(event))) {
        return false;
      }
      if (!tokenBeforeCartWrites) {
        confirmationToken = await submitAndCreateConfirmationToken(event);
        if (!confirmationToken) {
          return false;
        }
      }
      const confirmationTokenId = confirmationToken.id;
      if (cartNeedsWalletAddresses()) {
        await synchronizeWalletDetails(event, {
          shipping: toWalletAddress(confirmationToken.shipping),
          billing: toWalletAddress(
            confirmationToken.payment_method_preview?.billing_details,
          ),
        });
        if (!(await syncAmountAfterWalletUpdate(event))) {
          return false;
        }
      }
      if (cartNeedsWalletAddresses()) {
        const message = (await location.onAddressIncomplete?.(surface))
          || MESSAGES.ADDRESS_INCOMPLETE;
        await setPaymentStatus(message, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }
      const paymentIntentData = await createPaymentIntent(confirmationTokenId);
      await selectStripePaymentMethod(paymentIntentData.client_secret);
      const confirmParams = {
        confirmation_token: confirmationTokenId,
      };
      if (paymentIntentData.return_url) {
        confirmParams.return_url = paymentIntentData.return_url;
      }
      const confirmationResult = await state.stripe.confirmPayment({
        clientSecret: paymentIntentData.client_secret,
        confirmParams,
        redirect: STRIPE.REDIRECT_IF_REQUIRED,
      });
      if (confirmationResult.error) {
        await setPaymentStatus(
          confirmationResult.error.message || MESSAGES.CONFIRM_FAILED,
          STATUS.ERROR,
        );
        notifyPaymentFailure(event);
        return false;
      }
      if (
        confirmationResult.paymentIntent?.status
        && !SUPPORTED_PAYMENT_STATUSES.has(confirmationResult.paymentIntent.status)
      ) {
        await setPaymentStatus(messages.PAYMENT_INCOMPLETE, STATUS.ERROR);
        notifyPaymentFailure(event);
        return false;
      }

      // Payment Methods can auto-sync its previously selected fallback method.
      // Reassert and verify Stripe immediately before Commerce creates the order.
      await selectStripePaymentMethod(paymentIntentData.client_secret);
      await setPaymentStatus(MESSAGES.CREATING_ORDER, STATUS.SUCCESS);
      const order = await orderApi.placeOrder(cartId);
      if (!order) {
        throw new Error(MESSAGES.ORDER_FAILED);
      }
      state.confirmedCartId = cartId;
      await setPaymentStatus(MESSAGES.ORDER_PLACED, STATUS.SUCCESS);
      await waitForConfirmationDisplay(ORDER_PLACED_PAUSE_MS);
      await showPlacedOrder(order);
      return true;
    } catch (error) {
      console.warn(DIAGNOSTICS.CONFIRMATION_FAILED, error);
      await setPaymentStatus(error.message || MESSAGES.PAYMENT_FAILED, STATUS.ERROR);
      notifyPaymentFailure(event);
      return false;
    } finally {
      state.confirmationInProgress = false;
      state.modalOpen = false;
      setCheckoutBlocked(false);
    }
  }

  /**
   * Share one confirmation promise across overlapping confirm events.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<boolean>}
   */
  function handleConfirm(event) {
    if (!state.activeConfirmation) {
      if (usesPageLock && !acquireConfirmationLock(surface)) {
        return rejectConfirmationInProgress(event);
      }
      state.activeConfirmation = runConfirmation(event).finally(() => {
        state.activeConfirmation = null;
        if (usesPageLock) {
          releaseConfirmationLock(surface);
        }
      });
    }
    return state.activeConfirmation;
  }

  /**
   * Fail a wallet attempt while another surface of the page is confirming a payment.
   * @param {Object} event Stripe Express Checkout event.
   * @returns {Promise<boolean>} Always false.
   */
  async function rejectConfirmationInProgress(event) {
    await setPaymentStatus(MESSAGES.CONFIRMATION_IN_PROGRESS, STATUS.ERROR);
    notifyPaymentFailure(event);
    return false;
  }

  /**
   * Unblock a dismissed wallet and synchronize outside active confirmation.
   * @returns {void}
   */
  function handleModalDismissed() {
    state.modalOpen = false;
    if (!state.confirmationInProgress) {
      setCheckoutBlocked(false);
      synchronizeMountedElement();
    }
  }

  /**
   * Select the Elements instance and shipping policy for the current attempt.
   * @param {import('./wallets.js').WalletDescriptor} wallet Wallet and collection policy.
   * @returns {void}
   */
  function activateWallet(wallet) {
    state.elements = wallet.elements;
    state.walletShippingRequired = wallet.collectsShipping;
  }

  /**
   * Connect a wallet descriptor to the shared payment and shipping handlers.
   * @param {import('./wallets.js').WalletDescriptor} wallet Wallet and collection policy.
   * @returns {void}
   */
  function registerExpressCheckoutHandlers(wallet) {
    const { element: walletElement, collectsShipping: collectShipping } = wallet;
    walletElement.on(EVENTS.CLICK, async (event) => {
      clearPaymentStatus();
      state.modalOpen = true;
      state.walletReauthorizationRequired = false;
      setCheckoutBlocked(true);
      activateWallet(wallet);
      const checkoutError = await location.getValidationError(surface);
      const money = getWalletElementsAmount();
      const validationError = checkoutError
        || (money.currency !== state.currentCurrency ? MESSAGES.CURRENCY_CHANGED : null);
      if (validationError) {
        state.modalOpen = false;
        setCheckoutBlocked(false);
        if (typeof event.reject === 'function') {
          event.reject();
        }
        await setPaymentStatus(validationError, STATUS.ERROR);
        return;
      }
      if (money.amount !== state.currentAmount) {
        updateMountedElementsAmount(money.amount);
      }
      // Stripe discards the sheet if resolve() waits more than ~1s.
      event.resolve(getClickResolvePayload(collectShipping));
      // For example, the product page adds the product to the cart now.
      location.onWalletOpened?.(surface);
      if (!collectShipping) {
        ensureCartShippingSelection();
      }
    });
    walletElement.on(EVENTS.CONFIRM, (event) => {
      activateWallet(wallet);
      return handleConfirm(event);
    });
    walletElement.on(
      EVENTS.SHIPPING_ADDRESS_CHANGE,
      afterWalletPreparation(walletShipping.handleShippingAddressChange),
    );
    walletElement.on(
      EVENTS.SHIPPING_RATE_CHANGE,
      afterWalletPreparation(walletShipping.handleShippingRateChange),
    );
    walletElement.on(EVENTS.CANCEL, handleModalDismissed);
    walletElement.on(EVENTS.ESCAPE, handleModalDismissed);
    walletElement.on(EVENTS.LOAD_ERROR, async (event) => {
      console.warn(DIAGNOSTICS.ELEMENT_LOAD_FAILED, event.error);
      wallet.available = false;
      handleModalDismissed();
      syncWalletVisibility();
      if (!wallets.some((item) => item.available)) {
        if (state.blockContainer) {
          state.blockContainer.hidden = false;
        }
        await setPaymentStatus(messages.UNAVAILABLE, STATUS.ERROR);
      }
    });
    walletElement.on(EVENTS.READY, (event) => {
      wallet.available = Boolean(event.availablePaymentMethods);
      if (wallets.some((item) => item.available)) {
        clearPaymentStatus();
      }
      syncWalletVisibility();
    });
    walletElement.on(EVENTS.METHODS_CHANGE, (event) => {
      wallet.available = Boolean(event.paymentMethods);
      if (wallets.some((item) => item.available)) {
        clearPaymentStatus();
      }
      syncWalletVisibility();
    });
  }

  /**
   * Initialize Stripe and mount eligible wallets in their descriptor order.
   * @returns {Promise<void>}
   */
  async function mountExpressCheckout() {
    if (
      state.mountInProgress
      || state.locationDisabled
      || state.mountFailed
      || primaryWallet.element
      || !primaryWallet.container
      || !isSurfaceAvailable()
      || location.isMountBlocked?.(surface)
    ) {
      return;
    }
    state.mountInProgress = true;
    clearPaymentStatus();
    if (state.blockContainer) {
      state.blockContainer.hidden = false;
    }
    wallets.forEach((wallet) => {
      if (!wallet.container) return;
      wallet.container.hidden = false;
      wallet.container.classList.remove(HIDDEN_CLASS);
      wallet.container.classList.add(LOADING_CLASS);
    });
    try {
      // A location that loads init-params itself (the product page) reads it before
      // Stripe.js, so a disabled location never downloads Stripe.js. The other locations
      // keep their order.
      const initParamsFirst = Boolean(location.loadInitParams);
      if (!initParamsFirst) {
        await loadStripeJs(STRIPE_JS_URL);
      }
      // A location without a cart loads init-params itself; the payment-intent URL
      // then comes from the cart's Stripe method once there is a cart.
      state.runtimeConfig = location.loadInitParams ? null : parseRuntimeConfig();
      [state.initParams] = await Promise.all([
        location.loadInitParams
          ? location.loadInitParams(surface)
          : fetchInitParams(state.runtimeConfig.getInitParamsUrl),
        loadOrderSummarySettings(),
      ]);
      const locationEnabled = location.isEnabledByInitParams
        ? location.isEnabledByInitParams(state.initParams)
        : isExpressCheckoutLocationEnabled(state.initParams, location.surface);
      // Switched off for this surface in the app configuration: stay hidden and idle.
      if (!locationEnabled) {
        state.locationDisabled = true;
        hideExpressCheckout();
        return;
      }
      if (initParamsFirst) {
        await loadStripeJs(STRIPE_JS_URL);
      }
      state.stripe = createStripe(state.initParams.publishableKey, state.initParams.options);
      if (state.initParams.appInfo) {
        state.stripe.registerAppInfo(state.initParams.appInfo);
      }
      const elementsOptions = getElementsOptions();
      syncMagentoShippingRates();
      const walletAmount = getWalletElementsAmount();
      elementsOptions.amount = walletAmount.amount;
      state.currentAmount = elementsOptions.amount;
      state.currentCurrency = elementsOptions.currency;
      wallets.forEach((wallet) => {
        if (!wallet.isEnabled(isVirtualCart()) || !wallet.container) return;
        wallet.elements = state.stripe.elements({
          ...elementsOptions,
        });
        if (wallet === primaryWallet) state.elements = wallet.elements;
        syncMagentoShippingRates();
        wallet.element = wallet.elements.create(
          STRIPE.ELEMENT_TYPE,
          {
            ...wallet.getOptions(location.getRequestedFields(surface), state.currentShippingRates),
            lineItems: getWalletLineItems(),
          },
        );
        registerExpressCheckoutHandlers(wallet);
        wallet.element.mount(`#${wallet.containerId}`);
      });
      state.mountedConfigurationKey = getConfigurationKey();
      syncWalletGate();
    } catch (error) {
      console.warn(DIAGNOSTICS.ELEMENT_INIT_FAILED, error);
      hideExpressCheckout(false);
      // For example, the product page stops claiming the page for its wallets.
      location.onMountFailed?.(surface);
      await setPaymentStatus(messages.UNAVAILABLE, STATUS.ERROR);
    } finally {
      state.mountInProgress = false;
    }
  }

  /**
   * Ask the checkout drop-in for the checkout data of a cart it missed. The storefront
   * header loads the mini-cart, and with it the checkout drop-in, on the first cart
   * data after an add-to-cart. The drop-in then starts from the empty cart the page
   * loaded with, and never reads the new cart, so the Stripe method stays unknown until
   * the page is reloaded. Asked once per cart; the drop-in answers with checkout/updated.
   * Cart surfaces only: the checkout page's drop-in starts with the cart.
   * @returns {void}
   */
  function requestMissingCheckoutData() {
    const cartId = state.cartData?.id;
    if (
      !location.walletOwnsAddresses
      || !checkoutDropinStarted
      || state.checkoutData
      || !cartId
      || checkoutDataRequestedCartId === cartId
    ) {
      return;
    }
    checkoutDataRequestedCartId = cartId;
    Promise.resolve(checkoutApi.initializeCheckout(state.cartData)).catch((error) => {
      console.warn(DIAGNOSTICS.CHECKOUT_DATA_FAILED, error);
    });
  }

  /**
   * Mount, remount, or refresh totals while no wallet attempt is active.
   * @returns {Promise<void>}
   */
  async function synchronizeMountedElement() {
    if (
      !primaryWallet.container
      || state.locationDisabled
      || state.mountFailed
      || state.modalOpen
      || state.confirmationInProgress
    ) {
      return;
    }
    // Another surface is writing to the shared cart. Wait for it: the release below
    // synchronizes this surface with the new cart state.
    if (usesPageLock && isConfirmationLockedByOther(surface)) {
      return;
    }
    requestMissingCheckoutData();
    if (!isSurfaceAvailable(true) || location.isMountBlocked?.(surface)) {
      destroyExpressCheckout();
      clearPaymentStatus();
      hideExpressCheckout();
      return;
    }
    if (!primaryWallet.element) {
      await ensureCartShippingSelection();
      await mountExpressCheckout();
      return;
    }
    const nextConfigurationKey = getConfigurationKey();
    if (nextConfigurationKey !== state.mountedConfigurationKey) {
      destroyExpressCheckout();
      await mountExpressCheckout();
      return;
    }
    await ensureCartShippingSelection();
    const money = getWalletElementsAmount();
    if (money.currency !== state.currentCurrency) {
      destroyExpressCheckout();
      await mountExpressCheckout();
      return;
    }
    if (money.amount !== state.currentAmount) {
      await updateMountedElementsAmount(money.amount);
    }
    syncWalletGate();
  }

  /**
   * Render the Express payment surface and schedule its initial synchronization.
   * @param {Object} ctx Checkout slot context providing replaceHTML.
   * @param {Object} [options] Checkout integration settings.
   * @param {function(): Promise<boolean>} [options.handleValidation] Terms validation callback.
   * @param {function(): Promise<boolean>} [options.handleShippingValidation] Magento form
   *   validation.
   * @param {function(): boolean} [options.handleReadiness] Side-effect free readiness probe.
   * @returns {void}
   */
  function renderStripePaymentMethod(ctx, options = {}) {
    destroyExpressCheckout();
    clearPaymentStatus();
    state.validateCheckout = options.handleValidation || null;
    state.validateShipping = options.handleShippingValidation || null;
    state.isCheckoutReady = options.handleReadiness || null;
    const content = document.createElement('div');
    content.className = BLOCK_CLASS;
    state.blockContainer = content;
    const heading = document.createElement('h3');
    heading.className = HEADING_CLASS;
    heading.textContent = MESSAGES.HEADING;
    wallets.forEach((wallet) => {
      wallet.container = document.createElement('div');
      wallet.container.id = wallet.containerId;
      wallet.container.className = [LOADING_CLASS, wallet.containerClassName]
        .filter(Boolean)
        .join(' ');
    });
    state.statusContainer = document.createElement('div');
    state.statusContainer.className = STATUS_CLASS;
    const separator = document.createElement('div');
    separator.className = SEPARATOR_CLASS;
    separator.textContent = MESSAGES.SEPARATOR;
    separator.setAttribute(ARIA.ROLE, ARIA.ROLE_SEPARATOR);
    separator.setAttribute(ARIA.LABEL, MESSAGES.SEPARATOR);
    const walletGroup = document.createElement('div');
    walletGroup.className = WALLETS_CLASS;
    wallets.forEach((wallet) => walletGroup.appendChild(wallet.container));
    state.gateOverlay = document.createElement('button');
    state.gateOverlay.type = BUTTON_TYPE;
    state.gateOverlay.className = GATE_CLASS;
    state.gateOverlay.setAttribute(ARIA.LABEL, MESSAGES.GATE_LABEL);
    state.gateOverlay.addEventListener(EVENTS.CLICK, handleGatedWalletClick);
    walletGroup.appendChild(state.gateOverlay);
    content.appendChild(heading);
    content.appendChild(walletGroup);
    content.appendChild(state.statusContainer);
    content.appendChild(separator);
    ctx.replaceHTML(content);
    syncWalletGate();
    requestAnimationFrame(() => {
      synchronizeMountedElement();
    });
  }

  /**
   * Remove the status message while no wallet attempt is active, for example a hint the
   * shopper has acted on since.
   * @returns {void}
   */
  function clearIdleStatus() {
    if (state.modalOpen || state.confirmationInProgress) {
      return;
    }
    clearPaymentStatus();
  }

  /**
   * Report whether Express Checkout already confirmed the requested cart.
   * @param {string} cartId Commerce cart ID.
   * @returns {Promise<boolean>}
   */
  async function handleStripePayment(cartId) {
    return Boolean(cartId && state.confirmedCartId === cartId);
  }

  /**
   * Preserve the public validation contract for the active cart.
   * @returns {boolean}
   */
  function validateStripePayment() {
    if (!wallets.some((wallet) => wallet.element)) {
      return true;
    }
    return state.confirmedCartId === getCurrentCartId();
  }

  /**
   * Decorate the Express Checkout host injected into the Payment Methods title slot.
   * @param {Element} block Host element supplied by checkout.
   * @param {Object} [options] Checkout integration settings.
   * @param {function(): Promise<boolean>} [options.handleValidation] Terms validation callback.
   * @param {function(): Promise<boolean>} [options.handleShippingValidation] Magento form
   *   validation.
   * @returns {void}
   */
  function decorate(block, options = {}) {
    renderStripePaymentMethod(
      {
        replaceHTML: (content) => block.replaceChildren(content),
      },
      options,
    );
  }

  // Keep event subscriptions at the integration boundary.
  events.on(
    EVENTS.CHECKOUT_INITIALIZED,
    (data) => {
      checkoutDropinStarted = true;
      state.checkoutData = data;
      synchronizeMountedElement();
    },
    {
      eager: true,
    },
  );
  events.on(EVENTS.CHECKOUT_UPDATED, (data) => {
    state.checkoutData = data;
    synchronizeMountedElement();
  });
  events.on(
    EVENTS.CART_INITIALIZED,
    (data) => {
      state.cartData = data;
      synchronizeMountedElement();
    },
    {
      eager: true,
    },
  );
  events.on(
    EVENTS.CART_UPDATED,
    (data) => {
      state.cartData = data;
      synchronizeMountedElement();
    },
    {
      eager: true,
    },
  );
  // Checkout address/method changes refresh totals through cart/data without
  // emitting cart/updated. Use the same cart snapshot as Commerce's Order Summary.
  events.on(
    EVENTS.CART_DATA,
    (data) => {
      state.cartData = data;
      if (data) synchronizeMountedElement();
    },
    {
      eager: true,
    },
  );
  events.on(EVENTS.CART_RESET, () => {
    state.cartData = null;
    state.checkoutData = null;
    state.confirmedCartId = null;
    destroyExpressCheckout();
  });
  if (usesPageLock) {
    onConfirmationLockReleased(() => {
      synchronizeMountedElement();
    });
  }

  return {
    decorate,
    renderStripePaymentMethod,
    handleStripePayment,
    validateStripePayment,
    synchronize: synchronizeMountedElement,
    clearStatus: clearIdleStatus,
  };
}
