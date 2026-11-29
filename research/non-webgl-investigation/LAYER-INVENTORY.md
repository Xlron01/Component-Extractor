# WP-NWS-01 — Layer Inventory (`light-follow`)

Evidence: `evidence/inventory.json`, `evidence/inventory.png`. Viewport 1440×900, DPR 1.

## Canvas

| Property | Value |
|---|---|
| Count | 1 |
| Rect / attributes | 0,0,1440,900 / 1440×900 |
| Context | WebGL2 |
| Position / z-index | absolute / auto |
| Ancestor wrapper | `div.absolute.inset-0.-z-10` (z-index **-10**) → `div.relative.h-full.w-full` → `main.relative...overflow-hidden` → `body` |
| Opacity / visibility / display | 1 / visible / block |
| transform / filter / backdrop-filter / mix-blend-mode | none / none / none / normal |
| mask / clip-path / overflow | none / none / clip |
| Background | transparent (`rgba(0,0,0,0)`); dark page background `rgb(10,10,10)` on body |
| pointer-events | auto |

The canvas covers the whole viewport but sits in a negative-z container behind the page
content. At (720,450) the topmost element is sidebar text, not the canvas; at (200,400)
and (1200,700) the stack includes main/body/div/canvas. Pointer events therefore reach the
page through DOM ancestors, not necessarily through the canvas element.

## Overlapping / special layers

- One decorative element near the top: `pointer-events-none absolute -top-0.5 left-1/2
  -translate-x-1/2 w-[250px]...`, rect ~520,-2,400×12, `filter: blur(8px)`, `opacity:0.35`.
  This belongs to the top promo banner.
- Two SVG `<path>` elements with masks (icons only, zero/16×8 px).
- No other element with non-normal blend mode, filter, transform or opacity <1.

## Pointer targets

`elementsFromPoint` at three probe points shows sidebar/main DOM elements above the canvas.
No custom cursor element was found. Playwright screenshots do not include the OS cursor;
`document.documentElement.style.cursor='none'` was applied in all comparisons as an extra
 precaution.

## Compositing conclusion

The canvas is transparent and composited over the page background, behind DOM content.
Any visual difference could in principle come from (a) canvas pixels, (b) DOM/compositing
layers above it, or (c) dynamic text in the top banner. The next sections separate those.
