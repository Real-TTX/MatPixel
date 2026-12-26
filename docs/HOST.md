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
`gone` (404, the file is not there any more), `away` (503, the drive or share cannot be reached), `denied` (403, no right to read or write), `changed` (409, see saving), `unreadable` (422), `failed` (500).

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

## Events of the app

`GET /host/events` is an `EventSource`; every event has a name and JSON as data. The app keeps events until a page listens, so nothing is lost while the editor starts.

| Event | Data | What the page does |
| --- | --- | --- |
| `open` | `{ "files": [ file, … ] }` | opens them; a file that is open already is only shown |
| `new` | `{}` | shows the dialog New picture |
| `paste` | `{}` | opens the picture on the clipboard as a new picture |
| `changed` | `{ "file": file }` | a file that is open was changed by somebody else (another computer on the NAS): offers to load it again |
| `theme` | `{ "theme": "light" }` | `light`, `dark` or `system`; sent every time a page connects. The look belongs to the settings of the app, the editor's own switch is hidden |
| `close` | `{}` | puts the open pictures into the browser's storage and sends `POST /host/closed`; the app waits for that (10 seconds at most) before it ends. Nothing is asked: what is not saved is there again at the next start |
