/**
 * @file Product Details Page (PDP) drop-in initializer and eager LCP asset preloader.
 */

/** Drop-in APIs and tools */
import { fetchProductData, initialize, setEndpoint } from '@dropins/storefront-pdp/api.js';
import { Image, provider as UI } from '@dropins/tools/components.js';
import { initializers } from '@dropins/tools/initializer.js';
import { isAemAssetsEnabled, tryGenerateAemAssetsOptimizedUrl } from '@dropins/tools/lib/aem/assets.js';

/** Internal modules */
import { getMetadata } from '../aem.js';
import {
  CS_FETCH_GRAPHQL,
  fetchPlaceholders,
  getOptionsUIDsFromUrl,
  getProductSku,
  IS_UE,
  loadErrorPage,
  preloadFile,
} from '../commerce.js';
import {
  DOM_TAGS,
  PDP_META,
  PDP_PRELOAD_SCRIPTS,
  PLACEHOLDER_PATHS,
} from '../constants.js';
import { initializeDropin } from './index.js';

/**
 * Default PDP hero image dimensions used for preloading.
 * @type {Readonly<{width: number, height: number}>}
 */
export const IMAGES_SIZES = {
  width: 960,
  height: 1191,
};

/**
 * Extracts the main product image URL from JSON-LD or meta tags.
 * @returns {string|null} The image URL or null if not found.
 */
function extractMainImageUrl() {
  // Cache DOM query to avoid repeated lookups
  const jsonLdScript = document.querySelector(PDP_META.JSON_LD_SELECTOR);

  if (!jsonLdScript?.textContent) {
    return getMetadata(PDP_META.OG_IMAGE) || getMetadata(PDP_META.IMAGE);
  }

  try {
    const jsonLd = JSON.parse(jsonLdScript.textContent);

    // Verify this is product structured data before extracting image
    if (jsonLd?.[PDP_META.SCHEMA_TYPE_KEY] === PDP_META.SCHEMA_PRODUCT_TYPE && jsonLd?.image) {
      return jsonLd.image;
    }

    return getMetadata(PDP_META.OG_IMAGE) || getMetadata(PDP_META.IMAGE);
  } catch (error) {
    console.debug('Failed to parse JSON-LD:', error);
    return getMetadata(PDP_META.OG_IMAGE) || getMetadata(PDP_META.IMAGE);
  }
}

/**
 * Checks whether a candidate image URL is valid for preloading (excludes default fallback image).
 * @param {string|null|undefined} imageUrl Candidate image URL.
 * @returns {boolean} True when the image URL should be preloaded.
 */
function isUsablePreloadImage(imageUrl) {
  if (!imageUrl) return false;
  return !new URL(imageUrl, window.location.href).pathname
    .endsWith(PDP_META.DEFAULT_META_IMAGE_SUFFIX);
}

/**
 * Preloads PDP drop-in scripts and main product image for optimal LCP performance.
 * @returns {void}
 */
function preloadPDPAssets() {
  PDP_PRELOAD_SCRIPTS.forEach((scriptPath) => {
    preloadFile(scriptPath, PDP_META.PRELOAD_SCRIPT);
  });

  // Extract and preload main product image
  const imageUrl = extractMainImageUrl();

  if (isUsablePreloadImage(imageUrl)) {
    preloadFile(imageUrl, PDP_META.PRELOAD_IMAGE);
  } else if (!imageUrl) {
    console.warn('Unable to infer main image from JSON-LD or meta tags');
  }
}

/**
 * Eagerly renders an offscreen image for the primary product image to warm the browser cache.
 * @param {object} data Raw PDP product data.
 * @returns {Promise<object>} Unmodified product data.
 */
async function preloadImageMiddleware(data) {
  const image = data?.images?.[0]?.url?.replace(/^https?:/, '');

  if (image) {
    let url = image;
    let imageParams = {
      ...IMAGES_SIZES,
    };
    if (isAemAssetsEnabled()) {
      url = tryGenerateAemAssetsOptimizedUrl(image, data.sku, {});
      imageParams = {
        ...imageParams,
        crop: undefined,
        fit: undefined,
        auto: undefined,
      };
    }
    await UI.render(Image, {
      src: url,
      params: imageParams,
      loading: PDP_META.LOADING_EAGER,
    })(document.createElement(DOM_TAGS.DIV));
  }
  return data;
}

await initializeDropin(async () => {
  // Inherit Fetch GraphQL Instance (Catalog Service)
  setEndpoint(CS_FETCH_GRAPHQL);

  // Preload PDP assets immediately when this module is imported
  preloadPDPAssets();

  // Fetch product data
  const sku = getProductSku();
  const optionsUIDs = getOptionsUIDsFromUrl();

  // If we cannot find a sku, and we are not in UE, there's a problem.
  if (!sku && !IS_UE) {
    return loadErrorPage();
  }

  const [product, labels] = await Promise.all([
    fetchProductData(sku, { optionsUIDs, skipTransform: true }).then(preloadImageMiddleware),
    fetchPlaceholders(PLACEHOLDER_PATHS.PDP),
  ]);

  const langDefinitions = {
    default: {
      ...labels,
    },
  };

  const models = {
    ProductDetails: {
      initialData: { ...product },
    },
  };

  // Initialize Dropins
  return initializers.mountImmediately(initialize, {
    sku,
    optionsUIDs,
    langDefinitions,
    models,
    acdl: true,
    persistURLParams: true,
    // Required for Magento configurables so Add to cart can become valid.
    preselectFirstOption: true,
  });
})();
