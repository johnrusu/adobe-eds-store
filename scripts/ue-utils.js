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
 * @file Universal Editor DOM attribute and instrumentation helpers.
 */

/** Internal modules */
import { UE_CONSTANTS } from './constants.js';

/**
 * Moves the specified attributes (or all attributes when omitted) from one element to another.
 * @param {Element} from The element to copy attributes from.
 * @param {Element} to The element to copy attributes to.
 * @param {string[]} [attributes] Optional subset of attribute names to move.
 * @returns {void}
 */
export function moveAttributes(from, to, attributes) {
  if (!attributes) {
    // eslint-disable-next-line no-param-reassign
    attributes = [...from.attributes].map(({ nodeName }) => nodeName);
  }
  attributes.forEach((attr) => {
    const value = from.getAttribute(attr);
    if (value) {
      to.setAttribute(attr, value);
      from.removeAttribute(attr);
    }
  });
}

/**
 * Moves Universal Editor instrumentation attributes from one element to another.
 * @param {Element} from The element to copy attributes from.
 * @param {Element} to The element to copy attributes to.
 * @returns {void}
 */
export function moveInstrumentation(from, to) {
  moveAttributes(
    from,
    to,
    [...from.attributes]
      .map(({ nodeName }) => nodeName)
      .filter((attr) => UE_CONSTANTS.INSTRUMENTATION_PREFIXES
        .some((prefix) => attr.startsWith(prefix))),
  );
}
