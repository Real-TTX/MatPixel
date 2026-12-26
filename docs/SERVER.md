# The server: My pictures

A MatPixel server keeps the pictures of the people who have an account there. The editor still needs none: without an account, or without saving here, nothing leaves the computer. The server **calculates nothing**: every
picture somebody sees (small, for a link) is made by the editor and sent along.

## The interface `/api/apps/v1`

One interface for two callers: the editor in the browser (the cookie of the page and the header `X-MatPixel: 1`) and programs on other devices (`Authorization: Bearer mdk_…`). Its requests are those of `docs/HOST.md`:
**Places** (here exactly one, `{ "id": "mine", "kind": "server" }`), **files**, **links**, **settings** and **edits**, with the same words, shapes and codes. A program is installed somewhere and does not change with the
server: **here a path, a field or a word is only ever added**, never renamed or removed.

What is different from the program around the editor:

- `id` of a file and `key` in the list are the same: 22 letters nobody can guess, good for ever.
- `stamp` is the version. `PUT files/{id}` with `X-Stamp: ""` makes the picture that `save-as` has announced, with the stamp the page knows it makes a new version, with `*` in every case.
- Only `.matpixel` can be kept here (422 `unreadable` for anything else), at most 1 GB a file.
- `GET capabilities` (both callers): `{ "product": "MatPixel", "version": "…", "can": ["pictures", "links", "settings", "edits"], "account": { "name": "Lena", "email": "lena@example.com" }, "space": { "used": 123, "of": null } }`. A
  program hides what is not in `can`.
- Codes besides those of HOST.md: 401 `{ "error": "signin" }` always means: connect again. 429: ask less often.

### Signing in a program

The device sign-in of MatPlatform (MatDesign `docs/PLATFORM.md`, "Devices"): `POST device/start` `{ "client": "matpixel-desktop", "deviceName": "…" }`, the person allows the code at `verificationUrl` (`/Account/Devices?code=…`) in the
browser, `POST device/poll` answers the key once, `POST device/logout` ends it. The key is good below `/api/apps/v1` and nowhere else, with the rights the person has at that moment.

## What is kept

- **Versions:** every save is one, the newest 30 stay. An older one comes back as a new version (page of the picture, or `Pictures/Edit/{key}`).
- **Trash:** a deleted picture stays there for 30 days.
- **Links:** one per picture, `/v/{token}`: the picture as it was saved last, for whoever has the address; downloading and an end are choices. Without the larger picture of the editor the page shows `mergedimage.png` of the file.
- **Files** lie in the volume, `/data/pictures/<two letters>/<name>`, with the small picture (`.small`) and the larger one (`.view`) beside them; the database knows only names and numbers.
- **Space:** Administration → System sets how much an account may keep (0 = no limit); what does not fit is 507 `full`.

## Pictures of another app

`docs/EDIT.md`: MatPixel provides `image.edit`. A session is a row with what the other app told (its token protected with Data Protection), for seven days. The page asks here, this server asks the other app:

| Request (no account needed, the id is the right; with `X-MatPixel: 1`) | Answer |
| --- | --- |
| `GET edits/{id}` | `{ "file": { "id": "…", "name": "IMG_2041.jpg", "folder": "Sommer 2026", "stamp": "", "size": 0, "edit": { … } } }` |
| `GET edits/{id}/content` | the photo |
| `PUT edits/{id}` | gives the finished copy back (HOST.md) |

## Mail

Links and "Forgot password" go by mail: through MatSMTP when its variables are set (`mail.smtp`), else through the server of Administration → Mail. Without either, nothing offers a mail.
