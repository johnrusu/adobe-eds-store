/* eslint-env node, jest */
/* eslint-disable no-await-in-loop */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MINI_CART_ENTRY = path.join(__dirname, '..', '..', 'express-checkout-mini-cart', 'express-checkout-mini-cart.js');
const CART_ENTRY = path.join(__dirname, '..', '..', 'express-checkout-cart', 'express-checkout-cart.js');
const PRODUCT_ENTRY = path.join(__dirname, '..', '..', 'express-checkout-product', 'express-checkout-product.js');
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

function loadSurfaces({
  checkoutPage = false,
  entries = { main: MINI_CART_ENTRY },
  initParams = { publishableKey: 'pk_test_1', options: {} },
  search = '',
  // False: Stripe.js is not on the page yet, so loading it adds a script to the head.
  stripeJsLoaded = true,
} = {}) {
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
    if (url.endsWith('/init-params') || url.includes('/init-params?')) {
      return { ok: true, json: async () => initParams };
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
      // Product page calls
      fetchGraphQl: jest.fn().mockResolvedValue({
        data: { products: { items: [{ __typename: 'SimpleProduct', sku: 'MB01', options: [] }] } },
      }),
      addProductsToCart: jest.fn().mockResolvedValue(null),
      updateProductsFromCart: jest.fn().mockResolvedValue(null),
    },
    pdpApi: {
      getProductConfigurationValues: jest.fn(() => ({ sku: 'MB01', quantity: 1 })),
      isProductConfigurationValid: jest.fn(() => true),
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
      initializeCheckout: jest.fn().mockResolvedValue(undefined),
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

  const location = { search, assign: jest.fn() };
  const sessionStore = new Map();
  const context = vm.createContext({
    console,
    document,
    fetch,
    AbortController,
    requestAnimationFrame: (callback) => callback(),
    setTimeout,
    clearTimeout,
    URLSearchParams,
    ...(stripeJsLoaded ? { Stripe: jest.fn(() => stripeInstance) } : {}),
    window: {
      location,
      localStorage: { getItem: () => null },
      sessionStorage: {
        getItem: (key) => (sessionStore.has(key) ? sessionStore.get(key) : null),
        setItem: (key, value) => sessionStore.set(key, String(value)),
        removeItem: (key) => sessionStore.delete(key),
      },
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
    '@dropins/storefront-pdp/api.js': mocks.pdpApi,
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

  const entryExports = Object.fromEntries(
    Object.entries(entries).map(([name, file]) => [name, load(file)]),
  );
  const exports = Object.values(entryExports)[0];
  const host = document.createElement('div');
  document.body.appendChild(host);

  return {
    exports,
    entryExports,
    events,
    document,
    host,
    fetch,
    wallets,
    stripeInstance,
    mocks,
    AddressForm,
    location,
    sessionStore,
    /** Mounted wallet whose element turns on the given Stripe payment method. */
    wallet: (name) => wallets.find(({ options }) => (name === 'amazonPay'
      ? options.paymentMethods.amazonPay === undefined
      : options.paymentMethods[name] === 'auto')),
    /** Same, among the wallets mounted in the containers with the given ID prefix. */
    walletIn: (idPrefix, name) => wallets.find(({ element, options }) => (
      element.selector?.startsWith(`#${idPrefix}`)
      && (name === 'amazonPay'
        ? options.paymentMethods.amazonPay === undefined
        : options.paymentMethods[name] === 'auto'))),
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

const loadMiniCart = (options) => loadSurfaces(options);

/**
 * Parse the bodies of the payment-intent requests a surface sent.
 * @param {jest.Mock} fetch The surface's fetch mock.
 * @returns {Object[]} Request bodies, in call order.
 */
function paymentIntentRequestBodies(fetch) {
  return fetch.mock.calls
    .filter(([url]) => url.endsWith('/payment-intent'))
    .map(([, init]) => JSON.parse(init.body));
}

module.exports = {
  MINI_CART_ENTRY,
  CART_ENTRY,
  PRODUCT_ENTRY,
  PLACED_ORDER,
  flushPromises,
  settle,
  transform,
  createDom,
  cartModel,
  checkoutModel,
  method,
  commerceAddress,
  walletAddress,
  sheetAddress,
  loadSurfaces,
  renderAndMount,
  sheetEvent,
  payWith,
  loadMiniCart,
  paymentIntentRequestBodies,
};
