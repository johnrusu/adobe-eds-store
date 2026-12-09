/* eslint-env node, jest */

const {
  MINI_CART_ENTRY,
  PRODUCT_ENTRY,
  PLACED_ORDER,
  settle,
  commerceAddress,
  method,
  cartModel,
  checkoutModel,
  loadSurfaces,
  sheetAddress,
  sheetEvent,
  walletAddress,
  paymentIntentRequestBodies,
} = require('../express-checkout/testing/surface-harness.js');

const PRODUCT_PREFIX = 'stripe-express-checkout-product-';
const MINI_CART_PREFIX = 'stripe-express-checkout-mini-cart-';
const INIT_PARAMS_URL = 'https://commerce-config.example/init-params';
const PRODUCT_INIT_PARAMS = Object.freeze({
  publishableKey: 'pk_test_product',
  options: {},
  expressCheckout: { locations: ['checkout', 'cart', 'mini-cart', 'product'] },
  stripeEnabled: true,
});

/** Product the product details Drop-in shows. */
function product(overrides = {}) {
  return {
    sku: 'MB01',
    name: 'Bag',
    inStock: true,
    prices: { final: { amount: 25, currency: 'USD' } },
    ...overrides,
  };
}

/** A cart item of the shown product. */
function productItem(uid, quantity, optionsUIDs = null, rowTotal = 25 * quantity) {
  return {
    uid,
    sku: 'MB01',
    topLevelSku: 'MB01',
    quantity,
    selectedOptionsUIDs: optionsUIDs,
    rowTotal: { value: rowTotal, currency: 'USD' },
  };
}

/** Commerce GraphQL answer of the product facts query. */
function productFacts(typename, extra = {}) {
  return { data: { products: { items: [{ __typename: typename, sku: 'MB01', ...extra }] } } };
}

/**
 * Load a product page with the product block (and optionally the mini-cart), show the
 * product and let the surfaces mount.
 * @param {Object} [options] Page options.
 * @returns {Promise<Object>} The page.
 */
async function openProductPage({
  initParams = PRODUCT_INIT_PARAMS,
  search = '',
  facts = productFacts('SimpleProduct', { options: [] }),
  shownProduct = product(),
  values = { sku: 'MB01', quantity: 2 },
  valid = true,
  withMiniCart = false,
  cart = null,
} = {}) {
  const entries = withMiniCart
    ? { product: PRODUCT_ENTRY, miniCart: MINI_CART_ENTRY }
    : { product: PRODUCT_ENTRY };
  const page = loadSurfaces({ entries, initParams, search });
  page.mocks.cartApi.fetchGraphQl.mockResolvedValue(facts);
  page.mocks.pdpApi.getProductConfigurationValues.mockImplementation(() => values);
  page.mocks.pdpApi.isProductConfigurationValid.mockImplementation(() => valid);
  // The checkout Drop-in answers initializeCheckout with the cart's checkout data.
  page.mocks.checkoutApi.initializeCheckout.mockImplementation(async (cartData) => {
    await page.events.emit('checkout/updated', checkoutModel({ id: cartData.id }));
  });
  page.productHost = page.document.createElement('div');
  page.document.body.appendChild(page.productHost);
  if (cart) {
    await page.events.emit('cart/initialized', cart);
    await page.events.emit('checkout/initialized', checkoutModel());
  }
  await page.events.emit('pdp/data', shownProduct);
  page.entryExports.product.default(page.productHost, {
    initParamsUrl: INIT_PARAMS_URL,
    onOrderPlaced: page.mocks.onOrderPlaced,
  });
  if (withMiniCart) {
    page.miniCartHost = page.document.createElement('div');
    page.document.body.appendChild(page.miniCartHost);
    page.entryExports.miniCart.default(page.miniCartHost, {
      onOrderPlaced: page.mocks.onOrderPlaced,
    });
  }
  await settle();
  await settle();
  return page;
}

/** Wallets mounted by the product block. */
function productWallets(page) {
  return page.wallets.filter(({ element }) => element.selector?.startsWith(`#${PRODUCT_PREFIX}`));
}

function confirmPayload() {
  return {
    billingDetails: {
      ...walletAddress('Ada Lovelace', '1 Billing Street'),
      email: 'ada@example.com',
      phone: '+44 20 0000 0000',
    },
    shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
    shippingRate: { id: 'flatrate:flatrate' },
  };
}

describe('express-checkout-product EDS block', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  test('mounts on a first visit without a cart, with the estimated amount', async () => {
    const page = await openProductPage();

    expect(page.fetch).toHaveBeenCalledWith(`${INIT_PARAMS_URL}?storeCode=default`, expect.anything());
    expect(productWallets(page).length).toBeGreaterThan(0);
    expect(page.stripeInstance.elements).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 5000, currency: 'usd' }),
    );
    expect(page.mocks.cartApi.fetchGraphQl).toHaveBeenCalledWith(
      expect.stringContaining('StripeExpressCheckoutProduct'),
      { variables: { sku: 'MB01' } },
    );
  });

  test('reuses the init-params response of the browser session', async () => {
    const page = loadSurfaces({ entries: { product: PRODUCT_ENTRY } });
    page.sessionStore.set(
      'stripe-express-checkout-init-params:default',
      JSON.stringify(PRODUCT_INIT_PARAMS),
    );
    page.mocks.pdpApi.getProductConfigurationValues.mockImplementation(() => ({ sku: 'MB01', quantity: 1 }));
    await page.events.emit('pdp/data', product());
    page.entryExports.product.default(page.host, { initParamsUrl: INIT_PARAMS_URL });
    await settle();
    await settle();

    expect(page.fetch).not.toHaveBeenCalled();
    expect(productWallets(page).length).toBeGreaterThan(0);
  });

  test.each([
    ['the product location is not selected', { ...PRODUCT_INIT_PARAMS, expressCheckout: { locations: ['checkout', 'cart', 'mini-cart'] } }],
    ['Stripe is disabled for the store view', { ...PRODUCT_INIT_PARAMS, stripeEnabled: false }],
    ['the App Builder app predates the product page', { publishableKey: 'pk_test_old', options: {} }],
  ])('shows no product wallets, and the mini-cart wallets, when %s', async (_label, initParams) => {
    const page = await openProductPage({
      initParams,
      withMiniCart: true,
      cart: cartModel(45, { items: [] }),
    });

    expect(productWallets(page)).toHaveLength(0);
    expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBeDefined();
  });

  test('keeps the mini-cart wallets hidden while the product wallets show', async () => {
    const page = await openProductPage({ withMiniCart: true, cart: cartModel(45, { items: [] }) });

    expect(productWallets(page).length).toBeGreaterThan(0);
    expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBeUndefined();
  });

  test('renders nothing in the edit mode, and the mini-cart shows its wallets', async () => {
    const page = await openProductPage({
      search: '?itemUid=item_1',
      withMiniCart: true,
      cart: cartModel(45, { items: [] }),
    });

    expect(page.productHost.children).toHaveLength(0);
    expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBeDefined();
  });

  test.each([
    ['a bundle product', productFacts('BundleProduct', { options: [] })],
    ['a grouped product', productFacts('GroupedProduct')],
    ['a product with a required customizable option', productFacts('SimpleProduct', { options: [{ required: true }] })],
    ['a downloadable product with links sold separately', productFacts('DownloadableProduct', { options: [], links_purchased_separately: 1 })],
    ['a product whose facts could not be read', { errors: [{ message: 'boom' }] }],
  ])('shows no wallets for %s', async (_label, facts) => {
    const page = await openProductPage({
      facts,
      withMiniCart: true,
      cart: cartModel(45, { items: [] }),
    });

    expect(productWallets(page)).toHaveLength(0);
    expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBeDefined();
  });

  test('shows no wallets for an out-of-stock product', async () => {
    const page = await openProductPage({ shownProduct: product({ inStock: false }) });

    expect(productWallets(page)).toHaveLength(0);
  });

  test('keeps the wallets shut until the options are chosen', async () => {
    const page = await openProductPage({ valid: false });
    const gate = page.document.querySelector('.stripe-express-checkout-gate');

    expect(productWallets(page).length).toBeGreaterThan(0);
    expect(gate.hidden).toBe(false);

    await gate.listeners.click();
    expect(page.mocks.UI.render).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        heading: 'Before you pay',
        type: 'warning',
        description: 'Please choose the product options, then pay with your wallet.',
      }),
    );
  });

  test('removes the options hint once the selection is complete', async () => {
    const page = await openProductPage({ valid: false });
    const gate = page.document.querySelector('.stripe-express-checkout-gate');
    const status = page.productHost.querySelector('.stripe-express-checkout-status');
    await gate.listeners.click();
    expect(status.children).toHaveLength(1);

    page.mocks.pdpApi.isProductConfigurationValid.mockImplementation(() => true);
    await page.events.emit('pdp/valid', true);

    expect(status.children).toHaveLength(0);
    expect(gate.hidden).toBe(true);
  });

  test('shows no wallets when the product price is in another currency than the cart', async () => {
    const page = await openProductPage({
      cart: cartModel(45, { items: [] }),
      shownProduct: product({ prices: { final: { amount: 25, currency: 'EUR' } } }),
    });

    expect(productWallets(page)).toHaveLength(0);
  });

  test('asks virtual products for no shipping address', async () => {
    const page = await openProductPage({
      facts: productFacts('VirtualProduct', { options: [] }),
    });

    expect(page.walletIn(PRODUCT_PREFIX, 'paypal').options.shippingAddressRequired).toBe(false);
  });

  test('adds the product after the click and pays the new cart', async () => {
    const page = await openProductPage();
    // Same total as the harness's shipping estimate for the wallet address.
    const newCart = cartModel(45, { items: [productItem('item_1', 2)] });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(newCart);
    // Commerce returns the cart with the wallet's addresses once they are written.
    page.mocks.checkoutApi.initializeCheckout.mockImplementation(async (cartData) => {
      await page.events.emit('checkout/updated', checkoutModel({
        id: cartData.id,
        billingAddress: commerceAddress(),
        shippingAddresses: [{
          ...commerceAddress(),
          selectedShippingMethod: method('flatrate', 'flatrate', 5),
          availableShippingMethods: [method('flatrate', 'flatrate', 5)],
        }],
      }));
    });
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');
    const click = sheetEvent();

    await wallet.element.handlers.click(click);
    expect(click.resolve).toHaveBeenCalled();
    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledWith([{ sku: 'MB01', quantity: 2 }]);

    const addressChange = sheetEvent({ address: sheetAddress() });
    await wallet.element.handlers.shippingaddresschange(addressChange);
    expect(addressChange.resolve).toHaveBeenCalled();
    expect(page.mocks.checkoutApi.initializeCheckout).toHaveBeenCalledWith(newCart);

    const confirm = sheetEvent(confirmPayload());
    await wallet.element.handlers.confirm(confirm);
    await settle();

    expect(paymentIntentRequestBodies(page.fetch)[0]).toEqual(
      expect.objectContaining({ cartId: 'cart_1', expressCheckoutSurface: 'product' }),
    );
    expect(page.mocks.orderApi.placeOrder).toHaveBeenCalledWith('cart_1');
    expect(page.mocks.onOrderPlaced).toHaveBeenCalledWith(PLACED_ORDER);
    expect(confirm.paymentFailed).not.toHaveBeenCalled();
  });

  test('replaces every item of the product, adding the new selection first', async () => {
    const cart = cartModel(70, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 1, { Size: 'size-m' }),
      ],
    });
    const page = await openProductPage({
      cart,
      values: { sku: 'MB01', quantity: 1, optionsUIDs: ['size-l'] },
    });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(cartModel(95, { items: [] }));
    page.mocks.cartApi.updateProductsFromCart.mockResolvedValue(cartModel(45, { items: [] }));

    await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledWith([
      { sku: 'MB01', quantity: 1, optionsUIDs: ['size-l'] },
    ]);
    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledWith([
      { uid: 'item_s', quantity: 0 },
      { uid: 'item_m', quantity: 0 },
    ]);
    expect(page.mocks.cartApi.addProductsToCart.mock.invocationCallOrder[0])
      .toBeLessThan(page.mocks.cartApi.updateProductsFromCart.mock.invocationCallOrder[0]);
  });

  test('keeps the item with the same options, sets its quantity and removes the others in one update', async () => {
    const cart = cartModel(70, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 1, { Size: 'size-m' }),
      ],
    });
    const page = await openProductPage({
      cart,
      values: { sku: 'MB01', quantity: 3, optionsUIDs: ['size-m'] },
    });
    page.mocks.cartApi.updateProductsFromCart.mockResolvedValue(cartModel(95, { items: [] }));

    await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.addProductsToCart).not.toHaveBeenCalled();
    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledTimes(1);
    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledWith([
      { uid: 'item_m', quantity: 3 },
      { uid: 'item_s', quantity: 0 },
    ]);
  });

  test('estimates the cart total minus the product items plus the selection', async () => {
    const cart = cartModel(70, { items: [productItem('item_s', 1, { Size: 'size-s' })] });
    await openProductPage({
      cart,
      values: { sku: 'MB01', quantity: 2, optionsUIDs: ['size-m'] },
    }).then((page) => {
      // 70 - 25 + 2 x 25
      expect(page.stripeInstance.elements).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 9500 }),
      );
    });
  });

  test('pays the cart total, with its rows and without a new add, when the cart holds the selection', async () => {
    // The row total (60) differs from the catalog price x quantity (50), as with a priced
    // option: the estimate rule would ask for a second authorization again and again.
    const cart = cartModel(60, { items: [productItem('item_1', 2, null, 60)] });
    const page = await openProductPage({ cart });

    expect(page.stripeInstance.elements).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 6000 }),
    );
    expect(productWallets(page)[0].options.lineItems.length).toBeGreaterThan(0);

    await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.addProductsToCart).not.toHaveBeenCalled();
    expect(page.mocks.cartApi.updateProductsFromCart).not.toHaveBeenCalled();
  });

  test('rejects the shipping event when the product could not be added', async () => {
    const page = await openProductPage();
    page.mocks.cartApi.addProductsToCart.mockRejectedValue(new Error('Out of stock'));
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    const addressChange = sheetEvent({ address: sheetAddress() });
    await wallet.element.handlers.shippingaddresschange(addressChange);

    expect(addressChange.reject).toHaveBeenCalled();
    expect(page.mocks.checkoutApi.estimateShippingMethods).not.toHaveBeenCalled();
  });

  test('fails the payment before any ConfirmationToken when the product could not be added', async () => {
    const page = await openProductPage({
      facts: productFacts('VirtualProduct', { options: [] }),
    });
    page.mocks.cartApi.addProductsToCart.mockRejectedValue(new Error('Out of stock'));
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    const confirm = sheetEvent(confirmPayload());
    await wallet.element.handlers.confirm(confirm);
    await settle();

    expect(confirm.paymentFailed).toHaveBeenCalledWith({ reason: 'fail' });
    expect(page.stripeInstance.createConfirmationToken).not.toHaveBeenCalled();
    expect(page.mocks.UI.render).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        description: 'The product could not be added to the cart. Please try again.',
      }),
    );
  });

  test('fails the payment before any ConfirmationToken when the new cart does not offer Stripe', async () => {
    const page = await openProductPage({
      facts: productFacts('VirtualProduct', { options: [] }),
    });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(
      cartModel(50, { isVirtual: true, items: [productItem('item_1', 2)] }),
    );
    page.mocks.checkoutApi.initializeCheckout.mockImplementation(async (cartData) => {
      await page.events.emit('checkout/updated', checkoutModel({
        id: cartData.id,
        availablePaymentMethods: [{ code: 'checkmo' }],
      }));
    });
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    const confirm = sheetEvent(confirmPayload());
    await wallet.element.handlers.confirm(confirm);
    await settle();

    expect(confirm.paymentFailed).toHaveBeenCalledWith({ reason: 'fail' });
    expect(page.stripeInstance.createConfirmationToken).not.toHaveBeenCalled();
  });
});
