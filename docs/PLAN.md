# MatPixel: Bauplan

Stand 26.12.2026. **Etappe 1 (Kern), Etappe 2 (Version 1 ohne Konto) und Etappe 3 (Verbindungen) sind fertig**, siehe [Abschnitt 7](#7-etappen). Name und Akzentfarbe (`#ff5470`) sind Vorschläge.

MatPixel ist ein Bildeditor mit Ebenen für Windows, macOS und den Browser: so direkt wie Paint.NET, aber modern. Er arbeitet ohne Konto und ohne Server mit
Dateien auf dem eigenen Computer und lässt sich mit NAS, eigenem Server, MatCloud und MatPhoto verbinden.

![Der Editor, wie er heute aussieht](images/editor.webp)

Die Entwürfe vom Anfang liegen in [mockups/](mockups). Die Fotos darin stammen von [Lorem Picsum](https://picsum.photos) (Unsplash-Lizenz).

## 1. Entschieden

| Thema | Entscheidung | Stand |
| --- | --- | --- |
| Fenster | **Angedockt wie in den anderen Mat-Apps:** Kopfleiste oben, Werkzeuge links, Farbe und Ebenen rechts. **Schwebende Leisten** über dem ganzen Bild gibt es als Schalter im Menü. | entschieden 26.12.2026 (vorher: nur schwebend) |
| Aufteilung | Foto verbessern (Licht, Farbe, Himmel, Looks) gehört nach **MatPhoto**. Ebenen, Malen, Auswahl, Freistellen und Text gehören nach **MatPixel**. | entschieden 25.12.2026 |
| Technik | **Ein Editor für alles**, siehe Abschnitt 3. | umgesetzt in Etappe 1 und 2 |

Abgrenzung zu den Nachbarn:

| App | Wofür |
| --- | --- |
| MatPhoto | Fotos ordnen und entwickeln, das Original bleibt unverändert |
| **MatPixel** | ein Bild aus Pixeln und Ebenen bearbeiten |
| MatCan | Karten, Flyer und Etiketten aus Vorlagen gestalten, auch in Serie |
| MatFig | Oberflächen für Apps und Websites entwerfen |

## 2. Was Version 1 kann

- **Ebenen:** Bild, Text, Form und Füllung; Deckkraft, Mischmodi, Maske, Gruppen, Sperren, Reihenfolge per Ziehen.
- **Auswahl:** Rechteck, Ellipse, Lasso, Zauberstab nach Farbe; hinzufügen, abziehen, umkehren, weiche Kante.
- **Malen:** Pinsel, Radierer, Füllen, Verlauf, Pipette, Klonstempel; Druck bei Stiften.
- **Bild:** Zuschneiden, Drehen, Spiegeln, Größe von Bild und Leinwand, frei verformen.
- **Anpassen:** Helligkeit und Kontrast, Tonwerte, Kurven, Farbton und Sättigung, Schwarzweiß. Als eigene Ebene, damit man es später ändern kann.
- **Effekte:** Weichzeichnen, Schärfen, Schatten, Kontur, Leuchten, Pixel, Rauschen.
- **Verlauf:** Rückgängig für jeden Schritt, mit Liste.
- **Dateien:** öffnen PNG, JPG, WebP, GIF (erstes Bild), BMP, TIFF, HEIC, PSD, OpenRaster; speichern `.matpixel`; exportieren PNG, JPG, WebP, PSD, OpenRaster.
  HEIC geht am PC und auf dem Mac immer, im Browser nur, wo dieser es selbst kann (Safari).
- **Tastatur wie in Paint.NET**, wo es passt (B Pinsel, E Radierer, S Auswahl, Strg+Umschalt+N neue Ebene).

**Nicht in Version 1:** RAW entwickeln (macht MatPhoto), mehrere Seiten (macht MatCan), Animation, gleichzeitiges Arbeiten zu mehreren, Plug-ins, CMYK, 16 Bit je Farbe.

## 3. Technik: ein Editor für alles

Der Editor wird **einmal** gebaut, als Web-Editor mit WebGL2. Der Browser zeigt ihn direkt. Die Desktop-App zeigt denselben Editor in ihrem Fenster
(WebView2 unter Windows, WKWebView auf dem Mac), später genauso die App für iPhone und iPad.

**Warum nicht zwei:** MatPhoto rechnet am PC und auf dem Server mit zwei Kopien derselben Engine, jede Änderung muss in beide. Bei einem Malprogramm wäre das
viel mehr Code. MatCan Desktop entsteht gerade nach demselben Muster (`EditorService`: ein kleiner Server nur für diesen Computer liefert den Web-Editor aus).

### Messung

Windows-PC mit AMD Radeon 610M (eine schwache, eingebaute Grafik), Fenster 1920 × 1080, Kacheln 512 × 512, Mischmodi in jeder Ebene. „Pinsel“ sind acht Tupfer mit 300 px je Bild.
Median und in Klammern der Wert, unter dem 95 % der Bilder liegen. Für 60 Bilder je Sekunde zählt alles unter 16,7 ms.

| Bild | Ebenen | Grafik | Ansicht | Pinsel, ganzes Bild sichtbar | Pinsel bei 100 % |
| --- | --- | --- | --- | --- | --- |
| 24 MP | 4 | Radeon 610M | 10,2 ms (14,3) | 9,1 ms (13,8) | 5,6 ms (8,4) |
| 12 MP | 5 | Radeon 610M | 10,4 ms (15,2) | 12,4 ms (14,7) | 9,5 ms (13,6) |
| 12 MP | 5 | keine (nur Prozessor) | 58,5 ms (61,7) | 62,9 ms (225,1) | 67,4 ms (74,2) |

- Mit Grafikkarte reicht es, auch ohne jede Optimierung.
- Ohne Grafikkarte (manche Fernsitzungen, virtuelle Maschinen) sind es etwa 16 Bilder je Sekunde. Deshalb fasst der Kern die Ebenen unter der aktiven zu einem Bild zusammen
  und die darüber dann, wenn sie alle „Normal“ sind. Dann mischt er meist drei statt aller Ebenen.

**Version 1 nach Etappe 2, gemessen am 26.12.2026** (`tests/e2e/speed.js`): 24 MP, jede Ebene voll, vier Mischmodi, Pinsel mit 200 px, Fenster 1920 × 1080. „Unter 16,7 ms“ ist der Anteil der Bilder beim Malen.

| Wo | Ebenen | Malen, ganzes Bild sichtbar | unter 16,7 ms | Malen bei 100 % | unter 16,7 ms | Bild verschieben |
| --- | --- | --- | --- | --- | --- | --- |
| WebView2, Radeon 610M | 4 | 0,9 ms (4,4) | 98 % | 0,9 ms (2,0) | 100 % | 5,2 ms (7,0) |
| WebView2, Radeon 610M | 8 | 0,9 ms (4,2) | 98 % | 1,0 ms (1,6) | 100 % | 8,6 ms (10,7) |
| Chromium, Radeon 610M | 4 | 1,3 ms (6,1) | 97 % | 1,7 ms (3,9) | 100 % | 12,0 ms (21,9) |
| Chromium, Radeon 610M | 8 | 1,4 ms (2,6) | 98 % | 1,7 ms (3,1) | 98 % | 21,1 ms (28,1) |
| WKWebView, Apple M6 | 4 | 2 ms (6) | 100 % | 1 ms (2) | 100 % | 4 ms (4) |
| WKWebView, Apple M6 | 8 | 1 ms (1) | 100 % | unter 1 ms (1) | 100 % | 1 ms (2) |

- Etappe 2 hat das Malen nicht langsamer gemacht. Gemessen ist mit reinen Pixelebenen, ohne Masken und Effekte.
- Die Uhr von WebKit ist nur auf 1 ms genau. Die Messung mit vier Ebenen lief dort zuerst, direkt nach dem Start.
- Beim Malen mischt der Kern nur die aktive Ebene neu. Deshalb kostet eine Ebene mehr dort fast nichts.
- Ganz am Anfang gibt es einzelne lange Bilder (0,1 bis 0,9 s), während alle vollen Ebenen zum ersten Mal in die Grafikkarte wandern.
- Das ganze Bild zu verschieben ist in Chromium mit acht vollen Ebenen nicht flüssig. In WebView2 und auf dem Mac ist es das.
- **Noch nicht gemessen:** iPhone und iPad (Etappe 5) und ältere Macs.

### Aufbau

| Teil | Was |
| --- | --- |
| **Kern** `wwwroot/js/pixel/core` | Dokument, Kacheln, Ebenen mischen, Pinsel, Auswahl, Verlauf. Kennt keine Oberfläche, eigene Tests. |
| **Oberfläche** `wwwroot/js/pixel/ui` | Leisten, Tastatur, Dialoge; MatUi, Look `airy` |
| **Worker** | PNG packen, PSD lesen, Verlauf komprimieren, damit das Fenster nie stockt |
| **Web-App** `src/MatPixel` | ASP.NET Core auf .NET 10, Razor Pages, PostgreSQL, MatPlatform; JavaScript ohne Build-Schritt wie in MatFig |
| **Desktop** `MatPixelDesktop` | Avalonia mit MatDesktop: Fenster, Dateien, NAS, Zwischenablage, Updates, lokale KI. Der Editor kommt als Submodul `external/MatPixel`. |

Regeln für den Kern:

- Leere Kacheln belegen nichts. Eine volle Ebene mit 24 MP braucht sonst rund 130 MB Grafikspeicher.
- Unsichtbare und lange unbenutzte Kacheln wandern in den Hauptspeicher. Das Budget richtet sich nach dem Gerät.
- Rückgängig merkt sich nur geänderte Kacheln, erst im Speicher, dann auf der Platte.
- Gemischt wird in sRGB mit 8 Bit wie in Paint.NET. Filter rechnen mit 16 Bit, damit keine Streifen entstehen.
- Das Bild verlässt den Computer nur beim Speichern auf Server, NAS oder MatCloud. Der Server rechnet nichts.

### Dateiformat `.matpixel`

Eine ZIP-Datei im Aufbau von [OpenRaster](https://www.openraster.org/baseline/file-layout-spec.html), dem offenen Format für Ebenenbilder:

```
mimetype                  image/openraster
stack.xml                 die Ebenen für andere Programme
mergedimage.png           das fertige Bild
Thumbnails/thumbnail.png  Vorschau, höchstens 256 px
data/<ebene>.png          die Pixel jeder Ebene
matpixel.json             was OpenRaster nicht kennt: Text, Formen, Masken, Anpassungen, Effekte
```

Damit bleibt jedes Bild auch ohne MatPixel lesbar: umbenennen in `.ora`, und Programme mit OpenRaster öffnen es, Text und Effekte dann als Pixel.

Geprüft wird das bei jedem Push auf GitHub (`tests/e2e/others.sh`), Stand 26.12.2026:

| Datei | Krita | GIMP 3.0 |
| --- | --- | --- |
| OpenRaster, auch umbenanntes `.matpixel` | auf den Pixel gleich | alle Ebenen da; halb Durchsichtiges wird heller, weil GIMP linear mischt |
| PSD | alle Ebenen da; die Deckkraft von Gruppen beachtet Krita nicht | alle Ebenen da; ohne den Schatten |

- **PSD** über `ag-psd` (MIT): Ebenen, Gruppen und Masken; Text kommt als Pixel.
- **PDN** (Paint.NET): Es gibt keine offizielle Beschreibung, das Format ist eine .NET-Serialisierung. Ein Import wäre Desktop-Arbeit in C# und kommt nur, wenn du alte Dateien hast.

## 4. Fenster

| Bereich | Inhalt |
| --- | --- |
| Kopfleiste | Logo mit Menü, Name, Speicherstand, Rückgängig und Wiederholen; geöffnete Bilder als kleine Vorschauen; Zoom; Exportieren, später Teilen |
| darunter | die Einstellungen des Werkzeugs in einer Zeile |
| links | Werkzeuge, darunter Vorder- und Hintergrundfarbe |
| am Motiv | eine kurze Leiste mit dem, was zur Auswahl passt |
| rechts | Farbe, darunter Ebenen und Verlauf |

- **Schwebende Leisten** (Menü): dieselben Teile als Karten über dem Bild, das dann das ganze Fenster füllt. Beim Malen werden sie durchlässig, sobald der Pinsel ihnen nahekommt. Die Wahl bleibt gespeichert.

- **Tab** blendet alles aus.
- Leisten lassen sich nicht frei verschieben. So bleibt das Fenster aufgeräumt.
- Unter 1100 px Breite werden Farbe und Ebenen zu Knöpfen, unter 760 px gilt der Aufbau fürs Handy: Werkzeuge unten, Einstellungen als Blatt.
- Hell und dunkel, Deutsch und Englisch von Anfang an.

## 5. Verbindungen

Feste Wörter und Verhalten nach `Matthix.Apps/docs/CONNECTIONS.md`.

| Verbindung | Was MatPixel damit tut | Beschrieben in |
| --- | --- | --- |
| **Dieser Computer** | Dateien öffnen und speichern, „Öffnen mit“, zuletzt benutzt | [HOST.md](HOST.md) |
| **NAS** | Ordner auf der Freigabe; wird die Datei anderswo geändert, fragt MatPixel statt zu überschreiben | [HOST.md](HOST.md) |
| **Server** | „Meine Bilder“ mit Vorschau, Suche, Versionen und Link zum Ansehen | [SERVER.md](SERVER.md) |
| **MatCloud** | Bilder im Drive des Kontos; Pinsel, Farben und Verbindungen auf jedem Gerät gleich | MatCloud `docs/CONTRACT.md`, App-ID `pixel` |
| **MatPhoto** | Foto holen, bearbeiten, als Kopie „… (bearbeitet)“ ins selbe Album legen | [EDIT.md](EDIT.md) |
| **MatIdentity, Mail** | Anmeldung über die Organisation, Links per Mail | [SERVER.md](SERVER.md) |

- Im Browser verbinden sich MatPhoto und MatPixel über die Fähigkeit `image.edit`, gebaut wie `office.edit` zwischen MatDrive und MatOffice.
- Die Ebenendatei bleibt bei MatPixel. In MatPhoto landet nur die fertige Kopie, das Original bleibt unverändert.

## 6. KI

Läuft zuerst auf dem eigenen Computer. Modelle werden erst beim ersten Benutzen geladen, mit Größe im Knopf und geprüfter Prüfsumme, wie die Gesichtsmodelle in MatPhoto.

| Funktion | Modell | Lizenz | Größe |
| --- | --- | --- | --- |
| Motiv freistellen | BiRefNet lite | MIT | je nach Fassung ab etwa 82 MB |
| Etwas entfernen | LaMa | Apache 2.0 | 207 MB |
| Objekt antippen und auswählen | offen, Kandidat SAM 2 | prüfen | prüfen |
| Schärfer vergrößern | offen, Kandidat Real-ESRGAN | prüfen | prüfen |

- **RMBG 2.0 scheidet aus**, die Lizenz erlaubt nur nicht-kommerzielle Nutzung.
- Lizenzen stammen von den Modellseiten auf Hugging Face. Vor dem Einbau wird die Lizenzdatei des Originals gelesen.
- LaMa rechnet mit 512 × 512 Pixeln. Bei großen Bildern wird der Ausschnitt um die Stelle verkleinert gerechnet und in voller Größe eingesetzt.
- **Bild erweitern und Hintergrund erzeugen** brauchen einen Dienst, der Bilder erzeugt. MatAi reicht heute nur Text weiter (Bilder kann es lesen, nicht erzeugen). Das wäre zuerst ein Ausbau von MatAi und steht nicht in diesem Plan.
- Im Browser rechnet derselbe Code langsamer. Dort sagt der Knopf vorher, wie viel geladen wird.

## 7. Etappen

Jede Etappe endet mit etwas, das du ausprobieren kannst.

### 1. Kern

1. Messung aus Abschnitt 3 in WebView2 (Windows) und WKWebView (Mac) wiederholen, mit 8 Ebenen und mit 24 MP.
2. Dokument, Kacheln, Mischmodi, Pinsel, Radierer, Rückgängig, Zoom.
3. Fenster mit Werkzeugen, Farbe und Ebenen. PNG und JPG öffnen und exportieren.

**Fertig, wenn** man im Browser ein 24-MP-Foto öffnet, auf mehreren Ebenen malt und es dabei auf dem PC aus Abschnitt 3 in 95 % der Bilder unter 16,7 ms bleibt.
Reicht es in WebView2 oder WKWebView nicht, wird hier neu entschieden, bevor mehr darauf aufbaut.

**Stand 26.12.2026: fertig.** Die Messung reicht überall (Abschnitt 3). Dazu gekommen sind: 17 Mischmodi, Pipette und Hand, Farben aus dem Bild, mehrere offene Bilder, Bilder als Ebene (Ziehen, Einfügen),
Sicherung im Browser (auch nach Absturz und ohne Netz), installierbar als PWA, Handy und Tablet, hell und dunkel, Deutsch und Englisch.

### 2. Version 1, ohne Konto

1. Alles aus Abschnitt 2, dazu `.matpixel`, PSD und OpenRaster.
2. MatPixel Desktop für Windows und macOS: Startseite, Dateien, NAS, Zwischenablage, „Öffnen mit“, Wiederherstellen nach einem Absturz, Updates, MatLauncher.
3. Im Browser als PWA, auch offline.

**Fertig, wenn** du ein Bild am PC anlegst, im Browser weiterbearbeitest und beide dasselbe zeigen.

**Stand 26.12.2026: fertig.** Alles aus Abschnitt 2 ist da. Der Weg vom PC in den Browser und zurück ist mit einem Bild aus Pinsel, Text, Schatten und Kurven geprüft: Beide zeigen auf den Pixel dasselbe.

Dazu gekommen sind:

- Masken, in die man malt, und Auswahlen, die zur Maske einer Anpassung werden,
- Ebenen aus einer Farbe oder einem Verlauf, sechs Formen, sechzehn mitgelieferte Schriften und die des Computers,
- Export von `.matpixel`, PSD und OpenRaster auch aus dem Browser, Öffnen von TIFF ohne die Desktop-App,
- eine kurze Leiste direkt am Motiv mit dem, was gerade passt.

**Nicht geprüft**, weil es hier fehlt: Photoshop selbst (PSD ist mit Krita und GIMP geprüft), ein echter Zeichenstift (sein Druck ist nur nachgestellt), ein echtes NAS und ein Mac mit Intel-Prozessor.
Die Mac-App ist noch nicht bei Apple beglaubigt; dafür fehlt das Developer-ID-Zertifikat.

### 3. Verbindungen

1. Server: Konten, Meine Bilder, Versionen, Link, MatIdentity, Mail.
2. MatCloud: App-ID, Drive, Abgleich der Einstellungen.
3. MatPhoto: Foto holen und Kopie zurückgeben, am PC und im Browser.

**Fertig, wenn** „In MatPixel öffnen“ in MatPhoto ein Foto öffnet und die Kopie danach im Album liegt.

**Stand 26.12.2026: fertig.** Im Browser ist der Weg mit einem echten MatPhoto geprüft: Das Foto öffnet sich in voller Größe, „IMG_2041 (bearbeitet).jpg“ liegt danach im selben Album, das Original ist Byte für Byte
unverändert, und noch einmal speichern ersetzt die Kopie. Am PC ist derselbe Weg mit den Kernen von MatPhoto Desktop und MatPixel Desktop geprüft, ohne ihre Fenster.

Dazu gekommen sind:

- „Öffnen“ und „Speichern unter“ mit allen Orten in einem Fenster, mit Vorschau und Suche,
- eine Frage statt stiller Verluste, wenn ein Bild auf dem Server inzwischen anderswo geändert wurde,
- ein Link zum Ansehen mit Ablauf, wahlweise mit Herunterladen, auch per Mail,
- Papierkorb, Speicherplatz je Konto und die Liste der verbundenen Geräte.

**Nicht geprüft:** ein echtes MatCloud (nur ein nachgebautes), MatIdentity und ein echter Mailserver, RAW und HEIC auf dem Weg aus MatPhoto, Safari, und MatPhoto Desktop mit einem installierten MatPixel Desktop.

### 4. KI

Freistellen, Entfernen, Objekt antippen, Vergrößern.

**Fertig, wenn** alle vier am PC ohne Internet laufen, nachdem die Modelle geladen sind.

### 5. iPhone und iPad

Derselbe Editor in einer eigenen App (`MatPixelMobile/ios`) mit Fotos, Dateien und Teilen als nativen Teilen. Grenze voraussichtlich bei 12 bis 24 MP, das misst der erste Schritt.

**Fertig, wenn** die App bei TestFlight liegt.

## 8. Risiken

| Risiko | Was wir tun |
| --- | --- |
| WebView2 oder WKWebView ist langsamer als gemessen | Messung ist Schritt 1 der ersten Etappe |
| Speicher bei vielen großen Ebenen | leere Kacheln frei, Budget je Gerät, klare Meldung statt Absturz |
| Fernsitzung ohne Grafikkarte | Zusammenfassen der ruhenden Ebenen, Test mit Software-Grafik in der CI |
| Datei verloren nach Absturz | geänderte Kacheln laufend sichern, beim nächsten Start anbieten |
| Farben unterscheiden sich zwischen Browsern | Vergleichsbilder in den Tests, gerechnet wird in sRGB |

## 9. Eckdaten

| | |
| --- | --- |
| Repos | `MatPixel`, `MatPixelDesktop`, `MatPixelMobile` |
| Port | 7101, pgAdmin 7102, Postgres 7103 (in den Compose-Dateien der anderen Apps nicht benutzt) |
| Kennungen | `matpixel`, `info.schmoldt.matpixel.desktop`, MatCloud `pixel` |
| Akzent | `#ff5470`, dunkle Schrift darauf |
| Testkonto | `admin@example.com` |
| Tests | Kern mit `node --test` und Vergleichsbildern, Web mit xUnit und Playwright (Headless-Shell), Desktop headless in Paketen; große Läufe in der CI |
| Katalog | beim Anlegen der Repos `Matthix.Apps/data/inventory/MatPixel.json` und `catalog/families.json` |
