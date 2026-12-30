/**
 * For stories that end with an open menu or select. Radix hides the page behind it from
 * screen readers and keeps the focus inside, but axe cannot see the focus trap and reports
 * the hidden trigger. The keyboard steps of those stories check the focus instead.
 */
export const openMenuA11y = {
  a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
};
