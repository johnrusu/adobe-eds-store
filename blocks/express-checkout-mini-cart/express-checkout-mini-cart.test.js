/* eslint-env node, jest */
/* eslint-disable no-await-in-loop */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ENTRY = path.join(__dirname, 'express-checkout-mini-cart.js');
const PLACED_ORDER = Object.freeze({ number: '000000001', token: 'token_1' });

function flushPromises() {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function settle(times = 10) {
  for (let i = 0; i < times; i += 1) await flushPromises();
}

/**
 * Adapt the block's ES module declarations for a VM context without a build.
 * Function bodies stay intact.
 * @param {string} source ES module source.
 * @returns {string}
 */
function transform(source) {
  const named = [];
  let defaultExport;
  const body = source
    .replace(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?/g, (_m, bindings, specifier) => {
      const binding = bindings.trim();
      const declaration = binding.startsWith('* as ')
        ? binding.slice(5)
        : binding.replace(/\bas\b/g, ':');
      return `const ${declaration} = __require('${specifier}');`;
    })
    .replace(/export default function (\w+)/g, (_m, name) => {
      defaultExport = name;
      return `function ${name}`;
    })
    .replace(/export (const|function|async function) (\w+)/g, (_m, kind, name) => {
      named.push(name);
      return `${kind} ${name}`;
    })
    .replace(/export \{([\s\S]*?)\};?/g, (_m, names) => {
      named.push(...names.split(',').map((name) => name.trim()).filter(Boolean));
      return '';
    });
  return `${body}\nObject.assign(module.exports, { ${named.join(', ')} });\n${
    defaultExport ? `module.exports.default = ${defaultExport};` : ''}`;
}

/** A small DOM: enough for the block's markup, selectors and connection checks. */
function createDom() {
  let body;
  const matches = (node, selector) => (selector.startsWith('#')
    ? node.id === selector.slice(1)
    : (node.className || '').split(' ').includes(selector.slice(1)));
  const find = (root, selector) => {
    const stack = [...root.children];
    while (stack.length) {
      const node = stack.shift();
      if (matches(node, selector)) return node;
      stack.push(...node.children);
    }
    return null;
  };
  const createElement = (tagName) => {
    const node = {
      tagName,
      children: [],
      parentElement: null,
      className: '',
      id: '',
      hidden: false,
      inert: false,
      textContent: '',
      attributes: {},
      listeners: {},
      classList: {
        add: (name) => {
          if (!node.classList.contains(name)) node.className = `${node.className} ${name}`.trim();
        },
        remove: (name) => {
          node.className = node.className.split(' ').filter((v) => v && v !== name).join(' ');
        },
        contains: (name) => node.className.split(' ').includes(name),
        toggle: (name, force) => {
          const on = force ?? !node.classList.contains(name);
          if (on) node.classList.add(name); else node.classList.remove(name);
          return on;
        },
      },
      get isConnected() {
        let current = node;
        while (current) {
          if (current === body) return true;
          current = current.parentElement;
        }
        return false;
      },
      appendChild: (child) => {
        child.remove();
        child.parentElement = node;
        node.children.push(child);
        return child;
      },
      replaceChildren: (...children) => {
        node.children.forEach((child) => { child.parentElement = null; });
        node.children = [];
        children.forEach((child) => node.appendChild(child));
      },
      after: (sibling) => {
        sibling.remove();
        const parent = node.parentElement;
        parent.children.splice(parent.children.indexOf(node) + 1, 0, sibling);
        sibling.parentElement = parent;
      },
      remove: () => {
        if (!node.parentElement) return;
        const parent = node.parentElement;
        parent.children = parent.children.filter((child) => child !== node);
        node.parentElement = null;
      },
      closest: (selector) => {
        let current = node;
        while (current) {
          if (matches(current, selector)) return current;
          current = current.parentElement;
        }
        return null;
      },
      querySelector: (selector) => find(node, selector),
      setAttribute: (name, value) => { node.attributes[name] = String(value); },
      removeAttribute: (name) => { delete node.attributes[name]; },
      addEventListener: (name, handler) => { node.listeners[name] = handler; },
    };
    return node;
  };
  body = createElement('body');
  const text = (node) => [node.textContent, ...node.children.map(text)].join(' ');
  return {
    body,
    head: createElement('head'),
    cookie: '',
    createElement,
    querySelector: (selector) => find(body, selector),
    text: () => text(body),
  };
}

function stripeMethod() {
  return {
    code: 'oope_stripe',
    oope_payment_method_config: {
      backend_integration_url: JSON.stringify({
        getInitParamsUrl: 'https://commerce-config.example/init-params',
        createPaymentIntentUrl: 'https://commerce-config.example/payment-intent',
      }),
    },
  };
}

function money(value) {
  return { value, currency: 'USD' };
}

function method(carrier, code, value) {
  return {
    carrier: { code: carrier, title: carrier },
    code,
    title: code,
    amount: money(value),
    amountExclTax: money(value),
    amountInclTax: money(value),
  };
}

function cartModel(total, overrides = {}) {
  return {
    id: 'cart_1',
    isGuestCart: true,
    isVirtual: false,
    total: { includingTax: money(total), excludingTax: money(total) },
    subtotal: { includingTax: money(40), excludingTax: money(40) },
    totalTax: money(0),
    discount: money(0),
    ...overrides,
  };
}

function commerceAddress(overrides = {}) {
  return {
    firstName: 'Old',
    lastName: 'Address',
    street: ['9 Old Road'],
    city: 'Leeds',
    country: { code: 'GB' },
    postCode: 'LS1 1AA',
    telephone: '0113 000 0000',
    ...overrides,
  };
}

function checkoutModel(overrides = {}) {
  return {
    id: 'cart_1',
    email: '',
    isGuest: true,
    isVirtual: false,
    availablePaymentMethods: [stripeMethod()],
    billingAddress: null,
    shippingAddresses: [],
    ...overrides,
  };
}

function walletAddress(name, line1) {
  return {
    name,
    address: {
      line1,
      city: 'San Francisco',
      state: 'CA',
      postal_code: '94103',
      country: 'US',
    },
  };
}

/** Address the wallet sheet shares before confirmation, without name or street. */
function sheetAddress() {
  return {
    city: 'San Francisco',
    state: 'CA',
    postal_code: '94103',
    country: 'US',
  };
}

function loadMiniCart({ checkoutPage = false } = {}) {
  const handlers = new Map();
  const lastPayloads = new Map();
  const events = {
    on: jest.fn((name, handler, options = {}) => {
      handlers.set(name, [...(handlers.get(name) || []), handler]);
      if (options.eager && lastPayloads.has(name)) handler(lastPayloads.get(name));
    }),
    lastPayload: jest.fn((name) => lastPayloads.get(name)),
    emit: async (name, payload) => {
      lastPayloads.set(name, payload);
      await Promise.all((handlers.get(name) || []).map((handler) => handler(payload)));
      await settle();
    },
  };

  const document = createDom();
  if (checkoutPage) {
    const checkout = document.createElement('div');
    checkout.className = 'commerce-checkout';
    document.body.appendChild(checkout);
  }

  const wallets = [];
  const stripeInstance = {
    registerAppInfo: jest.fn(),
    elements: jest.fn(() => {
      const elements = {
        update: jest.fn().mockResolvedValue(undefined),
        submit: jest.fn().mockResolvedValue({}),
        create: jest.fn((_type, options) => {
          const element = {
            options,
            handlers: {},
            on: jest.fn((name, handler) => { element.handlers[name] = handler; }),
            mount: jest.fn((selector) => { element.selector = selector; }),
            destroy: jest.fn(),
          };
          wallets.push({ elements, element, options });
          return element;
        }),
      };
      return elements;
    }),
    createConfirmationToken: jest.fn().mockResolvedValue({ confirmationToken: { id: 'ctoken_1' } }),
    confirmPayment: jest.fn().mockResolvedValue({
      paymentIntent: { id: 'pi_1', status: 'succeeded' },
    }),
  };

  const fetch = jest.fn(async (url) => {
    if (url.endsWith('/init-params')) {
      return { ok: true, json: async () => ({ publishableKey: 'pk_test_1', options: {} }) };
    }
    if (url.endsWith('/payment-intent')) {
      return { ok: true, json: async () => ({ client_secret: 'pi_1_secret' }) };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  });

  const billingFormOnChange = jest.fn();
  const AddressForm = jest.fn();
  const mocks = {
    cartApi: {
      getStoreConfig: jest.fn().mockResolvedValue({
        shoppingCartDisplaySetting: { subtotal: 'EXCLUDING_TAX', shipping: 'EXCLUDING_TAX' },
      }),
      refreshCart: jest.fn().mockResolvedValue(null),
      getEstimatedTotals: jest.fn().mockResolvedValue(cartModel(45)),
    },
    checkoutApi: {
      fetchGraphQl: jest.fn(),
      setPaymentMethod: jest.fn().mockResolvedValue({
        selectedPaymentMethod: { code: 'oope_stripe', title: 'Stripe' },
      }),
      setShippingAddress: jest.fn().mockResolvedValue(null),
      estimateShippingMethods: jest.fn().mockResolvedValue([
        method('flatrate', 'flatrate', 5),
        method('tablerate', 'bestway', 15),
      ]),
      setShippingMethods: jest.fn().mockResolvedValue(null),
      setGuestEmailOnCart: jest.fn().mockResolvedValue(undefined),
      setBillingAddress: jest.fn().mockResolvedValue(null),
      getCart: jest.fn().mockResolvedValue(null),
      getStoreConfigCache: jest.fn(() => ({ defaultCountry: 'GB' })),
    },
    checkoutUtils: { setAddressOnCart: jest.fn(() => billingFormOnChange) },
    accountApi: {
      getAttributesForm: jest.fn().mockResolvedValue([{ code: 'telephone', required: true }]),
    },
    accountProvider: {
      render: jest.fn(() => async (container) => {
        const form = document.createElement('form');
        form.className = 'billing-form';
        container.appendChild(form);
      }),
    },
    orderApi: { placeOrder: jest.fn().mockResolvedValue(PLACED_ORDER) },
    onOrderPlaced: jest.fn(),
    UI: {
      render: jest.fn((_component, props) => async (container) => {
        const alert = document.createElement('div');
        alert.textContent = props.description;
        container.appendChild(alert);
        return alert;
      }),
    },
  };

  const location = { search: '', assign: jest.fn() };
  const context = vm.createContext({
    console,
    document,
    fetch,
    AbortController,
    requestAnimationFrame: (callback) => callback(),
    setTimeout,
    clearTimeout,
    URLSearchParams,
    Stripe: jest.fn(() => stripeInstance),
    window: {
      location,
      localStorage: { getItem: () => null },
      sessionStorage: { getItem: () => null },
      setTimeout: jest.fn(),
      clearTimeout: jest.fn(),
    },
  });

  const externals = {
    '@dropins/tools/event-bus.js': { events },
    '@dropins/storefront-cart/api.js': mocks.cartApi,
    '@dropins/storefront-checkout/api.js': mocks.checkoutApi,
    '@dropins/storefront-checkout/lib/utils.js': mocks.checkoutUtils,
    '@dropins/storefront-account/api.js': mocks.accountApi,
    '@dropins/storefront-account/render.js': { render: mocks.accountProvider },
    '@dropins/storefront-account/containers/AddressForm.js': AddressForm,
    '@dropins/storefront-order/api.js': mocks.orderApi,
    '@dropins/tools/components.js': { Icon: jest.fn(), InLineAlert: jest.fn(), provider: mocks.UI },
    '@dropins/tools/preact.js': { h: jest.fn() },
    '../../scripts/aem.js': { loadCSS: jest.fn() },
  };
  const cache = new Map();
  const load = (filename) => {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const source = transform(fs.readFileSync(filename, 'utf8'));
    new vm.Script(`(function(__require, module) { ${source}\n})`, { filename })
      .runInContext(context)((specifier) => {
        if (externals[specifier]) return externals[specifier];
        if (!specifier.startsWith('.')) throw new Error(`Unexpected module: ${specifier}`);
        return load(path.resolve(path.dirname(filename), specifier));
      }, module);
    return module.exports;
  };

  const exports = load(ENTRY);
  const host = document.createElement('div');
  document.body.appendChild(host);

  return {
    exports,
    events,
    document,
    host,
    fetch,
    wallets,
    stripeInstance,
    mocks,
    AddressForm,
    location,
    /** Mounted wallet whose element turns on the given Stripe payment method. */
    wallet: (name) => wallets.find(({ options }) => (name === 'amazonPay'
      ? options.paymentMethods.amazonPay === undefined
      : options.paymentMethods[name] === 'auto')),
  };
}

async function renderAndMount(miniCart, { cart = cartModel(40), checkout = checkoutModel() } = {}) {
  miniCart.exports.default(miniCart.host, { onOrderPlaced: miniCart.mocks.onOrderPlaced });
  await miniCart.events.emit('cart/initialized', cart);
  await miniCart.events.emit('checkout/initialized', checkout);
  await settle();
}

function sheetEvent(overrides = {}) {
  return {
    resolve: jest.fn(),
    reject: jest.fn(),
    paymentFailed: jest.fn(),
    ...overrides,
  };
}

/** Click, choose an address, then confirm in the sheet of one wallet. */
async function payWith(wallet, confirm) {
  const { handlers } = wallet.element;
  await handlers.click(sheetEvent());
  if (handlers.shippingaddresschange && wallet.options.shippingAddressRequired) {
    await handlers.shippingaddresschange(sheetEvent({
      address: sheetAddress(),
    }));
  }
  const event = sheetEvent(confirm);
  await handlers.confirm(event);
  await settle();
  return event;
}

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
    expect(event.paymentFailed).toHaveBeenCalled();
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

  test('asks the shopper to approve again when the placed address changes the total', async () => {
    const miniCart = loadMiniCart();
    await renderAndMount(miniCart);
    miniCart.mocks.cartApi.refreshCart.mockResolvedValue(cartModel(47));
    miniCart.mocks.checkoutApi.getCart.mockResolvedValue(checkoutModel({
      billingAddress: commerceAddress(),
      shippingAddresses: [commerceAddress()],
    }));

    const event = await payWith(miniCart.wallet('googlePay'), {
      billingDetails: {
        ...walletAddress('Ada Lovelace', '1 Billing Street'),
        email: 'ada@example.com',
        phone: '+49 89 0000000',
      },
      shippingAddress: walletAddress('Ada Lovelace', '2 Shipping Street'),
      shippingRate: { id: 'flatrate:flatrate' },
    });

    expect(event.paymentFailed).toHaveBeenCalled();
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
