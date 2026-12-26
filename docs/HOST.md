# The editor inside an app (host)

MatPixel Desktop shows the web editor in a WebView (WebView2 on Windows, WKWebView on the Mac). A small service of the app on `http://127.0.0.1:<port>` delivers the same files as the server and answers
the requests below. Everything the editor asks of the app goes through these requests, everything the app tells the editor through one event stream; neither side calls into the other's code.
The page side is `wwwroot/js/pixel/ui/host.js`; `tests/e2e/host.js` is a small host in Node for the checks.

## The page

- `GET /Editor` is the page of `Pages/Editor.cshtml` with `_LayoutEditor` (sprite, texts, `mp-config`, the same scripts and styles), made by the service without Razor. No service worker, no account: `user` is `null`.
- The address has to be **the same at every start** (the port 47101): the browser keeps the open pictures for this origin (IndexedDB), that is how they come back after a crash or a restart.
- The configuration (`#mp-config`) has one more property:

```json
{ "version": "0.2.4", "user": null,
  "host": { "name": "MatPixel", "os": "windows", "reads": ["heic", "heif", "tif", "tiff"], "writes": ["webp"] } }
```

`os` is `windows`, `mac` or `linux`. `reads` are the formats the app can turn into a PNG when the browser cannot read them, `writes` those it can make from a PNG.

## Requests of the page

All of them are under `/host/`, same origin, and carry the header `X-MatPixel: 1` (a foreign page cannot send it; only the event stream goes without, an `EventSource` has no headers: there the key of the window protects it). An answer that is not 2xx is `{ "error": "<code>" }`, with the codes
`gone` (404, the file is not there any more), `away` (503, the drive, the share or the place cannot be reached), `denied` (403, no right to read or write), `changed` (409, see saving), `unreadable` (422), `failed` (500), and those of the places.

A **file** is `{ "id": "k3…", "name": "Sommer.matpixel", "folder": "Bilder", "stamp": "…", "size": 123 }`. `id` is a name the app gives a path and keeps, also over a restart; the page never sees a path.
`folder` is a short text for people. `stamp` changes whenever the content does.

| Request | Answer |
| --- | --- |
| `POST /host/open` `{ "asLayer": false }` | shows the dialog of the system; a list of files, empty when it was cancelled |
| `GET /host/files/{id}` | the bytes, the header `X-Stamp`, the header `X-Name` (URL encoded) |
| `GET /host/files/{id}/picture` | the file as a PNG, for the formats in `reads`; turned the way the camera held it, in sRGB |
| `POST /host/save-as` `{ "name": "Sommer", "type": "matpixel" }` | shows the dialog of the system with that name and type; a file (nothing is written yet, `stamp` is `""` for a new one) or `null`. Types: `matpixel`, `png`, `jpg`, `webp`, `psd`, `ora` |
| `PUT /host/files/{id}` with the bytes and `X-Stamp` | writes the file: into a new one beside it first, then in its place. The file with its new stamp. 409 `{ "error": "changed", "file": {…} }` when the file on the disk has another stamp than the one sent (`""` = there was none); 404 `gone` when it is not there any more; `X-Stamp: *` writes in every case |
| `PUT /host/files/{id}/preview` with a PNG of at most 320 px | the small picture for the app's start page |
| `POST /host/encode?type=webp&quality=90` with a PNG | the picture in that format |
| `GET /host/clipboard` | the picture on the clipboard as a PNG, 204 when there is none |
| `PUT /host/clipboard` with a PNG | puts it on the clipboard |
| `GET /host/fonts` | `["Arial", "Bahnschrift", …]`: the families installed here, sorted |
| `POST /host/state` `{ "name": "Sommer", "pictures": 2, "unsaved": 1, "busy": false, "files": [{ "id": "k3…", "stamp": "…" }] }` | 204. The page sends it whenever something of it changes: for the title of the window; `files` are the files of the open pictures with the stamps the page knows, the app watches exactly these |
| `POST /host/show` `{ "page": "home" }` | 204. The person chose Start page (`home`), Settings (`settings`) or About (`about`) in the menu of the editor |
| `POST /host/closed` | 204. The answer to the event `close` |

## Places

Besides the files of the computer there may be **places**: the pictures on a MatPixel server, the Drive of an account of MatCloud, the photos of MatPhoto. In the program they are its connections; in the browser the server
answers the same requests below `/api/apps/v1/` instead of `/host/` and is itself the only place (`docs/SERVER.md`). The page side is `ui/places.js`. A file of a place is a file like every other: the same `id`, `stamp`, reading and
writing. It carries
`"place": { "id": "p1", "kind": "server", "name": "pixel.example.com", "page": "https://pixel.example.com/Pictures/Edit/…" }`; `page` (or `null`) is an address for a browser: the picture with its versions and its link.

| Request | Answer |
| --- | --- |
| `GET places` | `{ "places": [{ "id": "p1", "kind": "server", "name": "pixel.example.com", "state": "ok", "saves": true, "folders": false, "search": true, "links": true }] }`. `kind`: `server`, `cloud` (MatCloud) or `photo` (MatPhoto). `state`: `ok`, `away` or `signin` (connect again). `saves`: a `.matpixel` can be put there. `links`: a picture there can get a link. Answered at once from what is known |
| `GET places/{place}/items?folder=&q=&offset=&limit=` | `{ "way": [{ "key": "…", "name": "Urlaub" }], "items": [{ "kind": "folder", "key": "…", "name": "…", "count": 12 }, { "kind": "file", "key": "…", "name": "Sommer.matpixel", "changed": "2026-12-26T10:00:00Z", "size": 123, "picture": "a1b2" }], "total": 40 }`: folders first, the newest files first; without `folder` the top; with `q` everything of the place. `limit` at most 200. `picture` changes with the picture and is `null` when there is none |
| `GET places/{place}/pictures/{key}?v=a1b2` | a small picture, at most 320 px or what the place has. **Goes without the header** `X-MatPixel` (an `<img>` has none) |
| `POST places/{place}/open` `{ "keys": ["…"] }` | `{ "files": […] }`, each as `open` answers it (the list alone is understood too) |
| `POST places/{place}/save-as` `{ "name": "Sommer", "folder": null }` | a file with the `stamp` `""`: nothing is written yet. A name that is taken gets a number when it is written; nothing is ever written over this way |
| `PUT files/{id}/view` with a JPEG or PNG of at most 2048 px | the picture somebody sees who has a link; sent after saving, only to places with `links` |
| `GET files/{id}/link` | `null` or `{ "url": "https://pixel.example.com/v/…", "download": true, "until": null, "mail": true }`; `mail`: the server can send it |
| `PUT files/{id}/link` `{ "download": true, "days": 30 }` | the link, made or changed; `days` is `null` for one without an end |
| `DELETE files/{id}/link` | 204: whoever had it sees nothing any more |
| `POST files/{id}/link/mail` `{ "to": "lena@example.com", "text": "…" }` | 204; 422 `{ "error": "address" }`, 502 `{ "error": "mail" }` |
| `POST visit` `{ "url": "…" }` | 204. Only in the program: opens this address in the browser of the system, when it belongs to one of its connections |

Two more codes: `signin` (401, the connection has to be made again) and `full` (507, no space left there).

## Pictures of another app

A file may be the photo of another app that wants a finished copy back (`docs/EDIT.md`). Then it carries
`"edit": { "id": "…", "app": "MatPhoto", "title": "IMG_2041 (bearbeitet)", "place": "Sommer 2026", "saves": ["jpg", "png"], "url": null }` and the page shows "Save in MatPhoto". `url` leads back to the photo, when there is
an address for a browser.

| Request | Answer |
| --- | --- |
| `PUT edits/{id}` with the finished picture, `Content-Type: image/jpeg` or `image/png` | `{ "name": "IMG_2041 (bearbeitet).jpg", "place": "Sommer 2026", "url": null }`; saving once more replaces that copy. Codes as for a file |

In the program these are photos opened from the place `photo` and orders of MatPhoto Desktop (`order.mpedit`, opened like a file). An `id` stays good after a restart.

## The settings of the editor

| Request | Answer |
| --- | --- |
| `GET settings` | `{ "value": { … }, "stamp": "…" }`: the tools with their settings, the two colours, the arrangement, the last export. `value` is `null` when there is nothing yet. The page checks every value |
| `PUT settings` `{ "value": { … } }` | `{ "stamp": "…" }`; at most 64 KB. The last one wins. With a connection to MatCloud the program keeps them the same on every computer |

## Parts the app draws

The app may draw parts of the window itself. It names them in the configuration, `"host": { …, "native": ["head"] }`; the page leaves out exactly these and sends what they show. Without the list, or with a name the page does not
know, the editor looks as it always does. There are five parts:

- `head`: the menus, the open pictures, saving and export. The bar with the settings of the tool then also has undo, redo and the zoom, and the bars never float.
- `tools`, only together with `head`: the tools with the two colours, the settings of the tool, undo, redo and the zoom. The page then begins with the canvas; only colour and layers stand at its right edge.
- `side`, only together with `tools`: the colour, the layers and the history. The canvas is then all there is, and above it the card with the values of an adjustment, of effects, of a filling or of a filter.
- `values`, only together with `side`: these values. No card of the page is left.
- `dialogs`, only together with `tools`: everything the page asks for, and the dialogs with the places and the link of a picture. Short messages (saved, could not be read) stay with the page.

The words come in the language of the page, the icons are names of its two sprites. The page sends one request after the other and only what is new, the last one counts; after a crash or a reload it sends everything again.

| Request | Data |
| --- | --- |
| `POST /host/native/menus` | `{ "menus": [{ "id": "edit", "text": "Bearbeiten", "items": [ item, … ] }], "keys": { "ctrl+z": "undo", "b": "brush" } }`. An item is `{ "id": "undo", "text": "Rückgängig", "icon": "undo", "key": "ctrl+z", "keys": "Strg+Z" }` or `{ "line": true }` between two groups; `key` and `keys` (as they are written on this keyboard) are `null` for an item without one. `keys` beside the menus are all keys of the editor, for a key that does not reach the page: `ctrl` is ⌘ on a Mac, the names are those of `KeyboardEvent.key` in small letters |
| `POST /host/native/head` | `{ "off": ["cut"], "on": ["lockLayer"], "marks": ["lockLayer", "switchMask"], "pictures": [{ "id": "4f…", "name": "Sommer", "unsaved": true }], "active": "4f…", "main": { "id": "export", "text": "Exportieren", "hint": "Exportieren … (Strg+E)" }, "saving": "saved", "text": "Auf diesem Computer gesichert", "typing": null }`. `off`: items that cannot be chosen now; `marks`: items that can have a tick, `on`: those that have it. `main`: the button on the right, `export` or for the photo of another app `give`. `saving`: `none`, `busy`, `saving`, `saved`, `failed` or `off`, `text` says it. `typing`: `dialog` while a question of the page waits for an answer (then it does nothing else), `field` while somebody writes, else `null` |
| `PUT /host/native/pictures/{id}` | a small picture of an open one as a PNG, at most 144 px; sent again a moment after the picture changed |

| `POST /host/native/tools` | part `tools`: `{ "tools": [{ "id": "brush", "text": "Pinsel", "icon": "brush", "hint": "Pinsel (B)", "options": [ option, … ] }] }`, in the order of the bar. Comes once, and again when something of it changes (the fonts of this computer arrive a moment later) |
| `POST /host/native/tool` | part `tools`: `{ "n": 17, "id": "brush", "values": { "size": 24, "opacity": 0.8 }, "hidden": [], "on": [], "zoom": "100 %", "colours": [{ "id": "fore", "text": "Vordergrundfarbe", "colour": "#141416", "on": true }, …], "panels": [{ "id": "layers", "text": "Ebenen", "icon": "layers", "on": false }], "bare": false }`. `n`: the last order the page has carried out, 0 at first. `values`: one for every key of the options, `hidden`: the keys of the options that have no use now, `on`: the buttons that are pressed. `colours`: `on` is the one the panel changes. `panels`: only while the page is too narrow for them; a button opens and closes each. `bare`: somebody has hidden all bars, the page has the button that brings them back |

| `POST /host/native/side` | part `side`: what stays the same, once. `{ "text": { "colour": "Farbe", … }, "blends": [{ "value": "normal", "text": "Normal", "group": "Einfach" }, …], "through": { "value": "through", "text": "Durchgehend" }, "swap": item, "layers": [ item, … ], "history": [ item, … ] }`. `text`: the words of the panels (below). `blends`: how a layer is mixed, as the options of a `list`; `through` comes before them for a group. `layers` and `history`: the buttons below the two lists. An item with `items` opens a menu, the one with the id `more` the `menu` of the layers |
| `POST /host/native/layers` | part `side`: `{ "active": "l1", "onMask": false, "blend": "normal", "opacity": 1, "group": false, "rows": [ row, … ], "menu": [ item, … ] }`, or `null` without a picture. `blend`, `opacity`, `group` and `menu` are those of the active layer. The rows are the ones that are to be seen, the topmost first; what lies in a group that is folded is not among them |
| `POST /host/native/history` | part `side`: `{ "index": 2, "steps": [{ "text": "Pinsel", "icon": "brush" }, …] }`, the oldest first. What comes after `index` has been undone |
| `POST /host/native/palette` | part `side`: `{ "colours": ["#e4572e", …] }`: up to eight colours of the picture, none without one. A moment after the picture changed |
| `POST /host/native/card` | part `values`: the form that is open beside the picture (below), or `null`. Sent once per form; what stands in it comes with `values` |
| `POST /host/native/values` | part `values`: `{ "id": "f3", "values": { "brightness": 12 }, "hidden": [], "problem": "", "busy": false }`, or `null` |
| `POST /host/native/counts` | part `values`: `{ "id": "f3", "heights": { "all": [0, 12, …], "red": […], "green": […], "blue": […] } }`: how often every value of 0 to 255 is there in the picture below, as heights of 0 to 100. Only for levels and curves, a moment after the form; else `null` |
| `POST /host/native/dialogs` | part `dialogs`: `{ "dialogs": [ form, … ] }`: what the page asks now. Mostly none or one; a question may bring up another one, the last lies on top and only that one listens |
| `POST /host/native/answers` | part `dialogs`: `{ "answers": [{ "id": "f4", "values": { … }, "hidden": [], "problem": "Zu groß", "busy": false }] }`, one for every dialog. `problem`: why it could not be done, the dialog stays; `busy`: it is being done |
| `PUT /host/native/small/{name}` | part `side`: a small picture of a layer (at most 96 px) or a mask (at most 72 px) as a PNG, after `small` has asked for it |

All of them are answered with 204. What somebody chooses goes back as an event: `run` `{ "id": "undo" }` for an item, `picture` `{ "id": "4f…", "close": false }` for an open picture. They count at once or not at all: the app
does not keep them for a page that is not there yet. The menu bar of a Mac leaves a field its keys: while `typing` is not `null`, undo, redo, cut, copy, paste and select all mean the text there, and the app sends them to it the way the system does. Everything else is a `run`.
After a click on its own part the app gives the keyboard back to the page, except while somebody writes in a field of the app.

**An option of a tool** has a `kind`, a `key` and a `label`:

| Kind | More | What it is |
| --- | --- | --- |
| `slider` | `min`, `max`, `step`, `unit`, `times` (1), `power` (1) | the value at the place `p` (0 to 1) is `min + (max − min) · p^power`, rounded to `step`: a size grows faster than its slider. Written it is `round(value · times)` and the unit |
| `number` | `min`, `max`, `step`, `unit` | a field, at most two decimals |
| `choice` | `options`: `[{ "value": "rect", "text": "Rechteck", "icon": "square-dashed" }]` | a few icons, one of them chosen |
| `list` | `options` as above, without an icon | a list that opens |
| `font` | `options`, each with its `group` | the same with headings; the font of a text may be missing here and is in none |
| `toggle` | `icon` or `null` | `true` or `false`: a button with the icon, or a box with the label |
| `button` | `icon` | does something; in `on` while it waits |
| `hint` | | only words, without a key |

The app sends orders, each with the next number `n`: `tool` chooses a tool, `set` changes an option of the tool that is shown (`live`: the slider is still moving; without `value` it presses a button), `colour` chooses which of the two colours
the panel changes, `panel` opens or closes one. The page answers every order with a `tool` that has its number, also when it could not follow. So

- **a state with a smaller number than the last order is old:** the app does not move a control back under the hand for it;
- **while a slider moves only one value is on its way:** the next one goes out when the page has drawn the last, what came between is dropped. The end always goes out, with `live: false`, and is one step of the history;
- an order the page never answers (it has just crashed) counts for a second at most. A page that comes begins at 0 again, and so does the app.

**A row of the layers** is `{ "id": "l1", "name": "Himmel", "depth": 0, "icon": null, "info": "Multiplizieren · 80 %", "visible": true, "shown": true, "locked": false, "effects": false, "folded": null, "picture": "p7", "mask": { "on": true, "picture": "p8" } }`.
`icon`: the sign of a layer that has no picture of its own (an adjustment, a group). `shown`: `false` also when the group around it is hidden. `folded`: `null` for a layer that is no group. `mask` is `null` without one.

`picture` is the **name of a small picture**. What a layer shows never changes under a name: after a stroke the layer has another one. So the app keeps the pictures by their names, asks with `small` for those it is about to show and
does not have, and shows the last one of the layer until the new one is there. The names count for this page only.

**The orders of the part `side`** have numbers like the others, and `tool` answers them. The page sends what belongs together before the `tool` that closes it: the app puts `layers` and `history` on its surface when no order is open,
so a row never jumps back either.

| Order | Data | What the page does |
| --- | --- | --- |
| `paint` | `{ "id": "fore", "colour": "#e4572e" }` | gives one of the two colours a new value |
| `layer` | `{ "id": "l1", "act": "activate" }` | `activate` makes it the active one (an adjustment also shows its values), `mask` the same with its mask, `open` is a double click on its picture, `name` one on its name, `eye` hides and shows it, `unlock`, `effects` shows them, `fold` folds a group |
| `move` | `{ "id": "l1", "to": "l5", "where": "above" }` | puts it `above` or `below` another one, or `into` a group |
| `mix` | `{ "id": "l1", "key": "opacity", "value": 0.8, "live": true }` | `opacity` (0 to 1) or `blend` of a layer |
| `step` | `{ "index": 2 }` | goes to a step of the history |

`small` `{ "names": ["p7", "p8"] }` is no order: it has no number and nothing answers it but the pictures. Every one replaces the last, so the page never draws what nobody sees any more.

The words in `text`: `colour`, `layers`, `history` (the panels), `wheel`, `light`, `hex`, `found` (the colours of the picture), `blend`, `opacity`, `show`, `hide`, `mask` (edit it), `effects`, `unlock`, `fold`, `unfold`.

**A form** is what a card or a dialog asks for: `{ "id": "f3", "kind": "adjust", "title": "Tonwerte", "icon": "levels", "wide": false, "fields": [ field, … ], "buttons": [{ "id": "reset", "text": "Zurücksetzen", "look": null }] }`.
`kind`: `adjust`, `effects`, `fill`, `filter` or `dialog`. `look`: `main`, `danger` or `null`. The `id` never comes back for another form. A field has a `kind`, a `label` and, when it has a value, a `key`:

| Kind | More | Its value |
| --- | --- | --- |
| `slider` | as an option of a tool, and `digits` (0): decimals, `signed` (`false`): a plus is written too | a number. A minus is written as `−`, and `°` stands close to its number |
| `number` | `min`, `max`, `step`, `unit`, `pair`: beside the next one that has it | a number |
| `text` | `placeholder`, `most` (120) characters | a text |
| `choice` | `options` `[{ "value", "text", "swatch": "white" }]`; `swatch` (`white`, `back`: the background colour, `none`) may be missing | one of them |
| `toggle`, `switch` | a `switch` begins a part: the fields up to the next one belong to it, a `colour` directly behind it stands beside it | `true` or `false` |
| `colour` | | `#e4572e` |
| `steps` | `options` `[{ "value": "50", "text": "50 %" }]`: buttons that set other fields | none |
| `sizes` | `options` `[{ "value": "1920x1080", "text": "Bildschirm", "detail": "1920 × 1080", "shape": "wide" }]`; `shape`: `wide`, `square`, `tall` | the one that fits, or another text when none does |
| `anchor` | nine `options`, row by row | one of them |
| `note` | | a text to read: it changes |
| `hint` | no key | the `label` is a text to read |
| `keys` | no key; `groups` `[{ "text": "Werkzeuge", "rows": [{ "text": "Pinsel", "keys": "B" }] }]` | |
| `histogram` | no key: the counts with three marks: `black`, `white` and between them `black + (white − black) · 0.5^gamma`, all three are values of this form | |
| `curve` | `options`: its colours (`all`, `red`, `green`, `blue`), `title`: their name | `{ "all": [[0, 0], [255, 255]], … }`: 2 to 16 points per colour. The order carries one colour: `{ "channel": "red", "points": [[0, 0], [100, 180], [255, 255]] }` |

A field whose key is in `hidden` has no use now. One value may change others; the page says so in `values`.

| Order | Data | What the page does |
| --- | --- | --- |
| `value` | `{ "form": "f3", "key": "brightness", "value": 12, "live": true, "n": 30 }` | sets a value; `live` as for a tool. A value that makes no sense, a hidden one and one of a form that is gone change nothing |
| `press` | `{ "form": "f3", "button": "reset", "n": 31 }` | presses a button of the form. A card also knows `close` (its cross; for a filter that is `cancel`) and `drop`: the hand let go without a value. A dialog closes with `cancel` |

They have numbers like the other orders. While a dialog is open only orders for the last one count, and `typing` of the head is `dialog`. After `ok` the dialog is gone from the list, or it says a `problem`.

**The dialogs of the app** in the part `dialogs`: the page asks for them and waits, however long it takes.

| Request | Answer |
| --- | --- |
| `POST /host/dialogs/open` `{ "asLayer": false, "place": null }` | the dialog Open with all places and this computer, at `place` when it is one. A list of files as from `open`, empty when it was cancelled |
| `POST /host/dialogs/save-as` `{ "name": "Sommer", "links": false, "computer": true }` | where a `.matpixel` goes, and its name: a file as from `save-as`, or `null`. `links`: only places where a picture can get a link; `computer`: `false` leaves this computer out |
| `POST /host/dialogs/link` `{ "id": "k3…" }` | 204 when it was closed: the link of this file of a place, everything about it is done by the app |

## A pen on a Mac

WebKit takes a pen for a mouse and says nothing of its pressure. The app gets it from the system and calls `matpixel.takePen(pressure, wipes)` in the page before the browser hears of the same movement: `pressure` is 0 to 1, `wipes` the
other end of the pen. While a pen is near, 0 is right for a movement without a touch; `matpixel.takePen(null)` when it is gone: then it is a mouse again. On Windows the browser does all of this itself.

## Events of the app

`GET /host/events` is an `EventSource`; every event has a name and JSON as data. The app keeps events until a page listens, so nothing is lost while the editor starts.

| Event | Data | What the page does |
| --- | --- | --- |
| `open` | `{ "files": [ file, … ] }` | opens them; a file that is open already is only shown |
| `new` | `{}` | shows the dialog New picture |
| `paste` | `{}` | opens the picture on the clipboard as a new picture |
| `changed` | `{ "file": file }` | a file that is open was changed by somebody else (another computer on the NAS): offers to load it again |
| `theme` | `{ "theme": "light" }` | `light`, `dark` or `system`; sent every time a page connects. The look belongs to the settings of the app, the editor's own switch is hidden |
| `places` | `{}` | asks for the places again: a connection came or went, or one can be reached again |
| `browse` | `{ "place": "p1" }` | shows the dialog Open at this place |
| `settings` | `{ "value": { … }, "stamp": "…" }` | somebody changed the settings of the editor on another computer: takes them over |
| `run`, `picture` | `{ "id": "undo" }`, `{ "id": "4f…", "close": false }` | what somebody chose in a part the app draws, see above |
| `tool`, `set`, `colour`, `panel` | `{ "id": "brush", "n": 17 }`, `{ "tool": "brush", "key": "size", "value": 30, "live": true, "n": 18 }`, `{ "id": "fore", "n": 19 }`, `{ "id": "layers", "n": 20 }` | an order of the part `tools`, see above |
| `paint`, `layer`, `move`, `mix`, `step` | `{ "id": "l1", "act": "eye", "n": 21 }` … | an order of the part `side`, see above |
| `value`, `press` | `{ "form": "f3", "key": "gamma", "value": 1.2, "live": false, "n": 22 }`, `{ "form": "f3", "button": "ok", "n": 23 }` | an order for a form, see above |
| `small` | `{ "names": ["p7"] }` | sends these small pictures of layers and masks, see above |
| `close` | `{}` | puts the open pictures into the browser's storage and sends `POST /host/closed`; the app waits for that (10 seconds at most) before it ends. Nothing is asked: what is not saved is there again at the next start |
