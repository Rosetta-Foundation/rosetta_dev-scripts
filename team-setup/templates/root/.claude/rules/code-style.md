# Code Style

## Application source

Use strict TypeScript for all JavaScript-platform application code in every Rosetta package. This covers browser UI, workers, server and serverless code, CLIs, connectors and executable examples. Use TypeScript with or without a UI framework. Existing JavaScript does not authorize new JavaScript.

- Write application source in `.ts`, `.tsx`, `.mts` or `.cts`. Do not handwrite `.js`, `.jsx`, `.mjs`, `.cjs`, inline scripts, event attributes or executable JavaScript strings for application behavior.
- Include every application module in a strict compiler project. Use a separate browser project when server globals or libraries differ. Keep `strict: true`, every strict subcheck enabled, `allowJs` off and `noCheck` off. Do not use suppression comments or blanket casts to bypass the check. Validate untrusted input at its boundary.
- Make the build and pull request CI fail on compiler errors, untyped application sources and missing compiler coverage. Check the effective project file lists against each source tree. Bundling and transpiling alone do not check types.
- During review, check newly added paths and entry points, including code embedded in a page. Track legacy gaps explicitly and migrate the affected module when changing its behavior.

## Exceptions

- Build and maintenance tooling, configuration, test harnesses and fixtures may use JavaScript when the package documents their purpose and paths. A shipped feature or runtime connector remains application code regardless of its directory.
- Compiler output, generated bundles and unmodified third-party assets may be JavaScript. Keep these separate from authored sources. Document the generator or upstream source and regenerate changes.
- This rule addresses the JavaScript ecosystem. It does not require rewriting native code or other languages in TypeScript.

## Web appearance

Default every new or updated web interface to **System**. Follow the device's light or dark preference on first visit and while the page is open. Offer an accessible appearance control with System, Light and Dark. Institute designs use Daylight for light and Midnight for dark. Keep Harbor available as an explicit choice on surfaces that support it.

- Keep the selected preference separate from the displayed palette. Respect existing valid overrides. Persist explicit choices locally per origin and remove the override when System is selected. Recover from unavailable storage or invalid values without blocking the page.
- Use shared palette tokens and set the resolved CSS color scheme for native controls. Check text, focus, links, disabled states, form controls and narrow layouts in both modes.
- Test first visit in each scheme, live device changes, override persistence across reload, returning to System and blocked storage. Include entry screens, embedded views and offline examples in the review.

## Formatting

- Prettier: single quotes, semicolons, 2-space indent, 80 char width
- No unused variables or imports
- Prefer `const` over `let`; never use `var`
