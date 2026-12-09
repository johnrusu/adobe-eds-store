/* eslint-env node, jest */

const path = require('path');
const {
  cartModel,
  checkoutModel,
  loadSurfaces,
  settle,
  sheetAddress,
  sheetEvent,
  walletAddress,
} = require('./testing/surface-harness.js');

const HOOKED_ENTRY = path.join(__dirname, 'testing', 'hooked-surface-entry.js');
const PRODUCT_INIT_PARAMS = Object.freeze({
  publishableKey: 'pk_test_product',
  options: {},
  expressCheckout: { locations: ['product'] },
  stripeEnabled: true,
});

/**
 * Load a surface whose location defines the given hooks, without any cart or checkout
 * data, as a product page visited for the first time.
 * @param {Object} hooks Location hooks; the mount hooks get product-page defaults.
 * @returns {Promise<Object>} The loaded page and the surface.
 */
async function mountWithHooks(hooks = {}) {
  const page = loadSurfaces({ entries: { hooked: HOOKED_ENTRY } });
  const surface = page.exports.mountHookedSurface({
    isAvailable: () => true,
    loadInitParams: jest.fn().mockResolvedValue(PRODUCT_INIT_PARAMS),
    isEnabledByInitParams: (initParams) => initParams.expressCheckout.locations.includes('product'),
    getWalletMoney: () => ({ amount: 2500, currency: 'usd' }),
    isVirtualPurchase: () => false,
    showsCartLineItems: () => false,
    ...hooks,
  }, page.host);
  await settle();
  return { page, surface };
}

describe('Express Checkout core location hooks', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  test('mounts without a cart, with the location\'s init-params, amount and no cart rows', async () => {
    const loadInitParams = jest.fn().mockResolvedValue(PRODUCT_INIT_PARAMS);
    const { page } = await mountWithHooks({ loadInitParams });

    expect(loadInitParams).toHaveBeenCalledTimes(1);
    expect(page.fetch).not.toHaveBeenCalled();
    expect(page.wallets.length).toBeGreaterThan(0);
    expect(page.stripeInstance.elements).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'payment', amount: 2500, currency: 'usd' }),
    );
    expect(page.wallets[0].options.lineItems).toEqual([]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  test('stays hidden when init-params does not enable the location', async () => {
    const { page } = await mountWithHooks({ isEnabledByInitParams: () => false });

    expect(page.wallets).toHaveLength(0);
  });

  test('does not mount while the location is unavailable', async () => {
    const loadInitParams = jest.fn().mockResolvedValue(PRODUCT_INIT_PARAMS);
    const { page } = await mountWithHooks({ isAvailable: () => false, loadInitParams });

    expect(loadInitParams).not.toHaveBeenCalled();
    expect(page.wallets).toHaveLength(0);
  });

  test.each([
    [true, false],
    [false, true],
  ])('a virtual purchase (%s) decides whether the wallets ask for shipping', async (virtual, shipping) => {
    const { page } = await mountWithHooks({ isVirtualPurchase: () => virtual });

    expect(page.wallet('paypal').options.shippingAddressRequired).toBe(shipping);
  });

  test('tells the location after the click was resolved', async () => {
    const order = [];
    const onWalletOpened = jest.fn(() => order.push('opened'));
    const { page } = await mountWithHooks({ onWalletOpened });
    const event = sheetEvent({ resolve: jest.fn(() => order.push('resolved')) });

    await page.wallet('paypal').element.handlers.click(event);

    expect(onWalletOpened).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['resolved', 'opened']);
  });

  test('rejects a shipping event the location could not prepare, without estimating', async () => {
    const { page } = await mountWithHooks({
      prepareWalletEvent: jest.fn().mockResolvedValue('The product could not be added.'),
    });
    const event = sheetEvent({ address: sheetAddress() });

    await page.wallet('paypal').element.handlers.shippingaddresschange(event);

    expect(event.reject).toHaveBeenCalled();
    expect(page.mocks.checkoutApi.estimateShippingMethods).not.toHaveBeenCalled();
    expect(page.mocks.UI.render).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ description: 'The product could not be added.' }),
    );
  });

  test('runs the shipping handler once the location is prepared', async () => {
    const prepareWalletEvent = jest.fn().mockResolvedValue(null);
    const { page } = await mountWithHooks({ prepareWalletEvent });
    await page.events.emit('cart/data', cartModel(45));
    await page.events.emit('checkout/updated', checkoutModel());
    const event = sheetEvent({ address: sheetAddress() });

    await page.wallet('paypal').element.handlers.shippingaddresschange(event);

    expect(prepareWalletEvent).toHaveBeenCalled();
    expect(page.mocks.checkoutApi.estimateShippingMethods).toHaveBeenCalled();
    expect(event.resolve).toHaveBeenCalled();
  });

  test('fails a confirmation the location could not prepare, before any ConfirmationToken', async () => {
    const { page } = await mountWithHooks({
      prepareConfirmation: jest.fn().mockResolvedValue('Stripe is not available for this cart.'),
    });
    const event = sheetEvent({
      billingDetails: { ...walletAddress('Ada Lovelace', '1 Billing Street'), email: 'a@example.com' },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
    });

    await page.wallet('paypal').element.handlers.confirm(event);
    await settle();

    expect(event.paymentFailed).toHaveBeenCalledWith({ reason: 'fail' });
    expect(page.stripeInstance.createConfirmationToken).not.toHaveBeenCalled();
    expect(page.mocks.UI.render).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ description: 'Stripe is not available for this cart.' }),
    );
  });

  test('synchronize() applies a new wallet amount', async () => {
    let amount = 2500;
    const { page, surface } = await mountWithHooks({
      getWalletMoney: () => ({ amount, currency: 'usd' }),
    });
    amount = 5000;

    await surface.synchronize();

    expect(page.wallets[0].elements.update).toHaveBeenCalledWith({ amount: 5000 });
  });
});
