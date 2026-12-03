/*
 * Copyright 2024 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

/**
 * @file Universal Editor mutation observers and authoring event handlers.
 */

/** Internal modules */
import { showSlide } from '../blocks/carousel/carousel.js';
import {
  ARIA_ATTRS,
  DOM_TAGS,
  EVENT_NAMES,
  UE_CONSTANTS,
} from './constants.js';
import { moveInstrumentation } from './ue-utils.js';

/**
 * Observes DOM mutations in cards, carousel, and accordion blocks so Universal Editor
 * instrumentation attributes are preserved across decoration transforms.
 * @returns {void}
 */
const setupObservers = () => {
  const mutatingBlocks = document.querySelectorAll(UE_CONSTANTS.MUTATING_BLOCKS_SELECTOR);
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.type === UE_CONSTANTS.MUTATION_CHILD_LIST
        && mutation.target.tagName === DOM_TAGS.DIV.toUpperCase()) {
        const addedElements = mutation.addedNodes;
        const removedElements = mutation.removedNodes;

        // detect the mutation type of the block or picture (for cards)
        const type = mutation.target.classList.contains(UE_CONSTANTS.CARDS_IMAGE_CLASS)
          ? UE_CONSTANTS.COMPONENT_CARDS_IMAGE
          : mutation.target.attributes[UE_CONSTANTS.ATTR_COMPONENT]?.value;

        switch (type) {
          case UE_CONSTANTS.COMPONENT_CARDS:
            // handle card div > li replacements
            if (addedElements.length === 1
              && addedElements[0].tagName === DOM_TAGS.UL.toUpperCase()) {
              const ulEl = addedElements[0];
              const removedDivEl = [...mutation.removedNodes]
                .filter((node) => node.tagName === DOM_TAGS.DIV.toUpperCase());
              removedDivEl.forEach((div, index) => {
                if (index < ulEl.children.length) {
                  moveInstrumentation(div, ulEl.children[index]);
                }
              });
            }
            break;
          case UE_CONSTANTS.COMPONENT_CARDS_IMAGE:
            // handle card-image picture replacements
            if (mutation.target.classList.contains(UE_CONSTANTS.CARDS_IMAGE_CLASS)) {
              const pictureTag = DOM_TAGS.PICTURE.toUpperCase();
              const addedPictureEl = [...mutation.addedNodes]
                .filter((node) => node.tagName === pictureTag);
              const removedPictureEl = [...mutation.removedNodes]
                .filter((node) => node.tagName === pictureTag);
              if (addedPictureEl.length === 1 && removedPictureEl.length === 1) {
                const oldImgEL = removedPictureEl[0].querySelector(DOM_TAGS.IMG);
                const newImgEl = addedPictureEl[0].querySelector(DOM_TAGS.IMG);
                if (oldImgEL && newImgEl) {
                  moveInstrumentation(oldImgEL, newImgEl);
                }
              }
            }
            break;
          case UE_CONSTANTS.COMPONENT_ACCORDION:
            if (addedElements.length === 1
              && addedElements[0].tagName === DOM_TAGS.DETAILS.toUpperCase()) {
              moveInstrumentation(removedElements[0], addedElements[0]);
              moveInstrumentation(
                removedElements[0].querySelector(DOM_TAGS.DIV),
                addedElements[0].querySelector(DOM_TAGS.SUMMARY),
              );
            }
            break;
          case UE_CONSTANTS.COMPONENT_CAROUSEL:
            if (
              removedElements.length === 1
              && removedElements[0].attributes[UE_CONSTANTS.ATTR_COMPONENT]?.value
                === UE_CONSTANTS.COMPONENT_CAROUSEL_ITEM
            ) {
              const resourceAttr = removedElements[0].getAttribute(UE_CONSTANTS.ATTR_RESOURCE);
              if (resourceAttr) {
                const itemMatch = resourceAttr.match(/item-(\d+)/);
                if (itemMatch && itemMatch[1]) {
                  const slideIndex = parseInt(itemMatch[1], 10);
                  const slides = mutation.target.querySelectorAll(
                    UE_CONSTANTS.CAROUSEL_SLIDE_SELECTOR,
                  );
                  const targetSlide = Array.from(slides).find(
                    (slide) => parseInt(
                      slide.getAttribute(UE_CONSTANTS.ATTR_SLIDE_INDEX),
                      10,
                    ) === slideIndex,
                  );
                  if (targetSlide) {
                    moveInstrumentation(removedElements[0], targetSlide);
                  }
                }
              }
            }
            break;
          default:
            break;
        }
      }
    });
  });

  mutatingBlocks.forEach((cardsBlock) => {
    observer.observe(cardsBlock, { childList: true, subtree: true });
  });
};

/**
 * Registers Universal Editor event listeners for content patching, UI selection, and content moves.
 * @returns {void}
 */
const setupUEEventHandlers = () => {
  // For each img source change, update the srcsets of the parent picture sources
  document.addEventListener(EVENT_NAMES.UE_CONTENT_PATCH, (event) => {
    if (event.detail.patch.name.match(/img.*\[src\]/)) {
      const newImgSrc = event.detail.patch.value;
      const picture = event.srcElement.querySelector(DOM_TAGS.PICTURE);

      if (picture) {
        picture.querySelectorAll(DOM_TAGS.SOURCE).forEach((source) => {
          source.setAttribute(UE_CONSTANTS.ATTR_SRCSET, newImgSrc);
        });
      }
    }
  });

  document.addEventListener(EVENT_NAMES.UE_UI_SELECT, (event) => {
    const { detail } = event;
    const resource = detail?.resource;

    if (resource) {
      const element = document.querySelector(`[${UE_CONSTANTS.ATTR_RESOURCE}="${resource}"]`);
      if (!element) {
        return;
      }
      const blockEl = element.parentElement?.closest(UE_CONSTANTS.BLOCK_RESOURCE_SELECTOR)
        || element?.closest(UE_CONSTANTS.BLOCK_RESOURCE_SELECTOR);
      if (blockEl) {
        const block = blockEl.getAttribute(UE_CONSTANTS.ATTR_COMPONENT);
        const index = element.getAttribute(UE_CONSTANTS.ATTR_SLIDE_INDEX);

        switch (block) {
          case UE_CONSTANTS.COMPONENT_ACCORDION:
            blockEl.querySelectorAll(DOM_TAGS.DETAILS).forEach((details) => {
              details.open = false;
            });
            element.open = true;
            break;
          case UE_CONSTANTS.COMPONENT_CAROUSEL:
            if (index) {
              showSlide(blockEl, index);
            }
            break;
          case UE_CONSTANTS.COMPONENT_TABS:
            if (element === block) {
              return;
            }
            blockEl.querySelectorAll(UE_CONSTANTS.TABS_PANEL_SELECTOR).forEach((panel) => {
              panel.setAttribute(ARIA_ATTRS.HIDDEN, true);
            });
            element.setAttribute(ARIA_ATTRS.HIDDEN, false);
            blockEl.querySelector(UE_CONSTANTS.TABS_LIST_SELECTOR)
              .querySelectorAll(DOM_TAGS.BUTTON)
              .forEach((btn) => {
                btn.setAttribute(ARIA_ATTRS.SELECTED, false);
              });
            blockEl.querySelector(`[aria-controls=${element?.id}]`)
              .setAttribute(ARIA_ATTRS.SELECTED, true);
            break;
          default:
            break;
        }
      }
    }
  });

  document.addEventListener(EVENT_NAMES.UE_CONTENT_MOVE, () => {
    window.location.reload();
  });
};

/**
 * Initializes Universal Editor mutation observers and event listeners.
 * @returns {void}
 */
export default () => {
  setupObservers();
  setupUEEventHandlers();
};
