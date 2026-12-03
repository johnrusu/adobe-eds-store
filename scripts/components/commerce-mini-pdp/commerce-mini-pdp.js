/**
 * @file Commerce Mini-PDP modal component for editing configurable cart items in place.
 */

/** Drop-in APIs, containers, and tools */
import * as Cart from '@dropins/storefront-cart/api.js';
import {
  fetchProductData,
  getProductConfigurationValues,
  initialize,
  isProductConfigurationValid,
  setEndpoint,
  setProductConfigurationValues,
} from '@dropins/storefront-pdp/api.js';
import ProductOptions from '@dropins/storefront-pdp/containers/ProductOptions.js';
import ProductPrice from '@dropins/storefront-pdp/containers/ProductPrice.js';
import ProductQuantity from '@dropins/storefront-pdp/containers/ProductQuantity.js';
import { render as pdpRender } from '@dropins/storefront-pdp/render.js';
import {
  Button,
  Icon,
  Image,
  InLineAlert,
  ProgressSpinner,
  provider as UI,
} from '@dropins/tools/components.js';
import { events } from '@dropins/tools/event-bus.js';
import { initializers } from '@dropins/tools/initializer.js';
import { h } from '@dropins/tools/preact.js';

/** Internal modules */
import { loadCSS } from '../../aem.js';
import {
  CS_FETCH_GRAPHQL,
  fetchPlaceholders,
  getProductLink,
} from '../../commerce.js';
import {
  ARIA_ATTRS,
  DOM_TAGS,
  EVENT_NAMES,
} from '../../constants.js';
import '../../initializers/cart.js';
import {
  MINI_PDP_CLASSES,
  MINI_PDP_CSS_PATH,
  MINI_PDP_IMAGE_SIZE,
  MINI_PDP_MESSAGES,
  MINI_PDP_SCOPE,
  MINI_PDP_SELECTORS,
  MINI_PDP_UI,
} from './constants.js';

/**
 * Fetches the latest cart item matching `cartItemUid` from the Cart drop-in.
 * @param {string} cartItemUid Cart item UID.
 * @returns {Promise<object|null>} Matching cart item or null if unavailable.
 */
async function getFreshCartItem(cartItemUid) {
  try {
    const cartData = await Cart.getCartData();
    if (!cartData?.items) {
      return null;
    }
    return cartData.items.find((item) => item.uid === cartItemUid) || null;
  } catch (error) {
    console.warn('Could not fetch fresh cart data:', error);
    return null;
  }
}

/**
 * Builds the Mini-PDP container element and queries its mount slots.
 * @param {object} product Fetched PDP product data.
 * @param {string} productLink Localized link to the full PDP.
 * @param {object} placeholders Localized placeholder strings.
 * @returns {object} Container element and queried child slot references.
 */
function buildMiniPdpLayout(product, productLink, placeholders) {
  const miniPDPContainer = document.createElement(DOM_TAGS.DIV);
  miniPDPContainer.className = MINI_PDP_CLASSES.ROOT;

  const fragment = document.createRange().createContextualFragment(`
    <div class="mini-pdp__alert"></div>
    <div class="mini-pdp__wrapper">
      <div class="mini-pdp__header">
        <a href="${productLink}" class="quick-view__close">
        ${product.name}
        </a>
      </div>
      <div class="mini-pdp__price"></div>
      <div class="mini-pdp__left-column">
        <div class="mini-pdp__gallery"></div>
      </div>
      <div class="mini-pdp__right-column">
        <div class="mini-pdp__configuration">
          <div class="mini-pdp__options"></div>
          <div class="mini-pdp__quantity-wrapper">
            <div class="mini-pdp__quantity-label">
              ${placeholders?.Global?.quantityLabel}
            </div>
            <div class="mini-pdp__quantity"></div>
          </div>
        </div>
      </div>
      <div class="mini-pdp__buttons">
        <div class="mini-pdp__update-button-wrapper">
          <div class="mini-pdp__update-button"></div>
          <div class="mini-pdp__update-spinner"></div>
        </div>
        <div class="mini-pdp__cancel-button"></div>
        <div class="mini-pdp__buttons__redirect-to-pdp">
          <a href="${productLink}">
          </a>
        </div>
      </div>
    </div>
  `);

  miniPDPContainer.appendChild(fragment);

  return {
    miniPDPContainer,
    $alert: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.ALERT),
    $price: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.PRICE),
    $gallery: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.GALLERY),
    $options: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.OPTIONS),
    $quantity: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.QUANTITY),
    $updateButtonWrapper: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.UPDATE_BUTTON_WRAPPER),
    $updateButton: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.UPDATE_BUTTON),
    $updateSpinner: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.UPDATE_SPINNER),
    $cancelButton: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.CANCEL_BUTTON),
    $redirectButton: miniPDPContainer.querySelector(MINI_PDP_SELECTORS.REDIRECT_BUTTON),
  };
}

/**
 * Creates a fallback error container when Mini-PDP product initialization fails.
 * @param {Error} error Error thrown during Mini-PDP initialization.
 * @param {object} placeholders Localized placeholder strings.
 * @param {() => void} onClose Modal close callback.
 * @returns {HTMLDivElement} Error container element.
 */
function createMiniPdpErrorContainer(error, placeholders, onClose) {
  const errorContainer = document.createElement(DOM_TAGS.DIV);
  errorContainer.className = MINI_PDP_CLASSES.ERROR_ROOT;
  errorContainer.innerHTML = `
    <div class="mini-pdp__error">
      <h3>${MINI_PDP_MESSAGES.ERROR_HEADING}</h3>
      <p>${error.message || placeholders?.Global?.ProductLoadError}</p>
      <button class="mini-pdp__close-button">${MINI_PDP_MESSAGES.CLOSE_LABEL}</button>
    </div>
  `;

  const closeButton = errorContainer.querySelector(MINI_PDP_SELECTORS.CLOSE_BUTTON);
  closeButton.onclick = onClose;

  return errorContainer;
}

/**
 * Creates and mounts a Mini-PDP modal view for editing a configurable cart item's options
 * and quantity without leaving the cart or mini-cart.
 * @param {object} cartItem Cart item being edited.
 * @param {(updateData: object) => void} [onUpdate] Callback invoked after cart update succeeds.
 * @param {() => void} onClose Callback invoked to close the modal.
 * @returns {Promise<HTMLDivElement>} Decorated Mini-PDP root container element.
 */
export default async function createMiniPDP(cartItem, onUpdate, onClose) {
  await loadCSS(`${window.hlx.codeBasePath}${MINI_PDP_CSS_PATH}`);

  const placeholders = await fetchPlaceholders();

  // Try to get fresh cart item data, fallback to the provided cartItem if unavailable
  const freshCartItem = (await getFreshCartItem(cartItem.uid)) || cartItem;

  const sku = freshCartItem.topLevelSku || freshCartItem.sku;

  const optionsUIDs = freshCartItem.selectedOptionsUIDs
    ? Object.values(freshCartItem.selectedOptionsUIDs).filter(Boolean)
    : undefined;

  const langDefinitions = {
    default: placeholders,
  };

  try {
    // Inherit Fetch GraphQL Instance (Catalog Service)
    setEndpoint(CS_FETCH_GRAPHQL);

    const product = await fetchProductData(sku, {
      optionsUIDs,
      skipTransform: true,
    });

    if (!product?.sku) {
      throw new Error(MINI_PDP_MESSAGES.PRODUCT_UNAVAILABLE);
    }

    // Initialize PDP API with pre-selected options
    await initializers.mountImmediately(initialize, {
      scope: MINI_PDP_SCOPE,
      sku,
      optionsUIDs,
      langDefinitions,
      models: {
        ProductDetails: {
          initialData: { ...product },
          fallbackData: (parent, refinedData) => ({
            ...parent,
            ...refinedData,
            images:
              refinedData.images?.length > 0
                ? refinedData.images
                : parent.images,
            description:
              refinedData.description && refinedData.description !== ''
                ? refinedData.description
                : parent.description,
          }),
        },
      },
      acdl: false,
      persistURLParams: false,
    });

    const productLink = getProductLink(product.urlKey, product.sku);

    // Set initial quantity using PDP API BEFORE rendering components
    setProductConfigurationValues(
      (prev) => ({
        ...prev,
        quantity: freshCartItem.quantity || 1,
      }),
      { scope: MINI_PDP_SCOPE },
    );

    const {
      miniPDPContainer,
      $alert,
      $price,
      $gallery,
      $options,
      $quantity,
      $updateButtonWrapper,
      $updateButton,
      $updateSpinner,
      $cancelButton,
      $redirectButton,
    } = buildMiniPdpLayout(product, productLink, placeholders);

    // State management
    let isLoading = false;
    let inlineAlert = null;
    let updateSpinner = null;

    // Render components
    const [, , , , updateButton] = await Promise.all([
      // Gallery - Simple image for now
      UI.render(Image, {
        src: product.images?.[0]?.url || freshCartItem.image,
        alt: product.images?.[0]?.label || product.name,
        width: MINI_PDP_IMAGE_SIZE,
        height: MINI_PDP_IMAGE_SIZE,
        imageParams: {
          width: MINI_PDP_IMAGE_SIZE,
          height: MINI_PDP_IMAGE_SIZE,
        },
      })($gallery),

      pdpRender.render(ProductPrice, { scope: MINI_PDP_SCOPE })($price),

      pdpRender.render(ProductOptions, {
        hideSelectedValue: false,
        scope: MINI_PDP_SCOPE,
      })($options),

      pdpRender.render(ProductQuantity, { scope: MINI_PDP_SCOPE })($quantity),

      // Update button
      UI.render(Button, {
        children: placeholders?.Global?.UpdateProductInCart,
        variant: MINI_PDP_UI.VARIANT_PRIMARY,
        size: MINI_PDP_UI.SIZE_MEDIUM,
        onClick: async () => {
          if (isLoading) return;

          try {
            isLoading = true;
            $updateButtonWrapper.classList.add(MINI_PDP_CLASSES.UPDATE_BUSY);
            updateButton.setProps((prev) => ({
              ...prev,
              children: placeholders?.Global?.UpdatingInCart,
            }));
            // ProgressSpinner has aria-live="polite" + role="status" built in,
            // so its label is announced to screen readers.
            updateSpinner = await UI.render(ProgressSpinner, {
              className: MINI_PDP_CLASSES.UPDATE_SPINNER_ICON,
              ariaLabel: placeholders?.Global?.UpdatingInCart,
            })($updateSpinner);

            // Get current product configuration
            const values = getProductConfigurationValues({ scope: MINI_PDP_SCOPE });
            const valid = isProductConfigurationValid({ scope: MINI_PDP_SCOPE });

            if (!valid) {
              throw new Error(MINI_PDP_MESSAGES.SELECT_REQUIRED_OPTIONS);
            }

            // Update cart item with new configuration
            const updateData = {
              uid: freshCartItem.uid,
              quantity: values.quantity || freshCartItem.quantity,
              ...(values.optionsUIDs
                && values.optionsUIDs.length > 0 && {
                optionsUIDs: values.optionsUIDs,
              }),
            };

            const updateResponse = await Cart.updateProductsFromCart([
              updateData,
            ]);

            // Trigger cart refresh to ensure UI updates
            events.emit(EVENT_NAMES.CART_UPDATED, updateResponse);

            inlineAlert?.remove();

            inlineAlert = await UI.render(InLineAlert, {
              heading: MINI_PDP_MESSAGES.SUCCESS_HEADING,
              description: MINI_PDP_MESSAGES.SUCCESS_DESCRIPTION,
              icon: h(Icon, { source: MINI_PDP_UI.ICON_CHECK }),
            })($alert);

            if (onUpdate) {
              onUpdate(updateData);
            }
          } catch (error) {
            inlineAlert?.remove();

            inlineAlert = await UI.render(InLineAlert, {
              heading: MINI_PDP_MESSAGES.ERROR_HEADING,
              description: error.message,
              icon: h(Icon, { source: MINI_PDP_UI.ICON_WARNING }),
              [ARIA_ATTRS.LIVE]: ARIA_ATTRS.LIVE_ASSERTIVE,
              [ARIA_ATTRS.ROLE]: ARIA_ATTRS.ROLE_ALERT,
              onDismiss: () => {
                inlineAlert.remove();
              },
            })($alert);

            $alert.scrollIntoView({
              behavior: MINI_PDP_UI.SCROLL_SMOOTH,
              block: MINI_PDP_UI.SCROLL_CENTER,
            });
          } finally {
            isLoading = false;
            $updateButtonWrapper.classList.remove(MINI_PDP_CLASSES.UPDATE_BUSY);
            updateButton.setProps((prev) => ({
              ...prev,
              children: placeholders?.Global?.UpdateProductInCart,
            }));
            updateSpinner?.remove();
            updateSpinner = null;
          }
        },
      })($updateButton),

      // Cancel button
      UI.render(Button, {
        children: placeholders?.Global?.Cancel,
        variant: MINI_PDP_UI.VARIANT_SECONDARY,
        size: MINI_PDP_UI.SIZE_MEDIUM,
        onClick: onClose,
      })($cancelButton),

      // View all details button
      UI.render(Button, {
        children: placeholders?.Global?.ViewAllDetails,
        variant: MINI_PDP_UI.VARIANT_TERTIARY,
        size: MINI_PDP_UI.SIZE_MEDIUM,
        onClick: () => {
          onClose();
          // Navigate to full PDP page
          window.location.href = productLink;
        },
      })($redirectButton),
    ]);

    // Handle PDP validation events
    events.on(
      EVENT_NAMES.PDP_VALID,
      (valid) => {
        updateButton.setProps((prev) => ({
          ...prev,
          disabled: !valid,
        }));
      },
      { eager: true, scope: MINI_PDP_SCOPE },
    );

    return miniPDPContainer;
  } catch (error) {
    return createMiniPdpErrorContainer(error, placeholders, onClose);
  }
}
