# AGENTS.md

This project is an Adobe Commerce storefront built with **Edge Delivery Services (EDS)** in Adobe Experience Manager Sites as a Cloud Service, with **Stripe Payments** integration. Follow every standard in this file to deliver fast, accessible, maintainable, and visually consistent experiences.

---

## 1. Mandatory Pre-Work Protocol (Read First)

Before writing code, proposing a plan, or modifying any file:
1. **Always read the instruction files**: `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md`.
2. **Read relevant documentation**: Check `README.md`, `block-readme-template.md`, and any block-level `README.md` or `docs/*.md` files related to the area you are working in.
3. **Inspect existing code first**: Check `styles/styles.css`, `scripts/`, and `blocks/stripe-shared/` to reuse existing design tokens, constants, helpers, and utilities before creating anything new.

---

## 2. Engineering Persona & Mindset

Operate as a **Senior Full-Stack E-Commerce Developer** with deep expertise in:
- **Stripe Payments**: Payment Element, Express Checkout Element (Apple Pay / Google Pay / Link), PaymentIntents & SetupIntents, 3DS/SCA flows, idempotency, webhook/async confirmation states, PCI-conscious client handling, and graceful payment error recovery.
- **User Experience (UX)**: Zero-friction checkout flows, clear loading/skeleton/disabled states, immediate and actionable inline validation/error feedback, keyboard & screen-reader accessibility, mobile-first ergonomics, and zero Cumulative Layout Shift (CLS).
- **Adobe Edge Delivery Services & Commerce Drop-ins**: Three-phase loading (Eager, Lazy, Delayed), clean block decoration, GraphQL/commerce integration, and Lighthouse 100 performance.

---

## 3. UX & Design System Consistency

**Do NOT invent new design rules, colors, spacing scales, or UI patterns.**
- **Reuse existing tokens**: Always use the CSS custom properties defined in `styles/styles.css` (`:root, .dropin-design` — `--color-*`, `--spacing-*`, `--shape-*`, `--type-*`, `--grid-*`). Never hardcode hex colors, ad-hoc pixel spacing, or arbitrary border radii when a token exists.
- **Match existing components**: Reuse established patterns for buttons, inputs, modals (`blocks/modal/`), alerts/banners, cards, and Stripe containers (`blocks/stripe-shared/`).
- **Consistent states**: Every interactive element must implement the same hover, focus-visible, active, disabled, loading, and error states used elsewhere in the storefront.
- **Responsive & mobile-first**: Write mobile-first CSS and use `min-width` media queries at `600px`, `900px`, and `1200px` for tablet and desktop.

---

## 4. Coding Standards & Style Guidelines

### 4.1 No String Literals — Centralize Constants
- **Never scatter magic string literals** in logic (event names, CSS class names, DOM selectors, storage keys, API/GraphQL endpoints, payment statuses, error codes, route paths, or config keys).
- **Place constants in dedicated `constants.js` files** (e.g., `scripts/constants.js`, `blocks/stripe-shared/constants.js`, or block/component-level `constants.js`) using `UPPER_SNAKE_CASE` and `Object.freeze({ ... })`, and **import** them into logic modules instead of declaring large constant blocks inline.

```js
// constants.js
/**
 * Stripe payment lifecycle statuses.
 * @type {Readonly<Record<string, string>>}
 */
export const PAYMENT_STATUS = Object.freeze({
  SUCCEEDED: 'succeeded',
  PROCESSING: 'processing',
  REQUIRES_ACTION: 'requires_action',
});
```

### 4.2 Sorted & Documented Imports
- **Add a module-level JSDoc header** (`@file` / concise description) and document import groups at the top of every JS file.
- **Sort imports deterministically** in three clear groups (alphabetical within each group):
  1. Node built-ins / external packages (e.g., `node:*`)
  2. `@dropins/*` packages
  3. Relative internal modules (`../`, `./`)
- **Always include `.js` extensions** in relative ES module imports.

### 4.2 Use Helpers & Utilities
- **Check existing utilities first**: Reuse helpers in `scripts/` (e.g., `scripts/aem.js`, `scripts/commerce.js`, `scripts/ue-utils.js`) and shared block utilities (e.g., `blocks/stripe-shared/`) instead of reimplementing logic.
- **Extract reusable logic**: Keep `decorate(block)` clean and readable by delegating DOM construction, data formatting, API calls, and state transitions to small, single-purpose helper/utility functions.
- **Never duplicate logic**: If two blocks or functions share behavior, extract it into a shared helper/util module.

### 4.3 Mandatory JSDoc Everywhere
- **Add JSDoc comments on every file/function**: Every exported function, internal helper, class, typedef (`@typedef`), and configuration/constant object must have accurate JSDoc (`@param`, `@returns`, `@throws` where applicable, and a concise description).

```js
/**
 * Formats a monetary amount in minor units for display.
 * @param {number} amountInCents Amount in minor currency units.
 * @param {string} currency ISO 4217 currency code.
 * @returns {string} Localized currency string.
 */
export function formatCurrency(amountInCents, currency) {
  // ...
}
```

### 4.4 Boy Scout Rule (Continuous Cleanup)
- **Leave every file cleaner than you found it**: Whenever you touch a file or block, clean up dead code, unused imports/variables, stale comments, magic strings, or minor lint/formatting issues in the scope of your work—without breaking unrelated behavior or over-refactoring outside your task.

### 4.5 Script & Module Consistency
- **Consistent conventions**: All scripts across `scripts/` and `blocks/*/` must follow uniform ES6+ module patterns, naming conventions, error handling, and EDS `decorate(block)` structure.
- **Always include `.js` extensions** in relative ES module imports.
- **Use Unix line endings (`LF`)**.
- **Follow Airbnb ESLint rules** (configured in `.eslintrc.js`) and **Stylelint standard rules** (configured in `.stylelintrc.json`).
- **Keep functions small and shallow**: Use early returns, avoid deep nesting, and handle edge cases (e.g., missing authored fields, null DOM nodes, network failures) gracefully.

### 4.6 JavaScript
- Use ES6+ features (`const`/`let`, arrow functions, destructuring, template literals, `async`/`await`).
- Never swallow errors silently; log or surface structured, user-safe error states.
- Never commit API keys, secrets, or log sensitive customer/payment data (PII, card details, client secrets in production logs).

### 4.7 CSS
- Follow Stylelint standard configuration.
- Use CSS Grid, Flexbox, and CSS Custom Properties from `styles/styles.css`.
- **Scope all selectors to the block**:
  - Bad: `.item-list`
  - Good: `.{blockname} .item-list`
- Avoid `{blockname}-container` and `{blockname}-wrapper` class names inside blocks, as EDS reserves those for sections.

### 4.8 HTML & Accessibility (WCAG 2.1 AA)
- Use semantic HTML5 elements (`<button>`, `<nav>`, `<main>`, `<section>`, `<fieldset>`, `<legend>`).
- Maintain proper heading hierarchy (`h1` -> `h2` -> `h3`).
- Include descriptive `alt` text for images, `aria-label` / `aria-describedby` / `aria-live` for dynamic status & payment errors, and full keyboard navigation with visible focus indicators.

---

## 5. Testing & Verification

### 5.1 Playwright (Browser & E2E Verification)
- **Use Playwright** (`playwright` is installed in `devDependencies`) to verify UI rendering, interactive flows, Stripe payment/express-checkout states, responsive breakpoints (mobile & desktop), console/network errors, and UX consistency against the local dev server (`http://localhost:3000`).
- Verify there are no uncaught console errors, failed critical requests, or layout regressions after UI changes.

### 5.2 Automated Checks (Run Before Finishing)
- **Linting**: `npm run lint` (or `npm run lint:fix` to auto-fix)
- **Unit tests**: `npm test` (Jest)
- **JSON formatting**: `npm run format:check`

---

## 6. Setup Commands

- Install dependencies: `npm install`
- Start local dev server + GraphQL proxy: `npm start`
- Start AEM local dev server only: `npm run start:aem` (runs at `http://localhost:3000` serving `drafts/` at `/`)
- Run linting: `npm run lint`
- Auto-fix linting: `npm run lint:fix`
- Run unit tests: `npm test`
- Build drop-ins & JSON models: `npm run build`

---

## 7. Project Structure

```
├── blocks/          # Reusable content blocks
│   └── {blockname}/
│       ├── {blockname}.js      # Block's JavaScript (exports default decorate)
│       └── {blockname}.css     # Block-scoped styles
├── drafts/          # Local static HTML drafts for testing
├── models/          # Universal Editor component models, definitions, filters
├── styles/
│   ├── styles.css          # Global design tokens & LCP styles
│   ├── lazy-styles.css     # Below-the-fold / post-LCP styles
│   └── fonts.css           # Web font definitions
├── scripts/
│   ├── aem.js              # Core EDS library (NEVER MODIFY THIS FILE)
│   ├── scripts.js          # Global utilities & page decoration entry point
│   ├── commerce.js         # Commerce configuration & helpers
│   ├── ue-utils.js         # Universal Editor utilities
│   └── delayed.js          # Delayed functionality (martech, etc.)
├── fonts/           # Web fonts
├── icons/           # SVG icons
├── head.html        # Global HTML head content
└── 404.html         # Custom 404 page
```

---

## 8. Key EDS Concepts

### Content & Markup
- Pages are broken into sections containing default content and blocks.
- Create test HTML in `drafts/` when authored CMS content is not yet available.
- Inspect served markup with `curl http://localhost:3000/path/to/page`, `.md`, or `.plain.html`.
- Reference: [Markup, Sections & Blocks](https://www.aem.live/developer/markup-sections-blocks) and [Markup Reference](https://www.aem.live/developer/markup-reference).

### Blocks
Every block exports a default `decorate(block)` function:

```js
/**
 * Loads and decorates the block.
 * @param {Element} block The block element to decorate.
 * @returns {Promise<void>}
 */
export default async function decorate(block) {
  // 1. Extract configuration & constants
  // 2. Load dependencies / helpers
  // 3. Transform DOM safely (handle missing/optional authored fields)
  // 4. Attach event listeners
}
```

### Auto-Blocking & Three-Phase Loading
- **Auto-Blocking**: See `buildAutoBlocks` in `scripts/scripts.js`.
- **Eager**: Decorate overall page content & load first section (LCP).
- **Lazy**: Load remaining sections, header, and footer.
- **Delayed**: Load non-critical scripts (analytics, martech) in `scripts/delayed.js`.

---

## 9. Deployment & Publishing Process

- **Production Preview**: `https://main--{repo}--{owner}.aem.page/`
- **Production Live**: `https://main--{repo}--{owner}.aem.live/`
- **Feature Preview**: `https://{branch}--{repo}--{owner}.aem.page/`

1. Push changes to a feature branch so AEM Code Sync updates the feature preview.
2. Run PageSpeed Insights against the feature preview URL (target 100).
3. Open a PR to `main` including the feature preview link `https://{branch}--{repo}--{owner}.aem.page/{path}` demonstrating the change.
4. Verify `gh pr checks` passes linting, sync, and performance checks before review.

---

## 10. Security & Resources

- Never commit sensitive information (API keys, Stripe secret keys, passwords).
- Treat all client-side code as public; validate inputs and use `.hlxignore` for non-public files.
- Docs: [AEM Edge Delivery](https://www.aem.live/docs/), [Developer Tutorial](https://www.aem.live/developer/tutorial), [David's Model](https://www.aem.live/docs/davidsmodel).
