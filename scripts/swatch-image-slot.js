/* eslint-disable import/no-unresolved */
import { tryRenderAemAssetsImage } from '@dropins/tools/lib/aem/assets.js';

/**
 * Render the AEM Assets image of a swatch, for the SwatchImage slot of a Drop-in container.
 * @param {Object} ctx Slot context with `imageSwatchContext` and `defaultImageProps`.
 * @returns {void}
 */
export function swatchImageSlot(ctx) {
  const { imageSwatchContext, defaultImageProps } = ctx;
  tryRenderAemAssetsImage(ctx, {
    alias: imageSwatchContext.label,
    imageProps: defaultImageProps,
    wrapper: document.createElement('span'),
    params: {
      width: defaultImageProps.width,
      height: defaultImageProps.height,
    },
  });
}
