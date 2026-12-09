/* eslint-env node, jest */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** Reads a script of this folder as plain script source: no imports, no export keywords. */
function readSource(fileName) {
  return fs.readFileSync(path.join(__dirname, fileName), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export (const|function|async function) /gm, '$1 ');
}

/** Loads the module with its constants into a sandbox and returns its exports. */
function loadModule() {
  const sandbox = { URLSearchParams, console: { warn: jest.fn() } };
  vm.runInNewContext(
    `${readSource('constants.js')}\n${readSource('gift-wrap-clear.js')}\nthis.exports = { selectedOrderWrapUid, isOrderWrapRemoved, buildGiftWrapClearUrl, clearOrderGiftWrap, createGiftWrapClearWatcher };`,
    sandbox,
  );
  return { ...sandbox.exports, warn: sandbox.console.warn };
}

const {
  selectedOrderWrapUid,
  isOrderWrapRemoved,
  buildGiftWrapClearUrl,
  clearOrderGiftWrap,
  createGiftWrapClearWatcher,
  warn,
} = loadModule();

const ENDPOINT = 'https://commerce.example.com/graphql';

/** Builds a cart model with one available wrap, selected or not. */
const cartModel = (selected, overrides = {}) => ({
  id: 'cart-1',
  cartGiftWrapping: [{ uid: 'MQ==', selected }],
  giftReceiptIncluded: false,
  printedCardIncluded: false,
  giftMessage: { senderName: '', recipientName: '', message: '' },
  ...overrides,
});

/** Builds a fetch response. */
const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

beforeEach(() => warn.mockClear());

describe('selectedOrderWrapUid', () => {
  test('returns the uid of the selected wrap', () => {
    expect(selectedOrderWrapUid(cartModel(true))).toBe('MQ==');
  });

  test('returns null without a selected wrap, a wrap list or a cart', () => {
    expect(selectedOrderWrapUid(cartModel(false))).toBeNull();
    expect(selectedOrderWrapUid({ id: 'cart-1' })).toBeNull();
    expect(selectedOrderWrapUid(null)).toBeNull();
  });
});

describe('isOrderWrapRemoved', () => {
  const wrapped = { cartId: 'cart-1', wrapUid: 'MQ==' };

  test('true when the same cart had a wrap and has none now', () => {
    expect(isOrderWrapRemoved(wrapped, cartModel(false))).toBe(true);
  });

  test('false when the wrap is still on, was never on, or the state is unknown', () => {
    expect(isOrderWrapRemoved(wrapped, cartModel(true))).toBe(false);
    expect(isOrderWrapRemoved({ cartId: 'cart-1', wrapUid: null }, cartModel(false))).toBe(false);
    expect(isOrderWrapRemoved(null, cartModel(false))).toBe(false);
  });

  test('false for another cart or no cart', () => {
    expect(isOrderWrapRemoved(wrapped, cartModel(false, { id: 'cart-2' }))).toBe(false);
    expect(isOrderWrapRemoved(wrapped, null)).toBe(false);
  });
});

describe('buildGiftWrapClearUrl', () => {
  test('targets the guest gift-message route of the store and leaves the wrap id out', () => {
    const url = new URL(buildGiftWrapClearUrl({
      graphqlEndpoint: ENDPOINT,
      storeCode: 'default',
      cart: cartModel(false),
    }));
    expect(`${url.origin}${url.pathname}`)
      .toBe('https://commerce.example.com/rest/default/V1/guest-carts/cart-1/gift-message');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      'giftMessage[sender]': '',
      'giftMessage[recipient]': '',
      'giftMessage[message]': '',
      'giftMessage[extension_attributes][wrapping_allow_gift_receipt]': '0',
      'giftMessage[extension_attributes][wrapping_add_printed_card]': '0',
    });
  });

  test('keeps the gift message, gift receipt and printed card of the cart', () => {
    const url = new URL(buildGiftWrapClearUrl({
      graphqlEndpoint: `${ENDPOINT}/`,
      storeCode: 'de_store',
      cart: cartModel(false, {
        giftReceiptIncluded: true,
        printedCardIncluded: true,
        giftMessage: { senderName: 'Ana', recipientName: 'Bo', message: 'Happy & merry' },
      }),
    }));
    expect(url.pathname).toBe('/rest/de_store/V1/guest-carts/cart-1/gift-message');
    expect(url.searchParams.get('giftMessage[sender]')).toBe('Ana');
    expect(url.searchParams.get('giftMessage[recipient]')).toBe('Bo');
    expect(url.searchParams.get('giftMessage[message]')).toBe('Happy & merry');
    expect(url.searchParams.get('giftMessage[extension_attributes][wrapping_allow_gift_receipt]')).toBe('1');
    expect(url.searchParams.get('giftMessage[extension_attributes][wrapping_add_printed_card]')).toBe('1');
  });
});

describe('clearOrderGiftWrap', () => {
  const inputs = { graphqlEndpoint: ENDPOINT, storeCode: 'default', cart: cartModel(false) };

  test('posts with no body and no header, so the browser sends no preflight', async () => {
    const fetchFn = jest.fn(async () => response(200, true));
    await clearOrderGiftWrap({ ...inputs, fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][0]).toBe(buildGiftWrapClearUrl(inputs));
    expect(fetchFn.mock.calls[0][1]).toEqual({ method: 'POST' });
  });

  test('throws when Commerce refuses or does not confirm', async () => {
    await expect(clearOrderGiftWrap({ ...inputs, fetchFn: async () => response(400, { message: 'no' }) }))
      .rejects.toThrow('Commerce answered 400.');
    await expect(clearOrderGiftWrap({ ...inputs, fetchFn: async () => response(200, false) }))
      .rejects.toThrow('Commerce answered 200.');
  });

  test('throws without an endpoint and sends nothing', async () => {
    const fetchFn = jest.fn();
    await expect(clearOrderGiftWrap({ ...inputs, graphqlEndpoint: undefined, fetchFn }))
      .rejects.toThrow('No Commerce endpoint is configured.');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('createGiftWrapClearWatcher', () => {
  test('clears and reloads once when the wrap is removed', async () => {
    const clear = jest.fn(async () => {});
    const refresh = jest.fn(async () => {});
    const watch = createGiftWrapClearWatcher({ clear, refresh });

    expect(await watch(cartModel(false))).toBe(false);
    expect(await watch(cartModel(true))).toBe(false);
    const unwrapped = cartModel(false);
    expect(await watch(unwrapped)).toBe(true);
    expect(clear).toHaveBeenCalledWith(unwrapped);
    expect(refresh).toHaveBeenCalledTimes(1);

    // the reload publishes the cart again, still without a wrap
    expect(await watch(cartModel(false))).toBe(false);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  test('clears again when the wrap is added and removed a second time', async () => {
    const clear = jest.fn(async () => {});
    const watch = createGiftWrapClearWatcher({ clear, refresh: async () => {} });
    await watch(cartModel(true));
    await watch(cartModel(false));
    await watch(cartModel(true));
    await watch(cartModel(false));
    expect(clear).toHaveBeenCalledTimes(2);
  });

  test('does nothing when the cart is replaced or emptied', async () => {
    const clear = jest.fn(async () => {});
    const watch = createGiftWrapClearWatcher({ clear, refresh: async () => {} });
    await watch(cartModel(true));
    expect(await watch(cartModel(false, { id: 'cart-2' }))).toBe(false);
    await watch(cartModel(true, { id: 'cart-2' }));
    expect(await watch(null)).toBe(false);
    expect(await watch(cartModel(false, { id: 'cart-2' }))).toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });

  test('warns and does not reload when the clear fails', async () => {
    const refresh = jest.fn(async () => {});
    const watch = createGiftWrapClearWatcher({
      clear: async () => { throw new Error('Commerce answered 400.'); },
      refresh,
    });
    await watch(cartModel(true));
    expect(await watch(cartModel(false))).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
