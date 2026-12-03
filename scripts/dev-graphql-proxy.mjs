/**
 * @file Local Magento proxy for PaaS development.
 * - /graphql  → Magento GraphQL (avoids browser CORS)
 * - /media/*  → Magento media (avoids browser timeouts to slow media host)
 *
 * Usage: node scripts/dev-graphql-proxy.mjs
 * Env:
 *   MAGENTO_GRAPHQL_URL  (default from config.json commerce-core-endpoint)
 *   PROXY_PORT           (default 3001)
 */

/** Node built-in modules */
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Internal modules */
import {
  CONFIG_KEYS,
  HTTP_METHODS,
  LOCAL_DEV,
  MEDIA_CONTENT_TYPES,
  MIME_TYPES,
  PROXY_CONSTANTS,
  PROXY_FORWARDED_HEADERS,
} from './constants.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PROXY_PORT || LOCAL_DEV.PROXY_PORT);
const MEDIA_CACHE_DIR = join(__dirname, '..', PROXY_CONSTANTS.CACHE_DIR_NAME);

/**
 * Reads the upstream Magento GraphQL endpoint from `MAGENTO_GRAPHQL_URL` or `config.json`.
 * @returns {string|null} Upstream GraphQL endpoint URL or null if not configured.
 */
function readMagentoEndpoint() {
  if (process.env.MAGENTO_GRAPHQL_URL) return process.env.MAGENTO_GRAPHQL_URL;
  try {
    const config = JSON.parse(
      readFileSync(join(__dirname, '..', PROXY_CONSTANTS.CONFIG_FILE_NAME), 'utf8'),
    );
    return config?.public?.default?.[CONFIG_KEYS.COMMERCE_CORE_ENDPOINT]
      || config?.public?.default?.[CONFIG_KEYS.COMMERCE_ENDPOINT];
  } catch {
    return null;
  }
}

const TARGET = readMagentoEndpoint();
if (!TARGET) {
  console.error('No Magento GraphQL URL found. Set MAGENTO_GRAPHQL_URL or config.json.');
  process.exit(1);
}

const targetUrl = new URL(TARGET);

/**
 * Builds permissive local-dev CORS response headers echoing the requesting origin.
 * @param {import('node:http').IncomingMessage} req Incoming HTTP request.
 * @returns {Record<string, string>} CORS headers object.
 */
function corsHeaders(req) {
  const origin = req.headers.origin || LOCAL_DEV.DEFAULT_ORIGIN;
  return {
    [PROXY_CONSTANTS.HEADER_AC_ALLOW_ORIGIN]: origin,
    [PROXY_CONSTANTS.HEADER_AC_ALLOW_METHODS]: PROXY_CONSTANTS.CORS_METHODS,
    [PROXY_CONSTANTS.HEADER_AC_ALLOW_HEADERS]:
      req.headers[PROXY_CONSTANTS.HEADER_AC_REQUEST_HEADERS]
      || PROXY_CONSTANTS.CORS_DEFAULT_HEADERS,
    [PROXY_CONSTANTS.HEADER_AC_ALLOW_CREDENTIALS]: 'true',
    [PROXY_CONSTANTS.HEADER_AC_MAX_AGE]: PROXY_CONSTANTS.CORS_MAX_AGE,
    [PROXY_CONSTANTS.HEADER_VARY]: PROXY_CONSTANTS.VARY_ORIGIN,
  };
}

/**
 * Generates a deterministic SHA-1 cache filename for a media pathname.
 * @param {string} pathname Media URL pathname.
 * @returns {string} Hex digest cache key.
 */
function cacheKeyForPath(pathname) {
  return createHash('sha1').update(pathname).digest('hex');
}

/**
 * Resolves the MIME content type for a media file path.
 * @param {string} pathname Media URL pathname.
 * @returns {string} MIME content type.
 */
function contentTypeForPath(pathname) {
  return MEDIA_CONTENT_TYPES[extname(pathname).toLowerCase()] || MIME_TYPES.OCTET_STREAM;
}

/**
 * Writes a successful cached or fetched media response with standard proxy headers.
 * @param {import('node:http').IncomingMessage} req Incoming HTTP request.
 * @param {import('node:http').ServerResponse} res Outgoing HTTP response.
 * @param {object} options Media response options.
 * @param {string} options.contentType MIME type for the response.
 * @param {'HIT'|'MISS'} options.cacheStatus Media cache status header value.
 * @param {Buffer|import('node:fs').ReadStream} options.payload Response buffer or read stream.
 * @returns {void}
 */
function writeMediaResponse(req, res, { contentType, cacheStatus, payload }) {
  res.writeHead(200, {
    ...corsHeaders(req),
    [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]: contentType,
    [PROXY_CONSTANTS.HEADER_CACHE_CONTROL]: LOCAL_DEV.MEDIA_CACHE_CONTROL,
    [PROXY_CONSTANTS.HEADER_CORP]: PROXY_CONSTANTS.CORP_CROSS_ORIGIN,
    [PROXY_CONSTANTS.HEADER_MEDIA_CACHE]: cacheStatus,
  });
  if (req.method === HTTP_METHODS.HEAD) {
    res.end();
    return;
  }
  if (typeof payload.pipe === 'function') {
    payload.pipe(res);
  } else {
    res.end(payload);
  }
}

/**
 * Proxies a `/graphql` request to the upstream Magento GraphQL endpoint.
 * @param {import('node:http').IncomingMessage} req Incoming HTTP request.
 * @param {import('node:http').ServerResponse} res Outgoing HTTP response.
 * @returns {Promise<void>}
 */
async function proxyGraphql(req, res) {
  const upstream = new URL(req.url, targetUrl.origin);
  upstream.pathname = targetUrl.pathname || LOCAL_DEV.GRAPHQL_PATH;

  const body = await new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

  const headers = Object.fromEntries(PROXY_FORWARDED_HEADERS
    .filter((header) => req.headers[header] !== undefined)
    .map((header) => [header, req.headers[header]]));

  const upstreamRes = await fetch(upstream, {
    method: req.method,
    headers,
    body: req.method === HTTP_METHODS.GET || req.method === HTTP_METHODS.HEAD ? undefined : body,
    signal: AbortSignal.timeout(LOCAL_DEV.GRAPHQL_TIMEOUT_MS),
  });

  const responseHeaders = {
    ...corsHeaders(req),
    [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]:
      upstreamRes.headers.get(PROXY_CONSTANTS.HEADER_CONTENT_TYPE_LOWER) || MIME_TYPES.JSON,
  };

  const buffer = Buffer.from(await upstreamRes.arrayBuffer());
  res.writeHead(upstreamRes.status, responseHeaders);
  res.end(buffer);
}

/**
 * Proxies `/media/*` requests with local disk caching in `.media-cache/`.
 * @param {import('node:http').IncomingMessage} req Incoming HTTP request.
 * @param {import('node:http').ServerResponse} res Outgoing HTTP response.
 * @returns {Promise<void>}
 */
async function proxyMedia(req, res) {
  const requestUrl = new URL(req.url, `http://${PROXY_CONSTANTS.BIND_HOST}:${PORT}`);
  // Strip optimizer query params Magento media does not use; cache by path only.
  const mediaPath = requestUrl.pathname;
  if (!mediaPath.startsWith(LOCAL_DEV.MEDIA_PATH)) {
    res.writeHead(404, {
      [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]: MIME_TYPES.PLAIN_TEXT,
      ...corsHeaders(req),
    });
    res.end('Not found');
    return;
  }

  mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
  const cacheFile = join(MEDIA_CACHE_DIR, cacheKeyForPath(mediaPath));
  const type = contentTypeForPath(mediaPath);

  if (existsSync(cacheFile) && statSync(cacheFile).size > 0) {
    writeMediaResponse(req, res, {
      contentType: type,
      cacheStatus: PROXY_CONSTANTS.CACHE_HIT,
      payload: createReadStream(cacheFile),
    });
    return;
  }

  const upstream = new URL(mediaPath, targetUrl.origin);
  const upstreamRes = await fetch(upstream, {
    method: HTTP_METHODS.GET,
    signal: AbortSignal.timeout(LOCAL_DEV.MEDIA_TIMEOUT_MS),
  });

  if (!upstreamRes.ok) {
    res.writeHead(upstreamRes.status, {
      ...corsHeaders(req),
      [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]: MIME_TYPES.PLAIN_TEXT,
      [PROXY_CONSTANTS.HEADER_MEDIA_CACHE]: PROXY_CONSTANTS.CACHE_MISS,
    });
    res.end(`Upstream media error: ${upstreamRes.status}`);
    return;
  }

  const buffer = Buffer.from(await upstreamRes.arrayBuffer());
  try {
    writeFileSync(cacheFile, buffer);
  } catch (error) {
    console.warn('[media-proxy] cache write failed', error.message);
  }

  writeMediaResponse(req, res, {
    contentType: upstreamRes.headers.get(PROXY_CONSTANTS.HEADER_CONTENT_TYPE_LOWER) || type,
    cacheStatus: PROXY_CONSTANTS.CACHE_MISS,
    payload: buffer,
  });
}

const server = createServer(async (req, res) => {
  if (req.method === HTTP_METHODS.OPTIONS) {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  try {
    if (req.url?.startsWith(LOCAL_DEV.GRAPHQL_PATH)) {
      await proxyGraphql(req, res);
      return;
    }
    if (req.url?.startsWith(LOCAL_DEV.MEDIA_PATH)) {
      await proxyMedia(req, res);
      return;
    }
    res.writeHead(404, {
      [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]: MIME_TYPES.PLAIN_TEXT,
      ...corsHeaders(req),
    });
    res.end('Not found. Use /graphql or /media/*');
  } catch (error) {
    console.error('[magento-proxy]', error.cause?.message || error.message);
    const status = error.name === PROXY_CONSTANTS.TIMEOUT_ERROR_NAME ? 504 : 502;
    res.writeHead(status, {
      [PROXY_CONSTANTS.HEADER_CONTENT_TYPE]: MIME_TYPES.JSON,
      ...corsHeaders(req),
    });
    res.end(JSON.stringify({ errors: [{ message: `Proxy error: ${error.message}` }] }));
  }
});

server.listen(PORT, PROXY_CONSTANTS.BIND_HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`[magento-proxy] http://${PROXY_CONSTANTS.BIND_HOST}:${PORT}/graphql -> ${TARGET}`);
  // eslint-disable-next-line no-console
  console.log(`[magento-proxy] http://${PROXY_CONSTANTS.BIND_HOST}:${PORT}/media/* -> ${targetUrl.origin}/media/*`);
});
