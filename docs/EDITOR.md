# The editor (`/Editor`)

Plain JavaScript ES modules in `src/MatPixel/wwwroot/js/pixel/`: no build step, no CDN, no framework, WebGL2 for the pixels. The server delivers the page and its scripts and
never sees a picture. The CSP forbids inline script and inline style: scripts set styles through the CSSOM (`el.style.setProperty`).

The page writes two JSON blocks (type `application/json`, never executed): `#mp-config` = `{ version, user: null | { name, email, theme, admin } }`, `#mp-texts` = every text `Js.*` in the language of
the page (`ui/texts.js` → `t('Js.Cmd.Undo')`).

## Modules

| Folder | What |
| --- | --- |
| `core/` | the document, its pixels, the graphics card, strokes, history. Knows no panels and no texts, tested with `node --test` and against the graphics card (`tests/e2e/gpu.js`). |
| `ui/` | the window: what is open and chosen (`app.js`), bars, panels, dialogs, keyboard, pointer, the drafts in the browser |
| `workers/` | what would stop the window: decoding (`decode.js`), encoding PNG and JPG (`encode.js`), packing tiles (`pack.js`) |
| `editor.js` | the page: puts the parts together, sheets of the narrow window, dropping and pasting files |

### core

| Module | Owns |
| --- | --- |
| `tiles.js` | the grid: every layer is cut into tiles of 512 × 512, keys, rectangles, the limits (20 000 px a side, 120 MP) |
| `snapshot.js` | `Snapshot` = the pixels of one tile at one moment, RGBA8, colours times alpha. **It never changes**: a stroke makes new ones. Its bytes arrive later from the graphics card, and get packed when only the history needs them |
| `document.js` | the document `{ width, height, layers, active }`, a layer `{ id, name, visible, opacity, blend, tiles: Map(key → Snapshot) }`. Every function gives a **new** document that shares what did not change |
| `history.js` | `History`: a list of documents with the name of each step; undo and redo move along it. 200 steps, 512 MB, older steps are packed as the difference to their successor |
| `blend.js` | the blend modes, each as GLSL and as JavaScript; the JavaScript is the reference the tests compare the graphics card with. A new mode is one line in the table plus its text `Js.Blend.*` |
| `stroke.js` | the points of a pointer → short pieces with round ends (smooth curve, pressure) |
| `gpu.js` | `Gpu`: textures of snapshots (least recently used go first, 1 GB), mixing layers, masks of strokes, baking them into new snapshots, reading back without waiting, the loss of the graphics card |
| `engine.js` | `Engine`: shows a document on a canvas, draws a stroke. While one paints, only the active layer is mixed again, between the kept pictures of the layers below and above |
| `view.js` | zoom and place `{ z, x, y }`, fitting, the steps of the zoom |
| `io.js`, `jobs.js`, `codec.js`, `color.js` | files in and out, workers as functions, packing, colours and the palette of a picture |

```js
const engine = new Engine(canvas, { on: { zoom, lost, restored } });   // throws 'webgl2' when the browser has none
await engine.prepare(doc); engine.show(doc, rect); engine.setView({ z, x, y }); engine.resize(w, h);
engine.beginStroke({ erase, colour: [r, g, b], size, hardness, opacity, pressure }, { x, y }); engine.moveStroke(points);
const { doc, rect } = engine.endStroke();      // the new document, or null when nothing was touched
engine.pixel(x, y); await engine.small(doc, layers, 144); await engine.tiles(doc, (rect, bytes) => …);
```

**How a stroke works:** its pieces go into a mask per tile (one byte per pixel, the larger value wins, so a stroke never gets darker where it crosses itself). The mask is mixed into the layer while
drawing, and baked into new snapshots at the end. The step in the history is the document with these snapshots.

### ui

| Module | Owns |
| --- | --- |
| `app.js` | `App` = everything the window can do to a picture, and what is chosen. It emits `pictures`, `document`, `view`, `tool`, `colour`, `saving`, `busy`, `panels`, `layout`, `card`, `shown`, `changed`, `closed`; the parts listen. `window.matpixel` is this object (tests, later the desktop app) |
| `commands.js` | every command once: text, icon, keys, when it can run, what it does. The menu, the buttons, the keyboard and the list of shortcuts read it |
| `bars.js` | the header (file, pictures, zoom, export), the options of the tool, the tools, the start card |
| `colour.js`, `layers.js` | the panels: wheel, hex, colours of the picture; layers and history |
| `menu.js`, `dialogs.js`, `dom.js`, `theme.js`, `texts.js` | the menu, the dialogs (on MatUi), small helpers, light and dark |
| `pointer.js`, `keys.js` | mouse, pen, fingers; the keyboard |
| `drafts.js` | the open pictures in the browser (IndexedDB `matpixel`): written 0.9 s after a change, back after a reload or a crash. A picture belongs to one window |
| `claims.js` | which window has which picture: Web Locks, and over plain HTTP, where they do not exist, the windows ask each other (`BroadcastChannel`). A window that was asleep and lost its picture goes on with a copy |

## The window

- **Docked (default)**, like the other Mat apps: header `.mp-head`, options `.mp-bar--options`, tools `.mp-bar--tools`, `.mp-side` with colour and layers. The canvas `.mp-stage` lies between them.
- **Floating** (`.is-floating` on `.mp-ed`, menu "Floating bars", `app.setFloating`, kept in `localStorage` `mp-layout`): the canvas fills the window, the same parts are cards above it and make way
  for the brush (`.is-veiled`).
- Below 1100 px colour and layers are drawers with buttons in the header; below 760 px the tools are at the bottom and colour and layers are sheets (a fitted picture moves into the part above them).
- `app.free()` is the part of the canvas nothing covers: fitting and zooming use it.

## Speed

`node tests/e2e/speed.js <address>` measures whole frames with 24 MP and 4 or 8 full layers. The goal: 95 % below 16.7 ms on the PC of the plan (docs/PLAN.md, section 3). Measure again after a change to
`gpu.js` or `engine.js`.

## Adding things

- **A module:** run `node tools/shell.js` afterwards (the service worker keeps every module for offline use; `tests/js/shell.test.js` says when it is due).
- **A command:** an entry in `commands.js` and its text in `Resources/Texts/JsEditor.json` (English and German; keys only as full literals).
- **An icon:** a name of the sprites `wwwroot/matui/matui-icons.svg` or `wwwroot/img/app-icons.svg` (`tools/app-icons.js`).
