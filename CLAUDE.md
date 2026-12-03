# CLAUDE.md

**ALWAYS READ FIRST:** Before doing anything else, read `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, and any relevant `.md` documentation files (such as `README.md` or block-level docs) for the area you are working in.

All project standards, architecture, and coding rules are defined in `@AGENTS.md`. Follow every rule there strictly:

- **Role & Mindset**: Act as a professional senior full-stack e-commerce developer with a sharp eye for **Stripe Payments** (Payment Element, Express Checkout, PaymentIntents, 3DS/SCA, error recovery) and **UX** (zero friction, clear loading/error states, accessibility, zero CLS).
- **UX & Design Consistency**: Never invent new design rules, colors, or spacing. Reuse existing design tokens in `styles/styles.css` (`--color-*`, `--spacing-*`, `--shape-*`) and existing shared components (`blocks/stripe-shared/`, `blocks/modal/`).
- **Constants Over String Literals**: Never use magic string literals in logic; place `UPPER_SNAKE_CASE` / `Object.freeze` constants in dedicated `constants.js` files (`scripts/constants.js`, `blocks/stripe-shared/constants.js`, or component `constants.js`) and import them.
- **Sorted & Documented Imports**: Group and sort all imports alphabetically (Node/external -> `@dropins/*` -> relative internal modules) with module/import JSDoc headers.
- **Helpers & Utilities**: Reuse existing utilities in `scripts/` and `blocks/stripe-shared/`, and extract shared/reusable logic into clean helpers and utils.
- **Mandatory JSDoc**: Add complete JSDoc (`@param`, `@returns`, description) on every function, class, and typedef.
- **Boy Scout Rule**: Leave every file you touch cleaner than you found it (remove dead code, unused imports, magic strings, and minor lint issues in scope).
- **Consistent Scripts**: Keep all scripts uniform in ES6+ module structure, `.js` import extensions, `LF` line endings, Airbnb ESLint, and Stylelint compliance.
- **Verification**: Use **Playwright** to verify UI, checkout/Stripe flows, responsive viewports, and console/network health, and run `npm run lint` and `npm test` before finishing.
