/**
 * WSL mirrored networking often leaves TCP connects to unbound localhost
 * ports hanging instead of returning ECONNREFUSED. @adobe/aem-cli's
 * checkPortInUse has no timeout, so `aem up` stalls after the banner.
 * This preload forces a refused-connect error after a short wait.
 */
const net = require('net');

/**
 * Timeout in milliseconds before aborting a hanging TCP connect attempt.
 * @type {number}
 */
const TIMEOUT_MS = 400;

/**
 * Error code and message used when timing out a hanging port-check socket.
 * @type {Readonly<{CODE: string, MESSAGE: string}>}
 */
const CONN_REFUSED = Object.freeze({
  CODE: 'ECONNREFUSED',
  MESSAGE: 'connect ECONNREFUSED',
});

const origConnect = net.Socket.prototype.connect;

/**
 * Patches `net.Socket.prototype.connect` with a short timeout so unbound WSL
 * localhost port checks fail fast with `ECONNREFUSED`.
 * @param {...*} args Arguments forwarded to `net.Socket.prototype.connect`.
 * @returns {net.Socket} The socket instance.
 */
net.Socket.prototype.connect = function patchedConnect(...args) {
  const socket = this;
  let settled = false;

  /**
   * Marks the socket connect attempt as settled and clears the fallback timer.
   * @returns {void}
   */
  const markSettled = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
  };

  const timer = setTimeout(() => {
    if (settled || socket.destroyed) return;
    settled = true;
    const err = new Error(CONN_REFUSED.MESSAGE);
    err.code = CONN_REFUSED.CODE;
    socket.destroy(err);
  }, TIMEOUT_MS);

  socket.once('connect', markSettled);
  socket.once('error', markSettled);

  return origConnect.apply(this, args);
};
