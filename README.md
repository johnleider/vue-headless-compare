# vue-headless-compare

Same Vite production build, same page, three headless Vue libraries. Library cost is the fixture's JS gzip minus a Vue-only page. Mount time is a `v-if` toggle inside an already mounted app.

Checked-in numbers are in [results/](results/). They came from one run on 2026-12-27. Re-running on another machine will not reproduce the milliseconds. The size ratios are the part that should travel.

## Published run

| | |
|---|---|
| OS | Ubuntu 24.04.4 LTS on WSL2 |
| Kernel | 6.18.33.2-microsoft-standard-WSL2 |
| CPU | AMD Ryzen 9 9950X3D. The guest saw 16 logical CPUs: 1 socket, 8 cores, 2 threads per core |
| RAM | 61.6 GiB visible to the guest |
| Node | v26.1.0 |
| pnpm | 12.25.1, `node-linker=hoisted` |
| Browser | Chrome for Testing 151.0.7922.34, Playwright 1.62.1 (`chromium-1234`) |

Packages, pinned in `package.json`: `@vuetify/v0` 1.5.0, `reka-ui` 2.13.1, `@ui-sdk/vue` and `@ui-sdk/core` 0.1.0-beta.26, `@nuxt/ui` 4.13.3, `vue` 3.5.48, `vite` 7.3.8.

## Scripts

`measure.mjs` is the first pass. It builds a Vue-only page, a v0 button, a v0 Select, a Reka Select, a UI SDK button, a UI SDK Select, and Nuxt UI `UButton`, `USelect`, and `USelectMenu`. Runtime samples are the Select fixtures. Output: `results.json`. Snapshot: [results/2026-12-27-select.json](results/2026-12-27-select.json).

`measure-wide.mjs` is the overlap pass. Button, Checkbox, Slider, Tabs (3 panels), Dialog, Select (100 items), Combobox (100 items), and one page that mounts all of them. Libraries are `@vuetify/v0`, `reka-ui`, and `@ui-sdk/vue`. Reka has no Button. Nuxt UI is not in this pass. Output: `results-wide.json`. Snapshot: [results/2026-12-27-wide.json](results/2026-12-27-wide.json).

## Run

```sh
pnpm install
pnpm exec playwright install chromium
pnpm measure:wide
```

`CHROME` overrides the browser binary. The default is Playwright's `chromium.executablePath()`.

`ONLY=v0-select,reka-select` limits `measure-wide.mjs` to those fixtures.

`pnpm audit` is a separate pass. It server-renders each overlap control with `renderToString`, then checks role, keyboard, typeahead, and focus return in Chromium. Select and Combobox use the labels Apple, Banana, and Cherry so typeahead has distinct first letters. It is not a timer, and it does not replace the size or mount numbers above. Output is `results/<date>-audit.json`. `ONLY=v0-select` limits that pass too. The packages are the pins in `package.json`.

The 2026-12-30 run is [results/2026-12-30-audit.json](results/2026-12-30-audit.json). Same machine as the table above. `@vuetify/v0` 1.5.0, so the closed-panel change on `dev` is not in it. `renderToString` succeeded for every control except the v0 Combobox, which throws `HTMLElement is not defined` while resolving the popover element. Closed v0 Dialog HTML contains the dialog. Closed v0 Select HTML contains the panel and no options. Reka and UI SDK omit those nodes until open. Keyboard checks passed on all three: checkbox Space, slider arrows, tab arrows plus Home and End, dialog focus in and back on Escape, select typeahead to Banana, and a combobox query `Ban` that leaves Banana. v0 Select opens with nothing highlighted, and the first ArrowDown highlights Apple. Reka and UI SDK open on Apple, and ArrowDown moves to Banana. The UI SDK slider is a native range input, so the row reads that input's value.

## How a number is taken

Each fixture is its own Vite production build (`minify: esbuild`, no sourcemap, CSS not code-split). Gzip is the sum of per-file gzip sizes. The delta subtracts the Vue-only page from that sum.

The page mounts Vue, then flips `show` on and off. The timer starts when `show` becomes true and stops after `nextTick` and one animation frame. Transitions are forced off. Each case takes 12 samples and drops the first 2. The reported time is the median of the other 10.

Select opens with an in-page `pointerdown` and `click`, then waits until 100 elements have `role="option"`. Combobox focuses the input, clicks it, and sends Arrow Down, then waits for the same 100 options. Dialog opens with a trusted Playwright click, because `showModal()` ignores an untrusted one, and waits for a visible `role="dialog"`. The dialog time includes that click, so it does not compare with the list-open time.

One control of any library lands near 15 ms on the published machine. A native button lands there too. That row is the floor of this timer.

## Reading the wide result

On the published machine, JS gzip over the Vue-only page:

| Control | v0 | Reka | UI SDK |
|---|---:|---:|---:|
| Button | +10.8 kB |  | +13.9 kB |
| Checkbox | +9.6 kB | +8.6 kB | +20.2 kB |
| Slider | +12.2 kB | +9.8 kB | +23.6 kB |
| Tabs, 3 panels | +9.1 kB | +9.8 kB | +24.5 kB |
| Dialog | +11.2 kB | +16.2 kB | +58.0 kB |
| Select, 100 items | +12.7 kB | +34.7 kB | +78.1 kB |
| Combobox, 100 items | +16.9 kB | +39.7 kB | +79.5 kB |
| All of those, one page | +27.2 kB | +58.8 kB | +111.6 kB |

kB is gzip bytes / 1000. Every fixture in that run shipped 0 CSS. Headless packages do not include an app stylesheet. `@ui-sdk/core/web.css` was not imported.

Fifty closed copies. Select: v0 14 ms, UI SDK 11 ms, Reka 345 ms. Tabs: v0 14 ms, UI SDK 11 ms, Reka 28 ms. The combined page, 50 copies: v0 67 ms, UI SDK 74 ms, Reka 540 ms.

Opening one Select or one Combobox to 100 options took 16–17 ms for all three. Opening one Dialog took 39–41 ms for all three.

v0 leaves the Select, Combobox, and Dialog content nodes in the document while they are closed. Reka and UI SDK do not. The option elements stay out until open in all three.

The Select deltas in `measure.mjs` are a few tenths of a kB away from this table. That script's Vue page is a single button. This script wraps every copy in a `v-for`. Same packages.
