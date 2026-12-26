# CLAUDE.md

Guidance for working in this repository. Keep it in sync with the code: update it whenever architecture, interfaces or conventions change.

## What MatPixel is

An **image editor with layers in the browser** (as direct as Paint.NET, but modern), self-hosted: open a picture, select, paint, write, adjust, save it as `.matpixel`, export PNG, JPG, WebP, PSD or OpenRaster. The editor (`/Editor`) needs **no
account**, and without one the pictures **never leave the device**. With an account the server keeps them (My pictures: versions, trash, link to view; `docs/SERVER.md`). It never calculates a picture: every preview is made
by the editor and sent along. Developing photos (light, colour, sky, looks) belongs to
**MatPhoto**, cards and flyers to **MatCan**, app screens to **MatFig**.

**`docs/PLAN.md` is the build plan** (German): decisions, measurements, stages. **Stages 1 (core and window), 2 (version 1 without an account: selection, text, shapes, adjustments, effects, `.matpixel`,
PSD, OpenRaster, the desktop app) and 3 (connections: server, MatCloud, MatPhoto) are done**; next are local AI, iPhone and iPad. Do not start a stage without the owner's word. One editor for everything:
**MatPixelDesktop** (repository of its own, this one is its submodule) shows this web editor in a WebView, later the iOS app too. So nothing in `core/` or `ui/` may need the server, and the pages `Editor.cshtml` and
`_LayoutEditor.cshtml` get no new Razor expressions without telling the desktop app (it fills them without Razor). What the two say to each other: `docs/HOST.md`; the MatPixel server speaks the same words below `/api/apps/v1`.

Part of the Mat family on **MatPlatform 2.8** (contract 2, MatDesign `docs/APP-MODEL.md`): it **consumes** `identity.oidc` (MatIdentity) and `mail.smtp` (MatSMTP), both optional, **provides** `image.edit` (another app, first MatPhoto, sends a
photo here and gets a copy back: `docs/EDIT.md`), and **contributes** the launcher MatPixel (New picture, My pictures) and the admin widget Active users.

Stack: ASP.NET Core on **.NET 10**, C#, **Razor Pages**, EF Core + **PostgreSQL**, the **MatUi** toolkit of MatDesign (`wwwroot/matui`, **0.18.1**: never edit by hand), plain JavaScript ES modules
(`wwwroot/js/pixel/`), **WebGL2**, workers. No build step, no CDN, no framework. Docker-first. Web port **7101** (pgAdmin 7102, local Postgres 7103). UI languages: English and German. Accent: coral
`#ff5470` with dark text `#2b0710` on it. The look is `airy` (`data-look` on `<html>`); the editor's layout adds `data-theme-color="own"`.

## Build / run / test

- **Build:** `dotnet build MatPixel.slnx` (SDK 10, `global.json`). Expected: 0 warnings, 0 errors. Stop a running app first (it locks its own exe).
- **Tests (.NET):** `dotnet test`. The tests that need PostgreSQL run when `MATPIXEL_TEST_DB` is set (an administrator connection string); each test creates and drops a database of its own. `TextCatalogTests`
  checks that every text key of the code exists in English and German (write keys as full literals, JS keys start with `Js.`), `IconTests` that every icon name is in a sprite.
- **Tests (JS):** `node --test "tests/js/*.test.js"` (Node 22+, no packages; keep the quotes): blend modes, adjustments, colours, document, masks, matrices, snapshots, strokes, tiles, view, files (ZIP, PNG, OpenRaster,
  `.matpixel`, PSD), the file list of the service worker.
- **In the browser** (`playwright-core` through `NODE_PATH`, **Playwright's headless shell, never the installed Edge or Chrome**; helpers in `tests/e2e/lib.js`; console errors, page errors, CSP violations and
  failed requests count as failures; `--gpu` uses the real graphics card, else the software one):
  - `node tests/e2e/gpu.js <address>`: the graphics card against the JavaScript reference (every blend mode, strokes, merging, packing, undo).
  - `node tests/e2e/gpu-layers.js <address>`: the same for groups, masks, adjustments, effects, filters, warping.
  - `node tests/e2e/flow.js <address> [--gpu] [--out <folder>] [part …]`: the way through the editor in parts (start, paint, layers, selection, move, text, shapes, adjust, masks, sizes, save, stamp, formats, handles, colours, photo,
    files, floating, phone); no account, any database. `handles` needs a browser with a folder of its own (`launchKeeping`): a private context of Chromium crashes when it reads a stored file handle.
    With `http://plain.test:<port>` the page is one without HTTPS (no service worker, no locks, no clipboard).
  - `node tests/e2e/host.js <address>`: the editor inside an app (`docs/HOST.md`), with a small host in Node.
  - `KEY=<MAT_API_KEY of the server> node tests/e2e/server.js <address>`: My pictures, links, the same settings on two computers, a photo of another app and back (that app is a small server in the check).
  - `node tests/e2e/photo.js <address of MatPhoto> <folder of its library>`: the real pair, by hand: a photo of a running MatPhoto and its copy back into the album.
  - `node tests/e2e/speed.js <address> [layers …]`: whole frames with 24 MP; the goal is 95 % below 16.7 ms (docs/PLAN.md, section 3). `speed-page.js` is the function itself, for a WebView2 or WKWebView.
    Eight layers need about 2.5 GB of free memory.
  - `node tests/e2e/screens.js <address>`: the pictures of the README and of the start page (`docs/images`, `wwwroot/img/landing-editor.webp`), `screens-account.js` those with an account, against an empty server of its own.
    Look at every picture before committing it.
  - All of it (without `speed.js` and `screens.js`) runs on GitHub (`.github/workflows/browser.yml`); there Krita and GIMP also open what the editor saved (`tests/e2e/others.sh`).
- **Run:** `./scripts/redeploy.ps1` rebuilds the container (`-Clean` for empty volumes). Without Docker: `dotnet run --project src/MatPixel --no-launch-profile` with `ConnectionStrings__Default`, `DataDirectory`
  and `ASPNETCORE_URLS` (static files come from the source then; Razor, C# and the texts need a restart).
- **Test account (always):** `admin@example.com` / `Start12345`, the first account of a fresh stack.
- **Migrations:** `dotnet ef migrations add <Name> -p src/MatPixel -o Data/Migrations`. Applied at start-up.
- **Icons:** the motif lives in the icon system of the app catalogue; `node tools/icons.js` makes every file from `branding/`. `node tools/app-icons.js <MatDesign iconlib.svg>` builds `img/app-icons.svg`.
- **After adding, renaming or removing a JS module:** `node tools/shell.js` (writes the list into `sw.js`, so the installed app has it offline).

## Map

```
src/MatPixel
  Program.cs                 composition root: services, cookie auth (+ MatIdentity), anonymous pages (Index, Editor, View, Login, Register, Forgot, Reset), rate limit of the sign-in (counts POSTs)
  Infrastructure.cs          HealthCheck, TrustedProxies, Database (migrate, seed the administrator), SecurityHeaders (CSP), MaintenanceService
  Api/                       AppsApi (/api/apps/v1: the editor and programs on other devices), ImageEditApi (/api/provides/image.edit)
  Data/                      Entities.cs, AppDbContext.cs, Migrations/
  Services/                  Accounts/ and Auth/ (accounts, sessions, devices, MatIdentity, GDPR), Pictures/ (rows, versions, files in the volume), Editing/ (photos of other apps), Mail/, InstanceService, Ui, Menus, ListModels
  Platform/, MatPlatform/    MatPixelPlatform (the description) and the copy of the shared package (never edit)
  Pages/                     Index (start page), Editor (_LayoutEditor: the whole window), Pictures/, View (/v/{token}), Account/, Admin/, About
  Resources/Texts/           the text catalog (en + de); Js*.json are the texts of the JS modules
  wwwroot/js/pixel/          the editor: core/, ui/ (ui/tools/), workers/, editor.js – docs/EDITOR.md describes every module
  wwwroot/lib/, fonts/       ag-psd, UTIF, pako and the fonts of the text tool: unchanged, with versions and licences
  wwwroot/css/               app.css (pages), editor.css (the editor: docked, narrow, phone, floating)
  wwwroot/sw.js              service worker: the shell of the editor for offline use
tests/MatPixel.Tests, tests/js, tests/e2e        docs/ PLAN.md, EDITOR.md, HOST.md, SERVER.md, EDIT.md, images/, mockups/, logo/
tools/                       icons.js, app-icons.js, shell.js
```

## Rules of the editor

- **`core/` knows no window**: no DOM besides the canvas, no texts, no `app`. `ui/app.js` is the only place that joins documents, history and engine.
- **Snapshots and documents never change.** A step gives a new document that shares everything it did not touch; undo is going back in the list. Never write into the bytes of a snapshot.
- Pixels are RGBA8 with **colours times alpha**, mixed in sRGB like in Paint.NET.
- **Every frame counts:** nothing in a frame may wait for the graphics card (`readPixels` into memory, `finish`); pixels come back through `Gpu.readLater`. Decoding, encoding and packing belong into a worker.
- The graphics card may lose its memory at any time: `forget()` and the event `card` handle it; new resources are made in `Gpu.start()`.
- A blend mode, an adjustment and an effect exist twice (GLSL and JavaScript); `gpu.js` and `gpu-layers.js` compare them.
- What is not finished yet is a session (`app.session`); whatever begins something else calls `app.settle()` first.
- **What comes from a file may be anything:** it goes through `clean…`/`restore` before it is used.
- **`/api/apps/v1` and `docs/EDIT.md` are contracts** with programs that are installed elsewhere: only ever add to them, and write it down first.
- Every command is one entry in `ui/commands.js`; no key is handled elsewhere (except Space, Alt and Shift of the pointer).

## Conventions

- **The window looks like the other Mat apps** (owner, 26.12.2026): docked header, tools left, colour and layers right. "Floating bars" is an option of the menu, never the default.
- UI: MatDesign rules, short texts (one sentence says what to do), CRUD = list page + edit page, no inline edit, no command palette. Prefix of the app's own classes, ids and tag helpers: `mp-`. Icons only from
  the two sprites.
- **CSP:** no inline script and style; styles from JS through `el.style.setProperty`. Never `innerHTML` with anything a person or a file brought.
- **Code:** Microsoft C# guidelines, file-scoped namespaces, English identifiers, comments and docs (README and PLAN are German); texts only in the catalog. No database queries in pages: the services do them.
- **Compose files:** no variables to set; a stack (`name:`) per file; `docker-compose.yml` (release), `.dev.yml` (nightly + pgAdmin), `.local.yml` (build + pgAdmin, subnet 10.253.101.0/24).
- **Git:** commit under the owner's name only, no co-author trailers and no "generated with" lines. `main` = release, `dev` = development. Versions: release `0.1.<build>-<date>`, development
  `nightly-<build>-<date>`, local `local-<date>` (`Directory.Build.props`; `.github/workflows/build.yml` builds, tests and pushes the image).
