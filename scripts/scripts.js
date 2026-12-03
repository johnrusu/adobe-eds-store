/**
 * @file Core Edge Delivery Services page decoration and three-phase load lifecycle.
 */

/** Internal modules */
import {
  buildBlock,
  decorateBlocks,
  decorateIcons,
  decorateTemplateAndTheme,
  loadCSS,
  loadFooter,
  loadHeader,
  loadSection,
  loadSections,
  waitForFirstImage,
} from './aem.js';
import {
  applyTemplates,
  decorateLinks,
  decorateSections,
  initializeCommerce,
  IS_DA,
  IS_UE,
  loadCommerceEager,
  loadCommerceLazy,
  loadErrorPage,
} from './commerce.js';
import {
  ARIA_ATTRS,
  DOM_SELECTORS,
  DOM_TAGS,
  PAGE_CONSTANTS,
  PAGE_LOAD_SETTINGS,
  STORAGE_KEYS,
} from './constants.js';

/*
 * Trusted Types default policy.
 *
 * This policy is defined but NOT currently enforced: the
 * `require-trusted-types-for 'script'` CSP directive that activates it has been
 * removed from the Content-Security-Policy meta in head.html. The policy is kept
 * here so enforcement can be turned back on without re-authoring it.
 *
 * Why the directive was removed: with it enforced, payment SDKs that build a
 * same-origin iframe and synchronously inject a <script> into it fail to render.
 * The Credit Card checkout flow hits this because its hosted-fields SDK does
 * exactly that. Trusted Types policies are scoped per document/realm, so the
 * child iframe inherits the CSP directive but not this default policy; the SDK's
 * `script.src` assignment in that realm then throws "This document requires
 * 'TrustedScriptURL' assignment" and the card fields never mount. Any dependency
 * that injects scripts into a same-origin iframe realm hits the same wall.
 *
 * To re-enable enforcement: add `require-trusted-types-for 'script';` back to the
 * `Content-Security-Policy` meta in head.html. Before doing so, note that the
 * policy below is a passthrough (createScriptURL/createScript return their input
 * unchanged), so enforcing it satisfies the API without adding real containment;
 * hardening it into an allowlist is the useful next step. Enforcement will also
 * re-break any same-origin-iframe SDK unless that SDK installs its own policy in
 * the iframe realm (the correct long-term fix).
 *
 * References:
 * - Directive introduced upstream: https://github.com/adobe/aem-boilerplate/pull/641
 * - Trusted Types API: https://developer.mozilla.org/en-US/docs/Web/API/Trusted_Types_API
 */
if (window.trustedTypes && window.trustedTypes.createPolicy) {
  const innerTT = window.trustedTypes.createPolicy('tt-inner', {
    createHTML: (s) => s, // avoid stack overflow
  });

  window.trustedTypes.createPolicy('default', {
    createHTML: (input, type, sink) => {
      let processedInput = input;
      if (/srcdoc\s*=/i.test(processedInput)) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('iframe[srcdoc]').forEach((el) => el.removeAttribute('srcdoc'));
        processedInput = doc.body.innerHTML;
      }
      if (sink.includes('createContextualFragment') || sink.includes('Document write')) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('script').forEach((el) => el.remove());
        processedInput = doc.body.innerHTML;
      }
      return processedInput;
    },
    createScriptURL: (input) => input,
    createScript: (input) => input,
  });
}

/**
 * Loads `fonts.css` and sets a session storage flag outside localhost.
 * @returns {Promise<void>}
 */
async function loadFonts() {
  await loadCSS(`${window.hlx.codeBasePath}${PAGE_CONSTANTS.FONTS_CSS_PATH}`);
  try {
    if (!window.location.hostname.includes(PAGE_CONSTANTS.LOCALHOST)) {
      sessionStorage.setItem(STORAGE_KEYS.FONTS_LOADED, 'true');
    }
  } catch (e) {
    // do nothing
  }
}

/**
 * Turns `/widgets/...` links into widget blocks.
 * @param {Element} main The container element.
 * @returns {void}
 */
function buildWidgetAutoBlocks(main) {
  const widgetLinks = [...main.querySelectorAll(PAGE_CONSTANTS.WIDGET_LINK_SELECTOR)];
  widgetLinks.forEach((link) => {
    if (link.closest(PAGE_CONSTANTS.WIDGET_CLASS)) return;
    const newLink = link.cloneNode(true);
    const widgetBlock = buildBlock(PAGE_CONSTANTS.WIDGET_BLOCK_NAME, { elems: [newLink] });
    const p = link.closest(DOM_TAGS.P);
    if (
      p
      && p.querySelectorAll(DOM_TAGS.A).length === 1
      && p.querySelector(DOM_TAGS.A) === link
      && p.textContent.trim() === link.textContent.trim()
    ) {
      p.replaceWith(widgetBlock);
    } else {
      link.replaceWith(widgetBlock);
    }
  });
}

/**
 * Builds all synthetic blocks in a container element.
 * @param {Element} main The container element.
 * @returns {void}
 */
function buildAutoBlocks(main) {
  try {
    // auto load `*/fragments/*` references
    const fragments = [...main.querySelectorAll(PAGE_CONSTANTS.FRAGMENT_LINK_SELECTOR)]
      .filter((f) => !f.closest(PAGE_CONSTANTS.FRAGMENT_CLASS));
    if (fragments.length > 0) {
      // eslint-disable-next-line import/no-cycle
      import('../blocks/fragment/fragment.js').then(({ loadFragment }) => {
        fragments.forEach(async (fragment) => {
          try {
            const { pathname } = new URL(fragment.href);
            const frag = await loadFragment(pathname);
            fragment.parentElement.replaceWith(...frag.children);
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('Fragment loading failed', error);
          }
        });
      });
    }
    buildWidgetAutoBlocks(main);
  } catch (error) {
    console.error('Auto Blocking failed', error);
  }
}

/**
 * Decorates formatted links to style them as buttons.
 * @param {HTMLElement} main The main container element.
 * @returns {void}
 */
function decorateButtons(main) {
  main.querySelectorAll(DOM_SELECTORS.PARAGRAPH_LINK).forEach((a) => {
    a.title = a.title || a.textContent;
    const p = a.closest(DOM_TAGS.P);
    const text = a.textContent.trim();

    // quick structural checks
    if (a.querySelector(DOM_TAGS.IMG) || p.textContent.trim() !== text) return;

    // skip URL display links
    try {
      if (new URL(a.href).href === new URL(text, window.location).href) return;
    } catch { /* continue */ }

    // require authored formatting for buttonization
    const strong = a.closest(DOM_TAGS.STRONG);
    const em = a.closest(DOM_TAGS.EM);
    if (!strong && !em) return;

    p.className = PAGE_CONSTANTS.BUTTON_WRAPPER_CLASS;
    a.className = PAGE_CONSTANTS.BUTTON_CLASS;
    if (strong && em) { // high-impact call-to-action
      a.classList.add(PAGE_CONSTANTS.BUTTON_ACCENT_CLASS);
      const outer = strong.contains(em) ? strong : em;
      outer.replaceWith(a);
    } else if (strong) {
      a.classList.add(PAGE_CONSTANTS.BUTTON_PRIMARY_CLASS);
      strong.replaceWith(a);
    } else {
      a.classList.add(PAGE_CONSTANTS.BUTTON_SECONDARY_CLASS);
      em.replaceWith(a);
    }
  });
}

/**
 * Shows an immediate loading state while the catalog block and its data load.
 * This must be created before commerce initialization because that step can
 * wait on GraphQL before the normal AEM block loading UI is available.
 * @param {string} messageText Accessible status message displayed beside the spinner.
 * @returns {() => void} Removes the loading state.
 */
function showCommercePageLoader(messageText) {
  const loader = document.createElement(DOM_TAGS.DIV);
  loader.className = PAGE_CONSTANTS.LOADER_CLASS;
  loader.setAttribute(ARIA_ATTRS.ROLE, ARIA_ATTRS.ROLE_STATUS);
  loader.setAttribute(ARIA_ATTRS.LIVE, ARIA_ATTRS.LIVE_POLITE);

  const spinner = document.createElement(DOM_TAGS.SPAN);
  spinner.className = PAGE_CONSTANTS.LOADER_SPINNER_CLASS;
  spinner.setAttribute(ARIA_ATTRS.HIDDEN, ARIA_ATTRS.TRUE);

  const message = document.createElement(DOM_TAGS.SPAN);
  message.className = PAGE_CONSTANTS.LOADER_MESSAGE_CLASS;
  message.textContent = messageText;

  loader.append(spinner, message);
  document.body.append(loader);
  document.body.classList.add(PAGE_CONSTANTS.LOADING_BODY_CLASS);

  return () => {
    loader.remove();
    document.body.classList.remove(PAGE_CONSTANTS.LOADING_BODY_CLASS);
  };
}

let hideCommercePageLoader;

/**
 * Decorates the main element.
 * @param {Element} main The main element.
 * @returns {void}
 */
export function decorateMain(main) {
  decorateLinks(main);
  decorateIcons(main);
  buildAutoBlocks(main);
  decorateSections(main);
  decorateBlocks(main);
  decorateButtons(main);
}

/**
 * Loads everything needed to get to LCP.
 * @param {Document} doc The document element.
 * @returns {Promise<void>}
 */
async function loadEager(doc) {
  document.documentElement.lang = PAGE_CONSTANTS.DEFAULT_LANG;
  decorateTemplateAndTheme();

  const main = doc.querySelector(DOM_TAGS.MAIN);
  if (main) {
    hideCommercePageLoader?.();
    let loadingMessage = PAGE_CONSTANTS.LOADING_PAGE_TEXT;
    if (main.querySelector(PAGE_CONSTANTS.PLP_SELECTOR)) {
      loadingMessage = PAGE_CONSTANTS.LOADING_PRODUCTS_TEXT;
    } else if (main.querySelector(PAGE_CONSTANTS.PDP_SELECTOR)) {
      loadingMessage = PAGE_CONSTANTS.LOADING_PRODUCT_TEXT;
    }
    hideCommercePageLoader = showCommercePageLoader(loadingMessage);

    try {
      await initializeCommerce();
      decorateMain(main);
      applyTemplates(doc);
      await loadCommerceEager();
    } catch (e) {
      console.error('Error initializing commerce configuration:', e);
      loadErrorPage(PAGE_LOAD_SETTINGS.CONFIG_ERROR_STATUS);
    }
    document.body.classList.add(PAGE_CONSTANTS.APPEAR_CLASS);
    await loadSection(main.querySelector(PAGE_CONSTANTS.SECTION_SELECTOR), waitForFirstImage);
  }

  try {
    /* if desktop (proxy for fast connection) or fonts already loaded, load fonts.css */
    if (window.innerWidth >= PAGE_LOAD_SETTINGS.DESKTOP_FONT_BREAKPOINT_PX
      || sessionStorage.getItem(STORAGE_KEYS.FONTS_LOADED)) {
      loadFonts();
    }
  } catch (e) {
    // do nothing
  }
}

/**
 * Loads everything that doesn't need to be delayed.
 * @param {Document} doc The document element.
 * @returns {Promise<void>}
 */
async function loadLazy(doc) {
  loadHeader(doc.querySelector(DOM_TAGS.HEADER));

  const main = doc.querySelector(DOM_TAGS.MAIN);
  try {
    await loadSections(main);
  } finally {
    hideCommercePageLoader?.();
    hideCommercePageLoader = undefined;
  }

  const { hash } = window.location;
  const element = hash ? doc.getElementById(hash.substring(1)) : false;
  if (hash && element) element.scrollIntoView();

  loadFooter(doc.querySelector(DOM_TAGS.FOOTER));

  loadCommerceLazy();

  loadCSS(`${window.hlx.codeBasePath}${PAGE_CONSTANTS.LAZY_CSS_PATH}`);
  loadFonts();
}

/**
 * Loads everything that happens a lot later,
 * without impacting the user experience.
 * @returns {void}
 */
function loadDelayed() {
  window.setTimeout(() => {
    import('./delayed.js').catch((error) => {
      console.warn('Delayed functionality could not be loaded.', error);
    });
  }, PAGE_LOAD_SETTINGS.DELAYED_LOAD_TIMEOUT_MS);
  // load anything that can be postponed to the latest here
}

/**
 * Runs the three-phase EDS page load lifecycle (eager, lazy, delayed).
 * @returns {Promise<void>}
 */
async function loadPage() {
  await loadEager(document);
  await loadLazy(document);
  loadDelayed();
}

// UE Editor support before page load
if (IS_UE) {
  // eslint-disable-next-line import/no-unresolved
  await import(`${window.hlx.codeBasePath}${PAGE_CONSTANTS.UE_SCRIPT_PATH}`)
    .then(({ default: ue }) => ue());
}

loadPage();

/**
 * Loads Document Authoring (DA) live preview support when running inside DA.
 * @returns {Promise<void>}
 */
(async function loadDa() {
  if (!IS_DA) return;
  // eslint-disable-next-line import/no-unresolved
  import(PAGE_CONSTANTS.DA_PREVIEW_SCRIPT_URL)
    .then(({ default: daPreview }) => daPreview(loadPage));
}());
