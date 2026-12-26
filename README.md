<div align="center">

<img src="docs/logo/matpixel-mark.svg" width="96" alt="MatPixel" />

# MatPixel

**Ein Bildeditor mit Ebenen im Browser, selbst gehostet: Bilder öffnen, auswählen, malen, beschriften, anpassen und exportieren. Ohne Konto bleiben die Bilder auf dem Gerät, mit Konto liegen sie auf deinem Server.**

Ein App-Container und PostgreSQL. Port **7101**.

</div>

![Der Editor: ein Foto mit gemalten Ebenen und einem Schild mit Text, links die Werkzeuge, rechts Farbe und Ebenen](docs/images/editor.webp)

> **Stand:** Editor (Etappe 2) und Verbindungen (Etappe 3) sind fertig, dazu gibt es [MatPixel Desktop](https://github.com/Real-TTX/MatPixelDesktop) für Windows und macOS. Freistellen mit KI und Apps für iPhone und iPad folgen, siehe [Bauplan](docs/PLAN.md).

---

## Auf einen Blick

**Auswählen und verformen**
- Rechteck, Ellipse, **Lasso** und **Zauberstab**; hinzufügen, abziehen, Schnittmenge, umkehren, weiche Kante
- Verschieben, skalieren, drehen und an den Ecken verziehen; zuschneiden, drehen, spiegeln, Bild- und Leinwandgröße
- Am Motiv steht eine kurze Leiste mit dem, was zur Auswahl passt

**Malen**
- **Pinsel** und **Radierer** mit Größe, Härte und Deckkraft, bei Stiften mit Druck; Umschalt zieht eine gerade Linie, die rechte Maustaste malt mit der Hintergrundfarbe
- **Füllen**, **Verlauf** (gerade und rund) und **Klonstempel**
- **Pipette**, Farbrad, Hex-Wert, Vorder- und Hintergrundfarbe und die **Farben aus dem Bild**
- Rechnet auf der Grafikkarte (WebGL2): Fotos mit **24 Megapixeln** und acht vollen Ebenen malen sich auch auf einer schwachen Grafik flüssig ([Messung](docs/PLAN.md#messung))

**Ebenen**
- **Gruppen**, **Masken**, Sperren, Deckkraft und **17 Mischmodi**; umbenennen, ziehen, duplizieren, vereinen
- **Text** mit 16 mitgelieferten Schriften und denen des Computers, **Formen** und Füllungen: Sie bleiben änderbar
- **Anpassungen** als eigene Ebene, später änderbar: Helligkeit und Kontrast, Tonwerte, Kurven, Farbton und Sättigung, Schwarzweiß
- **Effekte**: Schatten, Leuchten und Kontur bleiben an der Ebene; Weichzeichnen, Schärfen, Verpixeln und Rauschen ändern ihre Pixel
- Ein Bild als Ebene: hineinziehen oder mit Strg+V einfügen
- **Verlauf** mit allen Schritten, ein Klick springt zurück

**Dateien**
- Speichern als **`.matpixel`**: ein offenes ZIP im Aufbau von OpenRaster. Umbenannt in `.ora` öffnen es auch andere Programme
- Öffnen: `.matpixel`, **PSD**, **OpenRaster**, TIFF und alles, was der Browser lesen kann (PNG, JPG, WebP, GIF, BMP, AVIF, in Safari auch HEIC), bis 120 Megapixel; mehrere Bilder nebeneinander
- Exportieren: **PNG**, **JPG** und **WebP** mit einstellbarer Qualität, **PSD** und **OpenRaster** mit Ebenen
- Offene Bilder sichert der Browser von selbst: Nach Neuladen, Absturz oder Neustart sind sie wieder da

**Meine Bilder** (mit Konto)
- Speichern und öffnen auf dem Server, von jedem Gerät und aus MatPixel Desktop; Suche, **Versionen** (die letzten 30) und Papierkorb
- **Link zum Ansehen**: mit oder ohne Herunterladen, auf Wunsch mit Ablauf, auch per Mail
- Pinsel, Farben und Anordnung sind auf jedem Gerät gleich

**Oberfläche**
- Aufbau und Aussehen wie die anderen Mat-Apps; wer das ganze Fenster fürs Bild will, schaltet im Menü **schwebende Leisten** ein
- Tastenkürzel wie in Paint.NET, wo es passt (F1 zeigt alle), **hell und dunkel**, **Deutsch und Englisch**
- Am **Smartphone** liegen die Werkzeuge unten, Farbe und Ebenen kommen als Blatt; ein Finger malt, zwei zoomen
- **PWA**: installierbar und **offline** benutzbar

**Mattiverse** (alles optional)
- **MatIdentity**: ein Konto für alle Mat-Apps
- **MatPhoto**: *In MatPixel öffnen* bringt ein Foto hierher, *In MatPhoto speichern* legt eine Kopie ins selbe Album; das Original bleibt, wie es ist
- **MatSMTP** oder ein eigener Mailserver: Links und vergessene Passwörter per Mail
- Plattform-API und Beiträge zum Home-Screen, siehe [Plattform](#plattform-mattiverse-matidentity)

## Screenshots

| Dunkel, mit Verlauf | Schwebende Leisten |
|---|---|
| ![Der Editor im dunklen Design, rechts der Verlauf](docs/images/editor-dark.webp) | ![Das Bild füllt das Fenster, die Leisten schweben darüber](docs/images/floating.webp) |

| Auswählen | Anpassen |
|---|---|
| ![Eine Auswahl mit dem Lasso und die kurze Leiste daneben](docs/images/select.webp) | ![Die Karte mit den Kurven einer Anpassungsebene](docs/images/adjust.webp) |

| Start | Exportieren |
|---|---|
| ![Der leere Editor: Bild öffnen oder neues Bild](docs/images/start.webp) | ![Der Dialog zum Exportieren als PNG oder JPG](docs/images/export.webp) |

| Meine Bilder | Öffnen, was auf dem Server liegt |
|---|---|
| ![Die Bilder eines Kontos mit Vorschau, Suche und Speicherplatz](docs/images/pictures.webp) | ![Der Dialog zum Öffnen mit Meine Bilder und Dieses Gerät](docs/images/open.webp) |

| Link zum Ansehen | |
|---|---|
| ![Die Seite, die sieht, wer den Link hat](docs/images/link.webp) | |

| Smartphone | Ebenen am Smartphone |
|---|---|
| <img src="docs/images/phone.webp" width="240" alt="Der Editor auf dem Smartphone"> | <img src="docs/images/phone-layers.webp" width="240" alt="Die Ebenen als Blatt von unten"> |

Die Bilder machen `tests/e2e/screens.js` und `screens-account.js` mit dem echten Editor. Die Fotos darin stammen von Unsplash ([Herkunft](tests/e2e/fixtures/README.md)).

## Installation

```bash
docker compose up -d                                       # Release (Branch main, Image :latest)
docker compose -f docker-compose.dev.yml up -d             # Development (Branch dev, Image :nightly) mit pgAdmin auf 7102
docker compose -f docker-compose.local.yml up -d --build   # lokal aus dem Quellcode, mit pgAdmin (7102) und Postgres auf 7103
```

Dann **http://localhost:7101** öffnen. Der Editor (`/Editor`) braucht **kein Konto**; mit einem lassen sich Bilder auf dem Server speichern. Das erste, das sich registriert, ist Administrator, danach ist die Registrierung **geschlossen** (*Administration → System* öffnet sie wieder und begrenzt den Speicherplatz je Konto). Die Bilder liegen im Volume `web-data`: Es gehört mit der Datenbank in die Sicherung.

| Datei | Branch | Image | Dienste |
|---|---|---|---|
| `docker-compose.yml` | main | `ghcr.io/real-ttx/matpixel:latest` | web, db |
| `docker-compose.dev.yml` | dev | `ghcr.io/real-ttx/matpixel:nightly` | web, db, pgadmin |
| `docker-compose.local.yml` | – | lokal gebaut (`matpixel:local`) | web, db, pgadmin |

Die Compose-Dateien brauchen **keine** Variablen. Für den Betrieb im Internet das Datenbank-Passwort ändern und einen TLS-Proxy (Caddy, Traefik) davorsetzen. HTTPS ist auch für die Installation als App und für die Arbeit ohne Netz nötig (nur `localhost` geht ohne).

### Einstellungen (Umgebung)

Keine davon ist nötig. Mattiverse setzt sie, wenn es MatPixel installiert.

| Variable | Bedeutung |
|---|---|
| `ConnectionStrings__Default` | Verbindung zu PostgreSQL (Standard im Image: `Host=db;Database=matpixel;Username=matpixel;Password=matpixel`) |
| `MATPIXEL_ADMIN_PASSWORD` | Installation ohne Einrichten: Solange es keinen Benutzer gibt, wird beim Start der Administrator `admin@matpixel.local` mit diesem Passwort angelegt |
| `MAT_API_KEY` | Schlüssel für die Plattform-API `/api/*` (Header `X-Api-Key`) |
| `MAT_PUBLIC_URL` | öffentliche Adresse; damit beginnen Links und Mails (sonst *Administration → E-Mail*) |
| `MAT_FRAME_ANCESTORS` | Adressen, die MatPixel in einem Frame zeigen dürfen (Mattiverse), durch Leerzeichen getrennt |
| `MATPIXEL_TRUSTED_PROXIES` | Adressen oder Netze des Reverse-Proxys, dessen `X-Forwarded-*` gelten. Ohne: nur dieser Rechner und die privaten Netze |
| `MATIDENTITY_AUTHORITY`, `MATIDENTITY_CLIENT_ID`, `MATIDENTITY_CLIENT_SECRET`, `MATIDENTITY_INTERNAL_URL` | Anmeldung über MatIdentity |
| `MATSMTP_HOST`, `MATSMTP_PORT`, `MATSMTP_USERNAME`, `MATSMTP_PASSWORD`, `MATSMTP_FROM` | Mails über MatSMTP (sonst *Administration → E-Mail*) |

## Datenschutz

Bilder werden im Browser geöffnet, bearbeitet und gesichert. Zum Server kommt ein Bild nur, wenn jemand mit Konto es unter *Meine Bilder* speichert; ein Foto aus MatPhoto läuft auf dem Weg hin und zurück durch den Server und wird dort nicht aufbewahrt. Sehen kann ein gespeichertes Bild nur sein Konto und, wer den Link dazu hat. Alles zu einem Konto lässt sich unter *Konto → Deine Daten* herunterladen und löschen, auch die Bilder.

## Plattform (Mattiverse, MatIdentity)

MatPixel erfüllt den Plattform-Vertrag 2 der Mat-Apps ([MatDesign `docs/PLATFORM.md`](https://github.com/Real-TTX/MatDesign/blob/main/docs/PLATFORM.md); Paket MatPlatform 2.8.0 in `src/MatPixel/MatPlatform`, eine Kopie): `GET /api` (Beschreibung), `/api/health`, `/api/state`, `/api/configure`, `/api/actions/*` und `/api/connections`. Es nutzt `identity.oidc` (**MatIdentity**) und `mail.smtp` (**MatSMTP**), beide optional, bietet anderen Apps `image.edit` an (ein Bild bearbeiten und zurückgeben, [docs/EDIT.md](docs/EDIT.md)) und fügt einem Home-Screen das Symbol **MatPixel** mit *Neues Bild* und *Meine Bilder* und für Administratoren das Widget **Aktive Benutzer** hinzu. MatPhoto und MatPixel verbindet Mattiverse von selbst; von Hand geht es in beiden Apps unter *Administration → Verbindungen*.

## Entwicklung

- .NET 10, ASP.NET Core **Razor Pages**, EF Core + **PostgreSQL**, MatUi-Toolkit von MatDesign (kopiert nach `wwwroot/matui`), eigenes JavaScript als ES-Module ohne Build-Schritt (`wwwroot/js/pixel/`), WebGL2; fremde Bibliotheken nur für PSD und TIFF ([Liste](src/MatPixel/wwwroot/lib/README.md))
- Aufbau des Editors: [docs/EDITOR.md](docs/EDITOR.md), die nächsten Etappen: [docs/PLAN.md](docs/PLAN.md), Architektur und Regeln: [CLAUDE.md](CLAUDE.md)
- `dotnet build MatPixel.slnx`, `dotnet test`; mit `MATPIXEL_TEST_DB` laufen auch die Tests gegen PostgreSQL
- `node --test "tests/js/*.test.js"`: die Unit-Tests des Kerns (Node 22+, ohne Pakete)
- Im Browser (mit `playwright-core` über `NODE_PATH`, Playwrights Headless-Shell): `tests/e2e/gpu.js` und `gpu-layers.js` vergleichen die Grafikkarte mit der Referenz, `tests/e2e/flow.js` geht den ganzen Ablauf durch, `tests/e2e/host.js` prüft die [Schnittstelle zur Desktop-App](docs/HOST.md), `tests/e2e/server.js` [Meine Bilder](docs/SERVER.md) und die Rückgabe an eine andere App, `tests/e2e/speed.js` misst, `tests/e2e/screens.js` macht die Bilder dieser Seite
- `./scripts/redeploy.ps1` baut den Container neu und startet den lokalen Stack (`-Clean` = leere Datenbank)

### Versionierung und Branches

| Branch | Kanal | Version | Image-Tags |
|---|---|---|---|
| `main` | Release | `0.1.<build>-<datum>` | `<version>`, `latest`, `release` |
| `dev` | Nightly | `nightly-<build>-<datum>` | `<version>`, `nightly` |
| andere / lokal | Local | `local-<datum>` | – |

Major/Minor stehen in `Directory.Build.props`; die GitHub Action `.github/workflows/build.yml` baut, testet und veröffentlicht die Images (amd64 + arm64) nach `ghcr.io/real-ttx/matpixel`.

## Logo

| Favicon (16–32 px) | App-Icon | Maskable (PWA) | Logo hell | Logo dunkel | Einfarbig |
|---|---|---|---|---|---|
| <img src="docs/logo/matpixel-favicon.svg" width="32"> | <img src="docs/logo/matpixel-mark.svg" width="64"> | <img src="docs/logo/matpixel-maskable.svg" width="64"> | <img src="docs/logo/matpixel-logo.svg" width="200"> | <img src="docs/logo/matpixel-logo-dark.svg" width="200"> | <img src="docs/logo/matpixel-mono.svg" width="64"> |

Akzent **Koralle #FF5470**, darauf dunkle Schrift.
