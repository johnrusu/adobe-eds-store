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

/** Keep the cart's lines as added by earlier wallet clicks in this browser session. */
function walletAdded(lines, cartId = 'cart_1') {
  return (page) => page.sessionStore.set('stripe-express-checkout-wallet-lines', JSON.stringify({
    cartId,
    contents: JSON.stringify(lines.map(([uid, quantity]) => `${uid}:${quantity}`).sort()),
    products: {
      MB01: lines.map(([uid, quantity]) => ({
        uid, quantity, selection: '', added: true,
      })),
    },
  }));
}

/**
 * Make the cart Drop-in of a page work on one cart, as Commerce does: an add makes a line
 * or joins the line with the same options, and quantity 0 removes a line.
 * @returns {Object} The cart, and what the shopper does with Add to Cart.
 */
function useWorkingCart(page, items = []) {
  let lines = items;
  let nextUid = 1;
  const read = () => cartModel(
    20 + lines.reduce((sum, item) => sum + item.rowTotal.value, 0),
    { items: lines },
  );
  const add = ({ quantity, optionsUIDs = [] }) => {
    const same = lines.find((item) => (
      Object.values(item.selectedOptionsUIDs || {}).join() === optionsUIDs.join()
    ));
    if (same) {
      lines = lines.map((item) => (item === same
        ? productItem(item.uid, item.quantity + quantity, item.selectedOptionsUIDs)
        : item));
      return;
    }
    lines = [...lines, productItem(`line_${nextUid}`, quantity, { ...optionsUIDs })];
    nextUid += 1;
  };
  const answer = async () => {
    await page.events.emit('cart/data', read());
    return read();
  };
  page.mocks.cartApi.addProductsToCart.mockImplementation(async ([item]) => {
    add(item);
    return answer();
  });
  page.mocks.cartApi.updateProductsFromCart.mockImplementation(async (changes) => {
    lines = lines
      .map((item) => {
        const change = changes.find(({ uid }) => uid === item.uid);
        return change
          ? productItem(item.uid, change.quantity, item.selectedOptionsUIDs)
          : item;
      })
      .filter((item) => item.quantity > 0);
    return answer();
  });
  return {
    addToCart: async (option, quantity = 1) => {
      add({ quantity, optionsUIDs: [option] });
      await answer();
    },
    addOtherProduct: async () => {
      lines = [...lines, {
        ...productItem('line_other', 1, { option: 'other' }), sku: 'MB02', topLevelSku: 'MB02',
      }];
      await answer();
    },
    contents: () => lines.map((item) => `${Object.values(item.selectedOptionsUIDs).join()} x${item.quantity}`),
    total: () => read().total.includingTax.value * 100,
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
  prepare = null,
} = {}) {
  const entries = withMiniCart
    ? { product: PRODUCT_ENTRY, miniCart: MINI_CART_ENTRY }
    : { product: PRODUCT_ENTRY };
  const page = loadSurfaces({ entries, initParams, search });
  // For example, make init-params or Stripe fail before the block renders.
  prepare?.(page);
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

  describe('init-params cache', () => {
    const CACHE_KEY = 'stripe-express-checkout-init-params:default';
    const TEN_MINUTES = 10 * 60 * 1000;

    /** Open a product page with a session cache entry. */
    async function openWithCachedEntry(entry) {
      const page = loadSurfaces({
        entries: { product: PRODUCT_ENTRY },
        initParams: PRODUCT_INIT_PARAMS,
      });
      page.sessionStore.set(CACHE_KEY, JSON.stringify(entry));
      page.mocks.pdpApi.getProductConfigurationValues.mockImplementation(() => ({ sku: 'MB01', quantity: 1 }));
      await page.events.emit('pdp/data', product());
      page.entryExports.product.default(page.host, { initParamsUrl: INIT_PARAMS_URL });
      await settle();
      await settle();
      return page;
    }

    test('reuses a response cached less than ten minutes ago', async () => {
      const page = await openWithCachedEntry({
        savedAt: Date.now() - TEN_MINUTES + 60000,
        initParams: PRODUCT_INIT_PARAMS,
      });

      expect(page.fetch).not.toHaveBeenCalled();
      expect(productWallets(page).length).toBeGreaterThan(0);
    });

    test.each([
      ['older than ten minutes', { savedAt: Date.now() - TEN_MINUTES - 1000, initParams: PRODUCT_INIT_PARAMS }],
      ['saved before the cache had a save time', PRODUCT_INIT_PARAMS],
      ['saved in the future', { savedAt: Date.now() + TEN_MINUTES, initParams: PRODUCT_INIT_PARAMS }],
    ])('loads init-params again when the cached response is %s', async (_label, entry) => {
      const page = await openWithCachedEntry(entry);

      expect(page.fetch).toHaveBeenCalledWith(`${INIT_PARAMS_URL}?storeCode=default`, expect.anything());
      const saved = JSON.parse(page.sessionStore.get(CACHE_KEY));
      expect(saved.initParams).toEqual(PRODUCT_INIT_PARAMS);
      expect(Math.abs(Date.now() - saved.savedAt)).toBeLessThan(60000);
    });

    test('shows a location the merchant turned on, once the cached refusal expires', async () => {
      const page = await openWithCachedEntry({
        savedAt: Date.now() - TEN_MINUTES - 1000,
        initParams: { ...PRODUCT_INIT_PARAMS, expressCheckout: { locations: ['cart'] } },
      });

      expect(productWallets(page).length).toBeGreaterThan(0);
    });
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

  describe('after a failed mount', () => {
    const PRODUCT_INIT_PARAMS_REQUEST = `${INIT_PARAMS_URL}?storeCode=default`;
    const CACHE_KEY = 'stripe-express-checkout-init-params:default';

    /** Requests of the product block's init-params. */
    function productInitParamsRequests(page) {
      return page.fetch.mock.calls.filter(([url]) => url === PRODUCT_INIT_PARAMS_REQUEST);
    }

    /** Run the product page events that synchronize the product block. */
    async function changeSelection(page) {
      await page.events.emit('pdp/values', { sku: 'MB01', quantity: 3 });
      await page.events.emit('pdp/valid', true);
      await page.events.emit('cart/data', cartModel(45, { items: [] }));
    }

    test('frees the page for good when init-params fails, and loads it once', async () => {
      const page = await openProductPage({
        withMiniCart: true,
        cart: cartModel(45, { items: [] }),
        prepare: ({ fetch }) => {
          const answer = fetch.getMockImplementation();
          fetch.mockImplementation(async (url, ...rest) => (url === PRODUCT_INIT_PARAMS_REQUEST
            ? { ok: false, status: 500, json: async () => ({}) }
            : answer(url, ...rest)));
        },
      });
      const miniCartWallet = page.walletIn(MINI_CART_PREFIX, 'paypal');

      expect(productWallets(page)).toHaveLength(0);
      expect(miniCartWallet).toBeDefined();

      await changeSelection(page);

      expect(productInitParamsRequests(page)).toHaveLength(1);
      expect(productWallets(page)).toHaveLength(0);
      expect(miniCartWallet.element.destroy).not.toHaveBeenCalled();
      expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBe(miniCartWallet);
    });

    test('frees the page for good when Stripe fails, and drops the cached init-params', async () => {
      const page = await openProductPage({
        withMiniCart: true,
        cart: cartModel(45, { items: [] }),
        prepare: ({ stripeInstance }) => {
          stripeInstance.elements.mockImplementationOnce(() => {
            throw new Error('Stripe.js is blocked');
          });
        },
      });
      const miniCartWallet = page.walletIn(MINI_CART_PREFIX, 'paypal');

      expect(productWallets(page)).toHaveLength(0);
      expect(miniCartWallet).toBeDefined();
      expect(page.sessionStore.has(CACHE_KEY)).toBe(false);

      await changeSelection(page);

      expect(productInitParamsRequests(page)).toHaveLength(1);
      expect(productWallets(page)).toHaveLength(0);
      expect(miniCartWallet.element.destroy).not.toHaveBeenCalled();
      expect(page.walletIn(MINI_CART_PREFIX, 'paypal')).toBe(miniCartWallet);
    });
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

  test('adds the product once when the shopper clicks again while the first add runs', async () => {
    const page = await openProductPage();
    const newCart = cartModel(45, { items: [productItem('item_1', 2)] });
    let finishAdd;
    page.mocks.cartApi.addProductsToCart.mockImplementation(() => new Promise((resolve) => {
      finishAdd = () => resolve(newCart);
    }));
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    await settle();
    await wallet.element.handlers.cancel?.({});
    await wallet.element.handlers.click(sheetEvent());
    await settle();
    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledTimes(1);

    finishAdd();
    await settle();
    await settle();

    // The second click finds the selection in the cart: nothing more to add or change.
    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledTimes(1);
    expect(page.mocks.cartApi.updateProductsFromCart).not.toHaveBeenCalled();
  });

  test('replaces every line earlier wallet clicks added, adding the new selection first', async () => {
    const cart = cartModel(70, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 1, { Size: 'size-m' }),
      ],
    });
    const page = await openProductPage({
      cart,
      prepare: walletAdded([['item_s', 1], ['item_m', 1]]),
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

  test('keeps the line of the wallet with the same options, sets its quantity and removes its other lines in one update', async () => {
    const cart = cartModel(70, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 1, { Size: 'size-m' }),
      ],
    });
    const page = await openProductPage({
      cart,
      prepare: walletAdded([['item_s', 1], ['item_m', 1]]),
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

  test('keeps the line of the wallet Commerce joined the selection to, instead of removing it', async () => {
    // The page lists a customizable option the cart item does not show, so the selection
    // seems new; Commerce joins it to item_m.
    const cart = cartModel(70, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 1, { Size: 'size-m' }),
      ],
    });
    const page = await openProductPage({
      cart,
      prepare: walletAdded([['item_s', 1], ['item_m', 1]]),
      values: { sku: 'MB01', quantity: 2, optionsUIDs: ['size-m', 'gift-box'] },
    });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(cartModel(120, {
      items: [
        productItem('item_s', 1, { Size: 'size-s' }),
        productItem('item_m', 3, { Size: 'size-m' }),
      ],
    }));
    page.mocks.cartApi.updateProductsFromCart.mockResolvedValue(cartModel(50, {
      items: [productItem('item_m', 2, { Size: 'size-m' })],
    }));

    await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledTimes(1);
    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledWith([
      { uid: 'item_m', quantity: 2 },
      { uid: 'item_s', quantity: 0 },
    ]);
  });

  test('adds a selection with entered options, and removes the earlier line of the wallet once a new line exists', async () => {
    const cart = cartModel(45, { items: [productItem('item_m', 1, { Size: 'size-m' })] });
    const enteredOptions = [{ uid: 'engraving', value: 'Ana' }];
    const page = await openProductPage({
      cart,
      prepare: walletAdded([['item_m', 1]]),
      values: {
        sku: 'MB01', quantity: 1, optionsUIDs: ['size-m'], enteredOptions,
      },
    });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(cartModel(70, {
      items: [
        productItem('item_m', 1, { Size: 'size-m' }),
        productItem('item_m_engraved', 1, { Size: 'size-m' }),
      ],
    }));
    page.mocks.cartApi.updateProductsFromCart.mockResolvedValue(cartModel(45, {
      items: [productItem('item_m_engraved', 1, { Size: 'size-m' })],
    }));

    await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledWith([
      {
        sku: 'MB01', quantity: 1, optionsUIDs: ['size-m'], enteredOptions,
      },
    ]);
    expect(page.mocks.cartApi.updateProductsFromCart).toHaveBeenCalledWith([
      { uid: 'item_m', quantity: 0 },
    ]);
  });

  test('estimates the cart total minus the earlier line of the wallet plus the selection', async () => {
    const cart = cartModel(70, { items: [productItem('item_s', 1, { Size: 'size-s' })] });
    await openProductPage({
      cart,
      prepare: walletAdded([['item_s', 1]]),
      values: { sku: 'MB01', quantity: 2, optionsUIDs: ['size-m'] },
    }).then((page) => {
      // 70 - 25 + 2 x 25
      expect(page.stripeInstance.elements).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 9500 }),
      );
    });
  });

  describe('items the shopper added', () => {
    /** A product page whose selection the test changes, on a working cart. */
    async function openWithOptions() {
      const values = { sku: 'MB01', quantity: 1, optionsUIDs: ['a-b'] };
      const page = await openProductPage({ values, cart: cartModel(20, { items: [] }) });
      const cart = useWorkingCart(page);
      return {
        page,
        cart,
        payWith: async (option, quantity = 1) => {
          Object.assign(values, { optionsUIDs: [option], quantity });
          await page.events.emit('pdp/values', values);
          const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');
          const { elements } = page.stripeInstance;
          const { update } = elements.mock.results.at(-1).value;
          const amounts = [...elements.mock.calls, ...update.mock.calls]
            .map(([options]) => options.amount)
            .filter((amount) => amount !== undefined);
          await wallet.element.handlers.click(sheetEvent());
          await settle();
          await settle();
          // Close the wallet without paying.
          await wallet.element.handlers.cancel?.({});
          await settle();
          return amounts.at(-1);
        },
      };
    }

    test('a second wallet click with other options replaces the first one', async () => {
      const { cart, payWith } = await openWithOptions();

      await payWith('a-b');
      await payWith('b-a');

      expect(cart.contents()).toEqual(['b-a x1']);
    });

    test('a wallet click keeps the same product added with other options', async () => {
      const { page, cart, payWith } = await openWithOptions();
      await cart.addToCart('a-b');
      await cart.addToCart('b-a');

      await payWith('b-a');

      expect(cart.contents()).toEqual(['a-b x1', 'b-a x1']);
      expect(page.mocks.cartApi.addProductsToCart).not.toHaveBeenCalled();
      expect(page.mocks.cartApi.updateProductsFromCart).not.toHaveBeenCalled();
    });

    test('later wallet clicks replace only the line of the wallet', async () => {
      const { cart, payWith } = await openWithOptions();
      await cart.addToCart('a-b');

      await payWith('b-a');
      expect(cart.contents()).toEqual(['a-b x1', 'b-a x1']);

      await payWith('c-d');
      expect(cart.contents()).toEqual(['a-b x1', 'c-d x1']);

      await payWith('a-b');
      expect(cart.contents()).toEqual(['a-b x1']);
    });

    test('a wallet line the shopper adds more of becomes theirs', async () => {
      const { cart, payWith } = await openWithOptions();
      await payWith('a-b');
      await cart.addToCart('a-b');

      await payWith('b-a');

      expect(cart.contents()).toEqual(['a-b x2', 'b-a x1']);
    });

    test('a wallet line stays once the shopper uses Add to Cart with other options', async () => {
      const { cart, payWith } = await openWithOptions();
      await payWith('a-b');
      await cart.addToCart('b-a');

      expect(await payWith('b-a')).toBe(cart.total());
      expect(cart.contents()).toEqual(['a-b x1', 'b-a x1']);

      // The next wallet line is the wallet's again; the lines before it are the shopper's.
      expect(await payWith('c-d')).toBe(cart.total());
      expect(cart.contents()).toEqual(['a-b x1', 'b-a x1', 'c-d x1']);
      expect(await payWith('e-f')).toBe(cart.total());
      expect(cart.contents()).toEqual(['a-b x1', 'b-a x1', 'e-f x1']);
    });

    test('a wallet line stays once the shopper adds another product', async () => {
      const { cart, payWith } = await openWithOptions();
      await payWith('a-b');
      await cart.addOtherProduct();

      await payWith('b-a');

      expect(cart.contents()).toEqual(['a-b x1', 'other x1', 'b-a x1']);
    });

    test('a wallet click raises the quantity of their line, and never lowers it', async () => {
      const { cart, payWith } = await openWithOptions();
      await cart.addToCart('a-b', 2);

      await payWith('a-b', 1);
      expect(cart.contents()).toEqual(['a-b x2']);

      await payWith('a-b', 3);
      expect(cart.contents()).toEqual(['a-b x3']);

      // It is still their line.
      await payWith('b-a', 1);
      expect(cart.contents()).toEqual(['a-b x3', 'b-a x1']);
    });

    test('the wallet opens with the amount the cart has after the click', async () => {
      const { cart, payWith } = await openWithOptions();
      await cart.addToCart('a-b', 2);

      expect(await payWith('b-a', 1)).toBe(cart.total());
      expect(await payWith('c-d', 3)).toBe(cart.total());
      expect(await payWith('a-b', 1)).toBe(cart.total());
      expect(await payWith('a-b', 4)).toBe(cart.total());
    });

    test('keeps every line when the wallet lines belong to another cart', async () => {
      const page = await openProductPage({
        cart: cartModel(45, { items: [productItem('item_s', 1, { Size: 'size-s' })] }),
        values: { sku: 'MB01', quantity: 1, optionsUIDs: ['size-m'] },
        prepare: walletAdded([['item_s', 1]], 'cart_old'),
      });
      const cart = useWorkingCart(page, [productItem('item_s', 1, { Size: 'size-s' })]);

      await page.walletIn(PRODUCT_PREFIX, 'paypal').element.handlers.click(sheetEvent());
      await settle();

      expect(cart.contents()).toEqual(['size-s x1', 'size-m x1']);
    });
  });

  test('pays the cart total after a wallet click with entered options, without a new add', async () => {
    const values = {
      sku: 'MB01', quantity: 1, optionsUIDs: [], enteredOptions: [{ uid: 'engraving', value: 'Ana' }],
    };
    const page = await openProductPage({ values, cart: cartModel(20, { items: [] }) });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(
      cartModel(50, { items: [productItem('item_engraved', 1, null, 30)] }),
    );
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    await settle();
    await wallet.element.handlers.cancel?.({});
    await wallet.element.handlers.click(sheetEvent());
    await settle();

    expect(page.mocks.cartApi.addProductsToCart).toHaveBeenCalledTimes(1);
    expect(page.mocks.cartApi.updateProductsFromCart).not.toHaveBeenCalled();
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

  test('waits for the checkout data of the changed cart before it checks Stripe', async () => {
    // The cart and its checkout data, offering Stripe, exist before the click.
    const page = await openProductPage({ cart: cartModel(45, { items: [] }) });
    page.mocks.cartApi.addProductsToCart.mockResolvedValue(
      cartModel(95, { items: [productItem('item_1', 2)] }),
    );
    const wallet = page.walletIn(PRODUCT_PREFIX, 'paypal');

    await wallet.element.handlers.click(sheetEvent());
    await settle();
    const confirm = sheetEvent(confirmPayload());
    const confirmation = wallet.element.handlers.confirm(confirm);
    await settle();
    expect(page.stripeInstance.createConfirmationToken).not.toHaveBeenCalled();

    // The checkout Drop-in refetches the changed cart: it no longer offers Stripe.
    await page.events.emit('checkout/updated', checkoutModel({
      id: 'cart_1',
      availablePaymentMethods: [{ code: 'checkmo' }],
    }));
    await confirmation;
    await settle();

    expect(confirm.paymentFailed).toHaveBeenCalledWith({ reason: 'fail' });
    expect(page.stripeInstance.createConfirmationToken).not.toHaveBeenCalled();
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
