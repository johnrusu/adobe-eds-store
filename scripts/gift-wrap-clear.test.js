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
  const sandbox = { console: { warn: jest.fn() } };
  vm.runInNewContext(
    `${readSource('constants.js')}\n${readSource('gift-wrap-clear.js')}\nthis.exports = { selectedOrderWrapUid, isOrderWrapRemoved, buildGiftWrapClearBody, clearOrderGiftWrap, createGiftWrapClearWatcher };`,
    sandbox,
  );
  return { ...sandbox.exports, warn: sandbox.console.warn };
}

const {
  selectedOrderWrapUid,
  isOrderWrapRemoved,
  buildGiftWrapClearBody,
  clearOrderGiftWrap,
  createGiftWrapClearWatcher,
  warn,
} = loadModule();

const ACTION_URL = 'https://runtime.example/api/v1/web/stripe/gift-wrap-clear';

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

describe('buildGiftWrapClearBody', () => {
  test('names the cart and store and sends empty gift options when the cart has none', () => {
    expect(buildGiftWrapClearBody({ storeCode: 'default', cart: cartModel(false) })).toEqual({
      cartId: 'cart-1',
      storeCode: 'default',
      giftMessage: { sender: '', recipient: '', message: '' },
      giftReceiptIncluded: false,
      printedCardIncluded: false,
    });
  });

  test('keeps the gift message, gift receipt and printed card of the cart', () => {
    const body = buildGiftWrapClearBody({
      storeCode: 'de_store',
      cart: cartModel(false, {
        giftReceiptIncluded: true,
        printedCardIncluded: true,
        giftMessage: { senderName: 'Ana', recipientName: 'Bo', message: 'Happy & merry' },
      }),
    });
    expect(body.storeCode).toBe('de_store');
    expect(body.giftMessage).toEqual({ sender: 'Ana', recipient: 'Bo', message: 'Happy & merry' });
    expect(body.giftReceiptIncluded).toBe(true);
    expect(body.printedCardIncluded).toBe(true);
  });
});

describe('clearOrderGiftWrap', () => {
  const cart = cartModel(false, {
    giftMessage: { senderName: 'Ana', recipientName: 'Bo', message: 'Happy & merry' },
  });
  const inputs = { actionUrl: ACTION_URL, storeCode: 'default', cart };

  test('posts the gift options to the action as JSON, never in the URL', async () => {
    const fetchFn = jest.fn(async () => response(200, { cleared: true }));
    await clearOrderGiftWrap({ ...inputs, fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(ACTION_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual(buildGiftWrapClearBody({ storeCode: 'default', cart }));
  });

  test('sends the token of a logged-in customer', async () => {
    const fetchFn = jest.fn(async () => response(200, { cleared: true }));
    await clearOrderGiftWrap({ ...inputs, customerToken: 'customer-1', fetchFn });
    expect(fetchFn.mock.calls[0][1].headers.Authorization).toBe('Bearer customer-1');
  });

  test('throws when the action refuses or does not confirm', async () => {
    await expect(clearOrderGiftWrap({ ...inputs, fetchFn: async () => response(404, { error: 'no' }) }))
      .rejects.toThrow('The gift-wrap-clear action answered 404.');
    const unconfirmed = async () => response(200, { cleared: false });
    await expect(clearOrderGiftWrap({ ...inputs, fetchFn: unconfirmed }))
      .rejects.toThrow('The gift-wrap-clear action answered 200.');
  });

  test('throws without an action URL and sends nothing', async () => {
    const fetchFn = jest.fn();
    await expect(clearOrderGiftWrap({ ...inputs, actionUrl: undefined, fetchFn }))
      .rejects.toThrow('No gift-wrap-clear action URL is configured.');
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
