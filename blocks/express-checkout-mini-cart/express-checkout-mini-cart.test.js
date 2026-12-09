/* eslint-env node, jest */

const {
  PLACED_ORDER,
  settle,
  cartModel,
  checkoutModel,
  method,
  commerceAddress,
  walletAddress,
  sheetAddress,
  loadMiniCart,
  renderAndMount,
  sheetEvent,
  payWith,
  paymentIntentRequestBodies,
} = require('../express-checkout/testing/surface-harness.js');

describe('express-checkout-mini-cart EDS block', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  test('mounts every wallet with shipping, email, billing and phone for a physical cart', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);

    expect(miniCart.wallets).toHaveLength(6);
    miniCart.wallets.forEach((wallet) => {
      expect(wallet.options).toEqual(expect.objectContaining({
        shippingAddressRequired: true,
        billingAddressRequired: true,
        emailRequired: true,
        // PayPal hides its button when asked for a phone.
        phoneNumberRequired: wallet !== miniCart.wallet('paypal'),
      }));
    });
    // Rates arrive with the wallet address; Amazon Pay keeps its checkout-page options.
    miniCart.wallets
      .filter((wallet) => wallet !== miniCart.wallet('amazonPay'))
      .forEach(({ options }) => expect(options).not.toHaveProperty('shippingRates'));
    expect(miniCart.wallets.map(({ element }) => element.selector)).toEqual([
      '#stripe-express-checkout-mini-cart-link',
      '#stripe-express-checkout-mini-cart-amazon',
      '#stripe-express-checkout-mini-cart-apple-pay',
      '#stripe-express-checkout-mini-cart-google-pay',
      '#stripe-express-checkout-mini-cart-paypal',
      '#stripe-express-checkout-mini-cart-klarna',
    ]);
  });

  test('collects no shipping and leaves out Amazon Pay for a virtual cart', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart, {
      cart: cartModel(40, { isVirtual: true }),
      checkout: checkoutModel({ isVirtual: true }),
    });

    expect(miniCart.wallets).toHaveLength(5);
    expect(miniCart.wallet('amazonPay')).toBeUndefined();
    miniCart.wallets.forEach(({ options }) => {
      expect(options.shippingAddressRequired).toBe(false);
    });
  });

  test('asks the checkout drop-in for the cart it missed when the mini-cart loads after the first add-to-cart', async () => {
    const miniCart = loadMiniCart();
    const cart = cartModel(40);
    miniCart.exports.default(miniCart.host, { onOrderPlaced: miniCart.mocks.onOrderPlaced });
    // The page loaded without a cart, so the late checkout drop-in starts from no cart.
    await miniCart.events.emit('cart/initialized', null);
    await miniCart.events.emit('cart/data', cart);
    await miniCart.events.emit('checkout/initialized', null);
    await settle();

    expect(miniCart.wallets).toHaveLength(0);
    expect(miniCart.mocks.checkoutApi.initializeCheckout).toHaveBeenCalledTimes(1);
    expect(miniCart.mocks.checkoutApi.initializeCheckout).toHaveBeenCalledWith(cart);

    // Asked once per cart, however often the cart data repeats.
    await miniCart.events.emit('cart/data', cart);
    await settle();
    expect(miniCart.mocks.checkoutApi.initializeCheckout).toHaveBeenCalledTimes(1);

    // The drop-in answers with checkout/updated, and the wallets mount.
    await miniCart.events.emit('checkout/updated', checkoutModel());
    await settle();
    expect(miniCart.wallets).toHaveLength(6);
  });

  test('does not ask the checkout drop-in again when it already has the cart', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);
    await miniCart.events.emit('cart/data', cartModel(40));
    await settle();

    expect(miniCart.wallets).toHaveLength(6);
    expect(miniCart.mocks.checkoutApi.initializeCheckout).not.toHaveBeenCalled();
  });

  test('waits for the checkout drop-in to start before asking it for the cart', async () => {
    const miniCart = loadMiniCart();
    miniCart.exports.default(miniCart.host, { onOrderPlaced: miniCart.mocks.onOrderPlaced });
    await miniCart.events.emit('cart/data', cartModel(40));
    await settle();

    expect(miniCart.mocks.checkoutApi.initializeCheckout).not.toHaveBeenCalled();
  });

  test('renders into the MiniCart slot through the drop-in slot context', async () => {
    const miniCart = loadMiniCart();
    const slot = { replaceWith: jest.fn((content) => miniCart.host.replaceChildren(content)) };

    miniCart.exports.renderMiniCartExpressCheckout(slot, {
      onOrderPlaced: miniCart.mocks.onOrderPlaced,
    });
    await miniCart.events.emit('cart/initialized', cartModel(40));
    await miniCart.events.emit('checkout/initialized', checkoutModel());
    await settle();

    expect(slot.replaceWith).toHaveBeenCalledTimes(1);
    expect(miniCart.host.querySelector('.stripe-express-checkout')).not.toBeNull();
    expect(miniCart.wallets).toHaveLength(6);
  });

  test('renders nothing on the checkout page', async () => {
    const miniCart = loadMiniCart({ checkoutPage: true });
    await renderAndMount(miniCart);

    expect(miniCart.host.children).toHaveLength(0);
    expect(miniCart.wallets).toHaveLength(0);
  });

  test('stays hidden and idle when the mini-cart is not an Express Checkout location', async () => {
    const miniCart = loadMiniCart({
      initParams: {
        publishableKey: 'pk_test_1',
        options: {},
        expressCheckout: { locations: ['checkout', 'cart'] },
      },
    });
    await renderAndMount(miniCart);
    await miniCart.events.emit('cart/updated', cartModel(55));
    await settle();

    expect(miniCart.wallets).toHaveLength(0);
    const initParamsCalls = miniCart.fetch.mock.calls
      .filter(([url]) => url.endsWith('/init-params'));
    expect(initParamsCalls).toHaveLength(1);
    expect(miniCart.mocks.checkoutApi.setShippingAddress).not.toHaveBeenCalled();
  });

  test('mounts when the mini-cart is an Express Checkout location', async () => {
    const miniCart = loadMiniCart({
      initParams: {
        publishableKey: 'pk_test_1',
        options: {},
        expressCheckout: { locations: ['mini-cart'] },
      },
    });
    await renderAndMount(miniCart);

    expect(miniCart.wallets).toHaveLength(6);
  });

  test('opens the sheet without rates, then shows Commerce totals for the wallet address', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);
    const paypal = miniCart.wallet('paypal');

    const click = sheetEvent();
    await paypal.element.handlers.click(click);
    expect(click.resolve).toHaveBeenCalledWith({
      lineItems: [{ name: 'Grand Total', amount: 4000 }],
    });

    const addressChange = sheetEvent({
      address: sheetAddress(),
    });
    await paypal.element.handlers.shippingaddresschange(addressChange);

    expect(miniCart.mocks.checkoutApi.estimateShippingMethods).toHaveBeenCalledWith({
      criteria: { country_code: 'US', region_name: 'CA', zip: '94103' },
    });
    expect(miniCart.mocks.cartApi.getEstimatedTotals).toHaveBeenCalledWith({
      countryCode: 'US',
      postcode: '94103',
      region: { region: 'CA' },
      shipping_method: { carrier_code: 'flatrate', method_code: 'flatrate' },
    });
    expect(paypal.elements.update).toHaveBeenCalledWith({ amount: 4500 });
    expect(addressChange.resolve).toHaveBeenCalledWith({
      shippingRates: [
        { id: 'flatrate:flatrate', displayName: 'flatrate - flatrate', amount: 500 },
        { id: 'tablerate:bestway', displayName: 'tablerate - bestway', amount: 1500 },
      ],
      lineItems: [
        { name: 'Subtotal', amount: 4000 },
        { name: 'Shipping & Handling (flatrate - flatrate)', amount: 500 },
      ],
    });
    expect(miniCart.mocks.checkoutApi.setShippingAddress).not.toHaveBeenCalled();
  });

  test('shows the totals of the rate the shopper selects in the sheet', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);
    const applePay = miniCart.wallet('applePay');
    await applePay.element.handlers.click(sheetEvent());
    await applePay.element.handlers.shippingaddresschange(sheetEvent({
      address: sheetAddress(),
    }));
    miniCart.mocks.cartApi.getEstimatedTotals.mockResolvedValueOnce(cartModel(55));

    const rateChange = sheetEvent({ shippingRate: { id: 'tablerate:bestway' } });
    await applePay.element.handlers.shippingratechange(rateChange);

    expect(miniCart.mocks.cartApi.getEstimatedTotals).toHaveBeenLastCalledWith(
      expect.objectContaining({
        shipping_method: { carrier_code: 'tablerate', method_code: 'bestway' },
      }),
    );
    expect(applePay.elements.update).toHaveBeenLastCalledWith({ amount: 5500 });
    expect(rateChange.resolve).toHaveBeenCalledWith(expect.objectContaining({
      lineItems: [
        { name: 'Subtotal', amount: 4000 },
        { name: 'Shipping & Handling (tablerate - bestway)', amount: 1500 },
      ],
    }));
  });

  test('replaces an old cart address and email with the wallet ones, then shows the order', async () => {
    const miniCart = loadMiniCart();
    const oldShipping = {
      ...commerceAddress(),
      selectedShippingMethod: method('flatrate', 'flatrate', 5),
      availableShippingMethods: [method('flatrate', 'flatrate', 5)],
    };
    await renderAndMount(miniCart, {
      cart: cartModel(45),
      checkout: checkoutModel({
        email: 'old@example.com',
        billingAddress: commerceAddress(),
        shippingAddresses: [oldShipping],
      }),
    });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    const paypal = miniCart.wallet('paypal');

    const event = await payWith(paypal, {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    const { checkoutApi } = miniCart.mocks;
    expect(checkoutApi.setGuestEmailOnCart).toHaveBeenCalledWith('ada@example.com');
    expect(checkoutApi.setShippingAddress).toHaveBeenCalledWith({
      address: expect.objectContaining({ street: ['2 Shipping Street'], countryCode: 'US' }),
    });
    expect(checkoutApi.setShippingMethods).toHaveBeenCalledWith([
      { carrierCode: 'flatrate', methodCode: 'flatrate' },
    ]);
    expect(checkoutApi.setBillingAddress).toHaveBeenCalledWith({
      address: expect.objectContaining({ street: ['1 Billing Street'], countryCode: 'US' }),
    });
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    // The host shows the order from this data, without reading it again.
    expect(miniCart.mocks.onOrderPlaced).toHaveBeenCalledWith(PLACED_ORDER);
    expect(miniCart.location.assign).not.toHaveBeenCalled();
    expect(event.paymentFailed).not.toHaveBeenCalled();
  });

  test('names the mini-cart surface in the PaymentIntent request', async () => {
    const miniCart = loadMiniCart();
    const shipping = {
      ...commerceAddress(),
      selectedShippingMethod: method('flatrate', 'flatrate', 5),
      availableShippingMethods: [method('flatrate', 'flatrate', 5)],
    };
    await renderAndMount(miniCart, {
      cart: cartModel(45),
      checkout: checkoutModel({ shippingAddresses: [shipping] }),
    });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));

    await payWith(miniCart.wallet('paypal'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    expect(paymentIntentRequestBodies(miniCart.fetch)).toEqual([
      expect.objectContaining({ expressCheckoutSurface: 'mini-cart' }),
    ]);
  });

  test('replaces an old cart billing address with the wallet shipping address when the wallet gives no billing address', async () => {
    const miniCart = loadMiniCart();
    const oldBilling = commerceAddress({ firstName: 'Old', lastName: 'Billing' });
    const oldShipping = {
      ...commerceAddress(),
      selectedShippingMethod: method('flatrate', 'flatrate', 5),
      availableShippingMethods: [method('flatrate', 'flatrate', 5)],
    };
    await renderAndMount(miniCart, {
      cart: cartModel(45),
      checkout: checkoutModel({
        email: 'old@example.com',
        billingAddress: oldBilling,
        shippingAddresses: [oldShipping],
      }),
    });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));

    const event = await payWith(miniCart.wallet('paypal'), {
      billingDetails: { name: 'Ada Lovelace', email: 'ada@example.com', address: { country: 'US' } },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    // The old billing address is not kept: the wallet's shipping address replaces it.
    expect(miniCart.mocks.checkoutApi.setBillingAddress).toHaveBeenCalledWith({
      address: expect.objectContaining({ street: ['2 Shipping Street'], countryCode: 'US' }),
    });
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(event.paymentFailed).not.toHaveBeenCalled();
  });

  test('shows the order number when the host cannot display the placed order', async () => {
    const miniCart = loadMiniCart();
    const oldShipping = {
      ...commerceAddress(),
      selectedShippingMethod: method('flatrate', 'flatrate', 5),
      availableShippingMethods: [method('flatrate', 'flatrate', 5)],
    };
    await renderAndMount(miniCart, {
      cart: cartModel(45),
      checkout: checkoutModel({
        email: 'old@example.com',
        billingAddress: commerceAddress(),
        shippingAddresses: [oldShipping],
      }),
    });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    miniCart.mocks.onOrderPlaced.mockRejectedValue(new Error('order page failed to load'));

    const event = await payWith(miniCart.wallet('paypal'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    // The order is placed and paid: this is not a payment failure.
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(event.paymentFailed).not.toHaveBeenCalled();
    expect(miniCart.document.text()).toContain('your order 000000001 has been placed');
    expect(console.warn).toHaveBeenCalledWith(
      'The placed order could not be displayed.',
      expect.any(Error),
    );
  });

  test('asks for the billing address when the wallet gives none for a virtual cart', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart, {
      cart: cartModel(40, { isVirtual: true }),
      checkout: checkoutModel({ isVirtual: true }),
    });

    const event = await payWith(miniCart.wallet('paypal'), {
      billingDetails: { name: 'Ada Lovelace', email: 'ada@example.com', address: { country: 'US' } },
    });

    expect(miniCart.fetch).not.toHaveBeenCalledWith(
      'https://commerce-config.example/payment-intent',
      expect.anything(),
    );
    expect(miniCart.stripeInstance.confirmPayment).not.toHaveBeenCalled();
    // The billing check runs after the token was created: Stripe takes no paymentFailed().
    expect(event.paymentFailed).not.toHaveBeenCalled();
    expect(miniCart.mocks.accountProvider.render).toHaveBeenCalledWith(
      miniCart.AddressForm,
      expect.objectContaining({
        formName: 'stripe-express-checkout-mini-cart-link-billing',
        inputsDefaultValueSet: { countryCode: 'GB' },
        hideActionFormButtons: true,
      }),
    );
    expect(miniCart.mocks.checkoutUtils.setAddressOnCart).toHaveBeenCalledWith({
      type: 'billing',
      debounceMs: 1000,
    });
    expect(miniCart.document.querySelector('.billing-form')).not.toBeNull();
    expect(miniCart.document.text()).toContain('Please enter it below');
  });

  test('pays with the billing address entered in the form when the wallet gives none', async () => {
    const miniCart = loadMiniCart();
    const formBilling = commerceAddress({ firstName: 'Ada', lastName: 'Lovelace' });
    await renderAndMount(miniCart, {
      cart: cartModel(40, { isVirtual: true }),
      checkout: checkoutModel({ isVirtual: true, billingAddress: formBilling }),
    });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(40, { isVirtual: true }));

    const event = await payWith(miniCart.wallet('paypal'), {
      billingDetails: { name: 'Ada Lovelace', email: 'ada@example.com', address: { country: 'US' } },
    });

    expect(miniCart.mocks.checkoutApi.setBillingAddress).not.toHaveBeenCalled();
    expect(miniCart.mocks.accountProvider.render).not.toHaveBeenCalled();
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(event.paymentFailed).not.toHaveBeenCalled();
  });

  test('points to checkout, not to a card form, when the payment is not completed', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart, {
      cart: cartModel(40, { isVirtual: true }),
      checkout: checkoutModel({ isVirtual: true, billingAddress: commerceAddress() }),
    });
    miniCart.stripeInstance.confirmPayment.mockResolvedValue({
      paymentIntent: { id: 'pi_1', status: 'requires_payment_method' },
    });

    await payWith(miniCart.wallet('paypal'), {
      billingDetails: { name: 'Ada Lovelace', email: 'ada@example.com' },
    });

    expect(miniCart.mocks.orderApi.placeOrder).not.toHaveBeenCalled();
    expect(miniCart.document.text()).toContain('Please try again or continue to checkout.');
    expect(miniCart.document.text()).not.toContain('card form');
  });

  test('points to checkout, not to a card form, when Express Checkout cannot start', async () => {
    const miniCart = loadMiniCart();
    miniCart.fetch.mockImplementation(async () => ({ ok: false, json: async () => ({}) }));
    await renderAndMount(miniCart);

    expect(miniCart.document.text()).toContain(
      'Express Checkout is unavailable. Please continue to checkout to pay.',
    );
    expect(miniCart.document.text()).not.toContain('card payment form');
  });

  test('takes the Confirmation Token before writing the wallet details to the cart', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart, { cart: cartModel(45) });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));

    await payWith(miniCart.wallet('link'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
        phone: '+49 89 0000000',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    // Link stops answering createConfirmationToken when it comes seconds after Pay.
    const [tokenCall] = miniCart.stripeInstance.createConfirmationToken.mock.invocationCallOrder;
    const { checkoutApi } = miniCart.mocks;
    [
      checkoutApi.setGuestEmailOnCart,
      checkoutApi.setShippingAddress,
      checkoutApi.setShippingMethods,
      checkoutApi.setBillingAddress,
    ].forEach((write) => {
      expect(write).toHaveBeenCalled();
      expect(write.mock.invocationCallOrder[0]).toBeGreaterThan(tokenCall);
    });
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
  });

  test('asks for a phone before writing to the cart when PayPal gives none', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart, { cart: cartModel(45) });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    const paypal = miniCart.wallet('paypal');
    const confirm = {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
        phone: '',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    };

    const first = await payWith(paypal, confirm);

    const { checkoutApi } = miniCart.mocks;
    expect(first.paymentFailed).toHaveBeenCalled();
    expect(checkoutApi.setGuestEmailOnCart).not.toHaveBeenCalled();
    expect(checkoutApi.setShippingAddress).not.toHaveBeenCalled();
    expect(miniCart.mocks.accountApi.getAttributesForm)
      .toHaveBeenCalledWith('customer_register_address');
    expect(miniCart.document.text()).toContain('did not share a phone number');
    const input = miniCart.document.querySelector('#stripe-express-checkout-mini-cart-link-phone');
    expect(input.type).toBe('tel');

    input.value = ' +49 89 1234567 ';
    checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));
    const second = await payWith(paypal, confirm);

    expect(checkoutApi.setShippingAddress).toHaveBeenCalledWith({
      address: expect.objectContaining({ telephone: '+49 89 1234567' }),
    });
    expect(checkoutApi.setBillingAddress).toHaveBeenCalledWith({
      address: expect.objectContaining({ telephone: '+49 89 1234567' }),
    });
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(second.paymentFailed).not.toHaveBeenCalled();
  });

  test('pays without a phone when the store does not require one', async () => {
    const miniCart = loadMiniCart();
    miniCart.mocks.accountApi.getAttributesForm
      .mockResolvedValue([{ code: 'telephone', required: false }]);
    await renderAndMount(miniCart, { cart: cartModel(45) });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));

    const event = await payWith(miniCart.wallet('paypal'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    expect(miniCart.document.querySelector('.stripe-express-checkout-phone')).toBeNull();
    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(event.paymentFailed).not.toHaveBeenCalled();
  });

  test('locks the whole mini-cart panel while a wallet payment runs', async () => {
    const miniCart = loadMiniCart();
    miniCart.host.className = 'minicart-panel';
    await renderAndMount(miniCart);
    const panel = miniCart.host;
    const { handlers } = miniCart.wallet('paypal').element;

    expect(panel.inert).toBe(false);
    await handlers.click(sheetEvent());
    expect(panel.inert).toBe(true);
    expect(panel.attributes['aria-busy']).toBe('true');

    // Closing the wallet sheet unlocks it again.
    handlers.cancel();
    expect(panel.inert).toBe(false);
    expect(panel.attributes['aria-busy']).toBeUndefined();
  });

  test('covers the whole page with a progress overlay from the wallet click until the payment ends', async () => {
    const miniCart = loadMiniCart();
    miniCart.host.className = 'minicart-panel';
    await renderAndMount(miniCart);
    const overlay = () => miniCart.document.querySelector('.stripe-express-checkout-busy');
    const { handlers } = miniCart.wallet('paypal').element;

    expect(overlay()).toBeNull();
    await handlers.click(sheetEvent());
    // The overlay is on the page body, outside the mini-cart panel, so it covers the menu too.
    expect(overlay()).not.toBeNull();
    expect(overlay().parentElement).toBe(miniCart.document.body);
    expect(miniCart.document.text()).toContain('Payment processing');

    handlers.cancel();
    expect(overlay()).toBeNull();
  });

  test('keeps clicks on the progress overlay away from the page, so the open mini-cart stays open', async () => {
    const miniCart = loadMiniCart();
    miniCart.host.className = 'minicart-panel';
    await renderAndMount(miniCart);
    const { handlers } = miniCart.wallet('paypal').element;

    await handlers.click(sheetEvent());
    const overlay = miniCart.document.querySelector('.stripe-express-checkout-busy');
    // The storefront header closes the mini-cart on a document click outside it.
    ['pointerdown', 'mousedown', 'click'].forEach((type) => {
      const event = { type, stopPropagation: jest.fn() };
      overlay.listeners[type](event);
      expect(event.stopPropagation).toHaveBeenCalledTimes(1);
    });
  });

  test('keeps the progress overlay up, with the current step, until the order is placed', async () => {
    const miniCart = loadMiniCart();
    miniCart.host.className = 'minicart-panel';
    miniCart.mocks.accountApi.getAttributesForm
      .mockResolvedValue([{ code: 'telephone', required: false }]);
    await renderAndMount(miniCart, { cart: cartModel(45) });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));
    const overlay = () => miniCart.document.querySelector('.stripe-express-checkout-busy');
    let overlayWhileShowingOrder = null;
    let messageWhileShowingOrder = '';
    miniCart.mocks.onOrderPlaced.mockImplementation(async () => {
      overlayWhileShowingOrder = overlay();
      messageWhileShowingOrder = overlay()?.querySelector('.stripe-express-checkout-busy-message')
        ?.textContent;
    });

    await payWith(miniCart.wallet('paypal'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    // Still covering the page while the placed order is shown, then gone.
    expect(overlayWhileShowingOrder).not.toBeNull();
    expect(messageWhileShowingOrder).toBe('Payment confirmed. We are creating your order.');
    expect(overlay()).toBeNull();
  });

  test('unlocks the mini-cart panel when the payment ends', async () => {
    const miniCart = loadMiniCart();
    miniCart.host.className = 'minicart-panel';
    miniCart.mocks.accountApi.getAttributesForm
      .mockResolvedValue([{ code: 'telephone', required: false }]);
    await renderAndMount(miniCart, { cart: cartModel(45) });
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(45));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));

    await payWith(miniCart.wallet('paypal'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    expect(miniCart.mocks.orderApi.placeOrder).toHaveBeenCalled();
    expect(miniCart.host.inert).toBe(false);
    expect(miniCart.host.attributes['aria-busy']).toBeUndefined();
  });

  test('asks the shopper to approve again when the placed address changes the total', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(47));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));

    // Stripe throws an IntegrationError for paymentFailed() once the payment is submitted.
    const refusedPaymentFailed = jest.fn(() => {
      throw new Error('IntegrationError: Unexpected call to paymentFailed().');
    });
    const event = await payWith(miniCart.wallet('googlePay'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
        phone: '+49 89 0000000',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
      paymentFailed: refusedPaymentFailed,
    });

    // The token was created before the cart writes, so the payment is already submitted.
    expect(event.paymentFailed).not.toHaveBeenCalled();
    // The token is taken before the cart writes but never used for a payment.
    expect(miniCart.fetch).not.toHaveBeenCalledWith(
      'https://commerce-config.example/payment-intent',
      expect.anything(),
    );
    expect(miniCart.stripeInstance.confirmPayment).not.toHaveBeenCalled();
    expect(miniCart.mocks.orderApi.placeOrder).not.toHaveBeenCalled();
    expect(miniCart.document.text()).toContain('The order total changed');
  });
});
