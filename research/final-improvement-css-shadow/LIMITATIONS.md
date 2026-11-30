# Limitations

1. **Closed Shadow Roots** remain explicitly unsupported. Only `element.shadowRoot` with `mode: "open"` is cloned; no privileged/CDP access is used.
2. **Inaccessible stylesheets** (`SecurityError` on `cssRules`) are not scraped; recorded as `inaccessible-stylesheets:<n>`.
3. **Missing keyframe definitions** are recorded as `missing-keyframes:<names>`; no placeholder animation is fabricated.
4. **Adopted stylesheets** attached to a shadow root are not serialized; recorded as `adopted-stylesheets-not-serialized`.
5. **Traversal caps**: shadow depth 8 and 2000 nodes; reported as `shadow-depth-limit-reached` / `shadow-node-limit-reached`.
6. **Scripts that call `attachShadow()`** are set to `type="text/plain"` in the standalone artifact so the reconstructed declarative shadow DOM is not overwritten. Other scripts are untouched.
7. **Shadow pseudo-element animations** are not emitted as separate `[data-suid]` rules; computed longhands and scoped styles are preserved, but this sub-case is partial.
8. `{html, css, mode}` compatibility is unchanged; `css` stays empty and all new CSS is embedded in `html`.
