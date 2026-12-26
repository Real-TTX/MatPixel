# Editing the picture of another app (`image.edit`)

MatPhoto keeps photos, MatPixel changes pixels. "Open in MatPixel" in MatPhoto opens a photo here as MatPhoto shows it (developed, full size, upright); "Save in MatPhoto" gives a finished copy back. The original
never changes, and the file with the layers stays with MatPixel. There are two ways for the same thing: between two servers in the browser, and between two programs on one computer.

## In the browser: the capability `image.edit`, version 1

A key capability of the platform contract (MatDesign `docs/PLATFORM.md`): MatPixel provides it, MatPhoto consumes it. The consumer gets `MAT_IMAGE_EDIT_URL` (for browsers), `MAT_IMAGE_EDIT_INTERNAL_URL` (for its server)
and `MAT_IMAGE_EDIT_KEY`, by a broker or by hand in the Connections area of both apps.

Requests of the consumer, with the key as a bearer token:

| Request | Answer |
| --- | --- |
| `GET /api/provides/image.edit/formats` | `{ "app": "matpixel", "version": "0.1.31-20261226", "opens": ["jpg", "png", "webp"], "writes": ["jpg", "png"] }`: also the check of address and key; 401 when the key is wrong |
| `POST /api/provides/image.edit/sessions` | `{ "path": "/Editor#edit=…", "url": "https://pixel.example.com/Editor#edit=…", "expires": "2027-01-02T10:00:00Z" }`; 400 `{ "error": "…" }` |

```json
{ "app": "MatPhoto",
  "fileName": "IMG_2041.jpg", "title": "IMG_2041 (bearbeitet)", "place": "Sommer 2026",
  "contentUrl": "http://matphoto:14830/api/v1/edit/content", "saveUrl": "http://matphoto:14830/api/v1/edit/copy", "accessToken": "…",
  "saves": ["jpg", "png"],
  "user": { "id": "7", "name": "Lena", "email": "lena@example.com" },
  "returnUrl": "https://photo.example.com/…", "language": "de" }
```

- `title` is the name the copy will have (without an ending), `place` the album it goes into: both are only shown. `user` is optional and only shown.
- The browser of the person goes to `url`. What follows `#` never reaches a log of a server. A session lives seven days; whoever has the address may use it, like a link.
- The page asks **its own server** for the picture, MatPixel's server asks the consumer. The browser never talks to the consumer.

Requests of MatPixel's server to the consumer, with `Authorization: Bearer <accessToken>`:

| Request | Answer |
| --- | --- |
| `GET contentUrl` | the picture: `image/jpeg`, `image/png` or `image/webp`, developed, full size, upright (or with an orientation in its EXIF), sRGB. 401/403 the right is gone, 404 the photo is gone |
| `PUT saveUrl`, body = the picture, `Content-Type: image/jpeg` or `image/png` | the copy is made, or, when this session has made it before, replaced: `{ "name": "IMG_2041 (bearbeitet).jpg", "place": "Sommer 2026", "url": "https://photo.example.com/…" }`. 401/403, 404 the photo or the album is gone, 413, 507. Every other answer may bring `{ "error": "a sentence" }` |

The token names the photo, the person and the right, lives as long as the session (seven days), and the right of the person is checked again at every request. The copy takes over what the original knows (time, place, camera),
so it lies beside it in the album. It never replaces a file that somebody else made: a name that is taken gets a number.

## On one computer: an order file

MatPhoto Desktop starts MatPixel Desktop with one file, as if somebody had opened it: an **order**, a folder of its own with

```
<folder>/order.mpedit      JSON, what is to be done (below)
<folder>/photo.png         the photo: PNG or JPEG, developed, full size, upright, sRGB
<folder>/result.jpg        written by MatPixel: the finished copy (or result.png)
<folder>/result.json       written by MatPixel after it: { "file": "result.jpg", "at": "2026-12-26T10:00:00Z" }
```

```json
{ "version": 1, "app": "MatPhoto", "photo": "photo.png",
  "fileName": "IMG_2041.CR3", "title": "IMG_2041 (bearbeitet)", "place": "Sommer 2026", "saves": ["jpg", "png"] }
```

- Every name of a file is a name inside the folder, never a path.
- `fileName` is the name the photo has in MatPhoto. It also decides about the copy: a JPEG, but a PNG when `fileName` ends in `.png` or something in the picture is transparent (and `saves` has "png").
  The file in the folder may be a PNG all the same: a raw photo comes as `photo.png` and goes back as a JPEG.
- **How MatPhoto finds MatPixel:** Windows: `InstallLocation` in `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MatPixel`, there `MatPixel.exe`, started with the path of `order.mpedit` as its only argument.
  macOS: the app with the id `info.schmoldt.matpixel.desktop` (`/usr/bin/open -b info.schmoldt.matpixel.desktop <order.mpedit>`). A MatPixel that runs already takes the order over. Versions before **0.2.0** do not know orders.
- MatPixel writes the result into a new file beside it and puts that in its place at the end, then `result.json` in the same way. Saving once more writes both again.
- MatPhoto watches the folder (also after its own restart) and puts the result into the album: the first time as a new photo, later in the place of the copy it made. It removes orders older than thirty days.
