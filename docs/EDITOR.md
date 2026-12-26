# The editor (`/Editor`)

Plain JavaScript ES modules in `src/MatPixel/wwwroot/js/pixel/`: no build step, no CDN, no framework, WebGL2 for the pixels. The server delivers the page and its scripts and
gets a picture only when somebody with an account saves it there (`docs/SERVER.md`). The CSP forbids inline script and inline style: scripts set styles through the CSSOM (`el.style.setProperty`).

The page writes two JSON blocks (type `application/json`, never executed): `#mp-config` = `{ version, user: null | { name, email, theme, admin } }`, `#mp-texts` = every text `Js.*` in the language of
the page (`ui/texts.js` → `t('Js.Cmd.Undo')`).

## Modules

| Folder | What |
| --- | --- |
| `core/` | the document, its pixels, the graphics card, strokes, history. Knows no panels and no texts, tested with `node --test` and against the graphics card (`tests/e2e/gpu.js`). |
| `ui/` | the window: what is open and chosen (`app.js`), tools, bars, panels, dialogs, keyboard, pointer, files, the drafts in the browser |
| `workers/` | what would stop the window: `decode.js` (pictures and TIFF), `encode.js` (PNG, JPG, WebP), `files.js` (`.matpixel`, `.ora`), `psd.js`, `flood.js` (wand, bucket), `pack.js` (tiles) |
| `editor.js` | the page: puts the parts together, sheets of the narrow window, dropping and pasting files, the app around it (`docs/HOST.md`) |
| `wwwroot/lib` | libraries of others, unchanged: ag-psd, UTIF, pako (versions and licences in its README). Only workers load them |
| `wwwroot/fonts`, `css/fonts.css` | the sixteen fonts of the text tool with their licences; the browser loads a file when a text uses it |

### core

| Module | Owns |
| --- | --- |
| `tiles.js` | the grid: every layer is cut into tiles of 512 × 512, keys, rectangles, the limits (20 000 px a side, 120 MP) |
| `snapshot.js` | `Snapshot` = the pixels of one tile at one moment, RGBA8, colours times alpha, or one channel for masks and selections. **It never changes**: a stroke makes new ones. Its bytes arrive later from the graphics card, and get packed when only the history needs them |
| `document.js` | the document `{ width, height, layers, active, onMask, selection }` and what changes it. `layers` is a flat list from the bottom to the top; a group is a layer, and what lies in it has its id as `parent`. Every function gives a **new** document that shares what did not change |
| `layers.js` | a layer as plain values and back, with everything checked: files, drafts and the clipboard use it |
| `mask.js` | selections and masks: shapes with exact edges, add, subtract, intersect, soften |
| `scale.js` | the place of a slider and the value it means, and how that is written |
| `matrix.js` | 3 × 3 matrices: moving, scaling, turning, pulling a corner |
| `history.js` | `History`: a list of documents with the name of each step; undo and redo move along it. 200 steps, 512 MB, older steps are packed as the difference to their successor |
| `blend.js` | the blend modes, each as GLSL and as JavaScript; the JavaScript is the reference the tests compare the graphics card with. A new mode is one line in the table plus its text `Js.Blend.*` |
| `adjust.js` | the adjustments (light, levels, curves, hue, black and white), also twice: GLSL and JavaScript |
| `effects.js`, `filters.js` | what shadow, glow, outline, blur, sharpen, pixels and noise mean, and how the graphics card computes them, tile by tile with room around |
| `draw.js` | text and shapes → tiles, from numbers and a matrix, so they stay sharp however often they change |
| `flood.js` | from one pixel to everything of nearly the same colour (wand, bucket), in a worker |
| `stroke.js` | the points of a pointer → short pieces with round ends (smooth curve, pressure) |
| `gpu.js`, `shaders.js` | `Gpu`: textures of snapshots (least recently used go first, 1 GB), mixing layers, masks of strokes, warping, baking into new snapshots, reading back without waiting, the loss of the graphics card; and its programs |
| `engine.js` | `Engine`: shows a document on a canvas, draws a stroke. While one paints, only the active layer is mixed again, between the kept pictures of the layers below and above |
| `view.js` | zoom and place `{ z, x, y }`, fitting, the steps of the zoom |
| `ora.js`, `zip.js`, `xml.js`, `png.js`, `pieces.js` | `.matpixel` and OpenRaster: what stands in them, the archive, exact PNGs row by row, rows ↔ tiles |
| `psd.js` | a document ↔ the tree of ag-psd |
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

**Kinds of layers** (`kind`): `pixels`, `text`, `shape`, `fill`, `adjust`, `group`. Every layer has tiles except adjustments and groups; text, shapes and fills make theirs from their numbers. `under` holds the
effects (shadow, glow, outline) and the tiles they make, `mask` the mask `{ tiles, rest, on }` (255 shows, 0 hides).

### ui

| Module | Owns |
| --- | --- |
| `app.js` | `App` = everything the window can do to a picture, and what is chosen. It emits `pictures`, `document`, `view`, `tool`, `colour`, `setting`, `session`, `saving`, `busy`, `panels`, `layout`, `card`, `shown`, `sheet`, `changed`, `closed`, `files`, `places`, `settings`; the parts listen. `window.matpixel` is this object (tests) |
| `edit.js` | what one can do to the picture: selection, clipboard, layers, masks, effects, sizes. Every function makes one step of the history |
| `tools/` | one file per family of tools; `index.js` says what a tool is |
| `overlay.js`, `context.js` | what tools draw above the picture (frames, handles), the short bar at what is chosen |
| `form.js`, `values.js`, `card.js` | what a card or a dialog asks for, as data, and how the page draws its fields; the values of an adjustment, the effects, a filling, a filter; the card that shows them |
| `options.js` | the bar with the settings of the tool. What is in it is data (`toolOptions`), for this bar and for the one an app draws; how a slider becomes a value is in `core/scale.js` |
| `save.js` | open, save, save as, export, clipboard. Where a picture is kept: `{ kind: 'host' }`, `{ kind: 'web' }` (My pictures), `{ kind: 'handle' }` or nowhere; giving a photo back to the app it came from (`give`); the addresses `/Editor#picture=` and `#edit=` |
| `service.js`, `places.js` | the requests of `docs/HOST.md` to whoever answers them (the app around the editor or the MatPixel server), and the places one can open from and save to: My pictures, MatCloud, MatPhoto, a folder. Without an account and without an app there is none, and everything goes through the dialogs of the system |
| `browse.js`, `share.js` | the dialogs for opening and saving at a place, and the link to view |
| `sync.js` | brushes, colours and the arrangement are the same on every computer: what changed goes away after 2.5 s, what another computer changed arrives with a new stamp. Taking it over is not a change: only what differs from what the server has is sent (`known`) |
| `host.js` | the app around the editor (MatPixel Desktop), `docs/HOST.md`. In a browser `app.host` is null |
| `native.js`, `native-tools.js`, `native-side.js`, `native-forms.js` | the parts of the window the app around the editor draws itself, the header, the tools with their options, colour with layers and history, the values and the dialogs: send what they show, do what somebody chose there |
| `fonts.js` | the fonts of the text tool and those of this computer |
| `commands.js` | every command once: text, icon, keys, when it can run, what it does. The menu, the buttons, the keyboard and the list of shortcuts read it |
| `bars.js` | the header (file, pictures, zoom, export), the tools, the start card |
| `colour.js`, `layers.js` | the panels: wheel, hex, colours of the picture; layers and history |
| `menus.js` | what is in the menus: one list for the menu of the header and for the menus of an app |
| `menu.js`, `dialog.js`, `dialogs.js`, `dom.js`, `theme.js`, `texts.js` | the menu, how a form asks as a dialog (on MatUi, or in the app around the editor) and the dialogs themselves, small helpers, light and dark |
| `pointer.js`, `keys.js` | mouse, pen, fingers; the keyboard |
| `drafts.js` | the open pictures in the browser (IndexedDB `matpixel`): written 0.9 s after a change, back after a reload or a crash. A picture belongs to one window |
| `claims.js` | which window has which picture: Web Locks, and over plain HTTP, where they do not exist, the windows ask each other (`BroadcastChannel`). A window that was asleep and lost its picture goes on with a copy |

**Sessions:** what is not finished yet (a frame that is being turned, the crop, a gradient, writing) is `app.session = { apply(), cancel() }`. Enter applies, Esc cancels, and whatever begins something
else calls `app.settle()` first. The picture on the screen comes from `app.preview(doc)`; the history gets one step at the end.

**Masks:** the lightness of the colour counts: black hides, white shows, the eraser hides.

## Files

- `.matpixel` is an OpenRaster archive with `matpixel.json` beside it (`core/ora.js` describes it). Renamed to `.ora` other programs open it; text, shapes and effects are pixels there.
- A photo another app sent here (`picture.edit`, `docs/EDIT.md`) goes back to it as a JPG or PNG with Ctrl+S, as long as it has no file of its own; *Save as* keeps the layers.
- A picture on the server has a stamp: when somebody else saved it in between, the editor asks before it replaces that version.
- Only a `.matpixel` is saved into again. Every other format would lose something, so saving asks for a new file, and `exported` remembers that a picture left the editor.
- The bytes of a file may be anything: `layers.js`, `zip.js`, `png.js` and `xml.js` check all of it, and a file that is broken leaves nothing half open.

## The window

- **Docked (default)**, like the other Mat apps: header `.mp-head`, options `.mp-bar--options`, tools `.mp-bar--tools`, `.mp-side` with colour and layers. The canvas `.mp-stage` lies between them.
- **Floating** (`.is-floating` on `.mp-ed`, menu "Floating bars", `app.setFloating`, kept in `localStorage` `mp-layout`): the canvas fills the window, the same parts are cards above it and make way
  for the brush (`.is-veiled`).
- **Headless** (`.is-headless`, only inside an app that draws the header, `docs/HOST.md`): no `.mp-head`; undo, redo and the zoom stand at the end of the options (`barEnd`), nothing floats.
- **Toolless** (`.is-toolless`, when the app draws the tools, too): the canvas begins at the left and at the top; no tools, no options, no `barEnd`.
- Below 1100 px colour and layers are drawers with buttons in the header; below 760 px the tools are at the bottom and colour and layers are sheets (a fitted picture moves into the part above them).
- **Tab** hides everything but the picture.
- `app.free()` is the part of the canvas nothing covers: fitting and zooming use it.

## Speed

`node tests/e2e/speed.js <address>` measures whole frames with 24 MP and 4 or 8 full layers. The goal: 95 % below 16.7 ms on the PC of the plan (docs/PLAN.md, section 3). Measure again after a change to
`gpu.js` or `engine.js`.

## Adding things

- **A tool:** an object in `ui/tools/` and its entry in `tools/index.js`, its settings in `SETTINGS` (`app.js`) and its controls in `options.js`, a command and an icon.
- **An adjustment or effect:** its values and its GLSL and JavaScript in `core/adjust.js` or `core/effects.js` + `filters.js`; `tests/e2e/gpu-layers.js` compares the two.
- **A module:** run `node tools/shell.js` afterwards (the service worker keeps every module for offline use; `tests/js/shell.test.js` says when it is due). A library for a worker goes into the list in `sw.js` by hand.
- **A command:** an entry in `commands.js` and its text in `Resources/Texts/JsEditor.json` (English and German; keys only as full literals).
- **An icon:** a name of the sprites `wwwroot/matui/matui-icons.svg` or `wwwroot/img/app-icons.svg` (`tools/app-icons.js`).
