/* eslint-env node, jest */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/**
 * Load context.js and checkout-state.js as CommonJS in an isolated VM context.
 * Only import and export declarations are adapted; function bodies stay intact.
 * @returns {Object} Exports of context.js and checkout-state.js.
 */
function loadContextModules() {
  const context = vm.createContext({});
  const cache = new Map();
  const load = (filename) => {
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const names = [];
    const source = fs.readFileSync(filename, 'utf8')
      .replace(
        /import\s+\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"];?/g,
        (_match, bindings, specifier) => `const {${bindings}} = __require('${specifier}');`,
      )
      .replace(/export (const|function) (\w+)/g, (_match, kind, name) => {
        names.push(name);
        return `${kind} ${name}`;
      });
    new vm.Script(
      `(function(__require, module) { ${source}\nObject.assign(module.exports, { ${names.join(', ')} });\n})`,
      { filename },
    ).runInContext(context)(
      (specifier) => load(path.resolve(path.dirname(filename), specifier)),
      module,
    );
    return module.exports;
  };
  return {
    ...load(path.join(__dirname, 'checkout-state.js')),
    ...load(path.join(__dirname, 'context.js')),
  };
}

/**
 * Build a location whose wallets are fresh objects for every surface.
 * @returns {Object} Location settings.
 */
function testLocation() {
  return {
    createWallets: jest.fn(() => {
      const primaryWallet = { containerId: 'primary', element: null };
      return { primaryWallet, wallets: [primaryWallet, { containerId: 'other', element: null }] };
    }),
    getRequestedFields: jest.fn(),
    getValidationError: jest.fn(),
    isGated: jest.fn(),
  };
}

describe('Express Checkout surface context', () => {
  test('gives each surface its own state, wallets and module instances', () => {
    const { createExpressCheckoutContext, useModule } = loadContextModules();
    const location = testLocation();
    const cart = createExpressCheckoutContext(location);
    const miniCart = createExpressCheckoutContext(location);
    const factory = jest.fn((ctx) => ({ ctx }));

    cart.state.cartData = { id: 'cart' };
    cart.primaryWallet.element = { mounted: true };

    expect(miniCart.state.cartData).toBeNull();
    expect(miniCart.primaryWallet.element).toBeNull();
    expect(cart.state.shippingMethodsByRateId).not.toBe(miniCart.state.shippingMethodsByRateId);
    expect(cart.wallets[0]).toBe(cart.primaryWallet);
    expect(useModule(cart, factory).ctx).toBe(cart);
    expect(useModule(miniCart, factory).ctx).toBe(miniCart);
    expect(location.createWallets).toHaveBeenCalledTimes(2);
  });

  test('creates a module once per surface and shares it between callers', () => {
    const { createExpressCheckoutContext, useModule } = loadContextModules();
    const surface = createExpressCheckoutContext(testLocation());
    const factory = jest.fn(() => ({}));

    expect(useModule(surface, factory)).toBe(useModule(surface, factory));
    expect(factory).toHaveBeenCalledTimes(1);
  });

  test('keeps the state passed for the checkout surface', () => {
    const { createExpressCheckoutContext, state } = loadContextModules();
    const checkout = createExpressCheckoutContext(testLocation(), state);

    expect(checkout.state).toBe(state);
  });

  test('starts every state with the same initial values', () => {
    const { createCheckoutState, state } = loadContextModules();

    expect(createCheckoutState()).toEqual(state);
    expect(createCheckoutState()).not.toBe(createCheckoutState());
  });
});
