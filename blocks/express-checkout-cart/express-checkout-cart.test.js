/* eslint-env node, jest */

const {
  MINI_CART_ENTRY,
  CART_ENTRY,
  PLACED_ORDER,
  settle,
  cartModel,
  checkoutModel,
  method,
  commerceAddress,
  walletAddress,
  sheetAddress,
  loadSurfaces,
  sheetEvent,
  paymentIntentRequestBodies,
} = require('../express-checkout/testing/surface-harness.js');

const CART_PREFIX = 'stripe-express-checkout-cart-';
const MINI_CART_PREFIX = 'stripe-express-checkout-mini-cart-';

/** A guest cart that already has an address, as after an earlier checkout visit. */
function physicalCheckout() {
  const shipping = {
    ...commerceAddress(),
    selectedShippingMethod: method('flatrate', 'flatrate', 5),
    availableShippingMethods: [method('flatrate', 'flatrate', 5)],
  };
  return checkoutModel({
    email: 'old@example.com',
    billingAddress: commerceAddress(),
    shippingAddresses: [shipping],
  });
}

function addHost(page) {
  const host = page.document.createElement('div');
  page.document.body.appendChild(host);
  return host;
}

/** Load one surface, render it into a host and send the cart and checkout data. */
async function mountCartPage() {
  const page = loadSurfaces({ entries: { cart: CART_ENTRY } });
  page.entryExports.cart.default(page.host, { onOrderPlaced: page.mocks.onOrderPlaced });
  await page.events.emit('cart/initialized', cartModel(45));
  await page.events.emit('checkout/initialized', physicalCheckout());
  await settle();
  return page;
}

/** Load the mini-cart and the cart page on one page, with one event bus and one lock. */
async function mountBoth() {
  const page = loadSurfaces({ entries: { miniCart: MINI_CART_ENTRY, cart: CART_ENTRY } });
  page.entryExports.miniCart.default(addHost(page), { onOrderPlaced: page.mocks.onOrderPlaced });
  page.entryExports.cart.default(addHost(page), { onOrderPlaced: page.mocks.onOrderPlaced });
  await page.events.emit('cart/initialized', cartModel(45));
  await page.events.emit('checkout/initialized', physicalCheckout());
  await settle();
  return page;
}

function confirmPayload() {
  return {
    billingDetails: {
      ...walletAddress('Ada Lovelace', '1 Billing Street'),
      email: 'ada@example.com',
    },
    shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
    shippingRate: { id: 'flatrate:flatrate' },
  };
}

/** Open the sheet of a wallet and choose an address, as before a confirmation. */
async function openSheet(wallet) {
  const { handlers } = wallet.element;
  await handlers.click(sheetEvent());
  if (handlers.shippingaddresschange && wallet.options.shippingAddressRequired) {
    await handlers.shippingaddresschange(sheetEvent({ address: sheetAddress() }));
  }
}

/** Make the next Confirmation Token wait, and return the function that delivers it. */
function holdNextToken(page) {
  let deliver;
  page.stripeInstance.createConfirmationToken.mockImplementationOnce(
    () => new Promise((resolve) => {
      deliver = () => resolve({ confirmationToken: { id: 'ctoken_held' } });
    }),
  );
  return () => deliver();
}

describe('express-checkout-cart EDS block', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  test('mounts its wallets in containers with the cart-page prefix', async () => {
    const page = await mountCartPage();

    expect(page.wallets.length).toBeGreaterThan(0);
    expect(page.wallets.every(({ element }) => element.selector.startsWith(`#${CART_PREFIX}`)))
      .toBe(true);
    expect(page.document.querySelector(`#${CART_PREFIX}link`)).not.toBeNull();
  });

  test('renders nothing on the checkout page', async () => {
    const page = loadSurfaces({ checkoutPage: true, entries: { cart: CART_ENTRY } });
    page.entryExports.cart.default(page.host);
    await page.events.emit('cart/initialized', cartModel(45));
    await page.events.emit('checkout/initialized', physicalCheckout());
    await settle();

    expect(page.wallets).toHaveLength(0);
    expect(page.host.children).toHaveLength(0);
  });

  test('shows the placed order through the host callback', async () => {
    const page = await mountCartPage();
    const wallet = page.walletIn(CART_PREFIX, 'paypal');
    await openSheet(wallet);
    const event = sheetEvent(confirmPayload());

    await wallet.element.handlers.confirm(event);
    await settle();

    expect(page.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(page.mocks.onOrderPlaced).toHaveBeenCalledWith(PLACED_ORDER);
    expect(event.paymentFailed).not.toHaveBeenCalled();
  });

  test('names the cart surface in the PaymentIntent request', async () => {
    const page = await mountCartPage();
    const wallet = page.walletIn(CART_PREFIX, 'paypal');
    await openSheet(wallet);

    await wallet.element.handlers.confirm(sheetEvent(confirmPayload()));
    await settle();

    expect(paymentIntentRequestBodies(page.fetch)).toEqual([
      expect.objectContaining({ expressCheckoutSurface: 'cart' }),
    ]);
  });
});

describe('the mini-cart and the cart page on one page', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  test('mount their wallets in separate containers', async () => {
    const page = await mountBoth();

    const cartWallets = page.wallets.filter(({ element }) => element.selector.startsWith(`#${CART_PREFIX}`));
    const miniCartWallets = page.wallets.filter(({ element }) => element.selector.startsWith(`#${MINI_CART_PREFIX}`));
    expect(cartWallets.length).toBeGreaterThan(0);
    expect(miniCartWallets).toHaveLength(cartWallets.length);
    expect(cartWallets.length + miniCartWallets.length).toBe(page.wallets.length);
    expect(page.document.querySelector(`#${CART_PREFIX}paypal`)).not.toBeNull();
    expect(page.document.querySelector(`#${MINI_CART_PREFIX}paypal`)).not.toBeNull();
  });

  test('let one surface confirm while the other is rejected, with one order placed', async () => {
    const page = await mountBoth();
    const cartWallet = page.walletIn(CART_PREFIX, 'paypal');
    const miniCartWallet = page.walletIn(MINI_CART_PREFIX, 'paypal');
    const deliverToken = holdNextToken(page);
    await openSheet(cartWallet);
    await openSheet(miniCartWallet);

    const cartEvent = sheetEvent(confirmPayload());
    const cartConfirmation = cartWallet.element.handlers.confirm(cartEvent);
    await settle();
    const miniCartEvent = sheetEvent(confirmPayload());
    const rejected = await miniCartWallet.element.handlers.confirm(miniCartEvent);

    expect(rejected).toBe(false);
    expect(miniCartEvent.paymentFailed).toHaveBeenCalled();
    expect(page.document.text()).toContain('Another Express Checkout payment is in progress for this cart.');
    expect(page.mocks.orderApi.placeOrder).not.toHaveBeenCalled();

    deliverToken();
    await cartConfirmation;
    await settle();

    expect(cartEvent.paymentFailed).not.toHaveBeenCalled();
    expect(page.mocks.orderApi.placeOrder).toHaveBeenCalledTimes(1);
    expect(page.mocks.onOrderPlaced).toHaveBeenCalledTimes(1);
  });

  test('keep the other surface from refreshing until the lock is released, then refresh it', async () => {
    const page = await mountBoth();
    const cartWallet = page.walletIn(CART_PREFIX, 'paypal');
    const miniCartWallet = page.walletIn(MINI_CART_PREFIX, 'paypal');
    const deliverToken = holdNextToken(page);
    await openSheet(cartWallet);
    const confirmation = cartWallet.element.handlers.confirm(sheetEvent(confirmPayload()));
    await settle();
    const updatesBefore = miniCartWallet.elements.update.mock.calls.length;

    await page.events.emit('cart/data', cartModel(60));

    // The cart page is writing to the shared cart: the mini-cart waits.
    expect(miniCartWallet.elements.update.mock.calls).toHaveLength(updatesBefore);

    deliverToken();
    await confirmation;
    await settle();

    // After the release the mini-cart shows the current total.
    expect(miniCartWallet.elements.update.mock.calls.length).toBeGreaterThan(updatesBefore);
  });

  test('let the other surface pay after a failed confirmation released the lock', async () => {
    const page = await mountBoth();
    const cartWallet = page.walletIn(CART_PREFIX, 'paypal');
    const miniCartWallet = page.walletIn(MINI_CART_PREFIX, 'paypal');
    page.stripeInstance.createConfirmationToken.mockResolvedValueOnce({
      error: { message: 'The wallet could not be confirmed.' },
    });
    await openSheet(cartWallet);
    await openSheet(miniCartWallet);

    const failedEvent = sheetEvent(confirmPayload());
    await cartWallet.element.handlers.confirm(failedEvent);
    await settle();
    const miniCartEvent = sheetEvent(confirmPayload());
    await miniCartWallet.element.handlers.confirm(miniCartEvent);
    await settle();

    expect(failedEvent.paymentFailed).toHaveBeenCalled();
    expect(miniCartEvent.paymentFailed).not.toHaveBeenCalled();
    expect(page.mocks.orderApi.placeOrder).toHaveBeenCalledTimes(1);
  });
});
