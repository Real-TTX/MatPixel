# MatPixel: Bauplan

Stand 25.12.2026. Etappe 1 ist im Bau. Name und Akzentfarbe (`#ff5470`) sind Vorschläge.

MatPixel ist ein Bildeditor mit Ebenen für Windows, macOS und den Browser: so direkt wie Paint.NET, aber modern. Er arbeitet ohne Konto und ohne Server mit
Dateien auf dem eigenen Computer und lässt sich mit NAS, eigenem Server, MatCloud und MatPhoto verbinden.

![Editor](mockups/editor.png)

Alle Entwürfe liegen in [mockups/](mockups). Die Fotos darin stammen von [Lorem Picsum](https://picsum.photos) (Unsplash-Lizenz).

## 1. Entschieden

| Thema | Entscheidung | Stand |
| --- | --- | --- |
| Fenster | **Schwebende Werkzeuge.** Das Bild füllt das Fenster. Eine feste Anordnung wird nicht gebaut, auch nicht als Einstellung. | entschieden 25.12.2026 |
| Aufteilung | Foto verbessern (Licht, Farbe, Himmel, Looks) gehört nach **MatPhoto**. Ebenen, Malen, Auswahl, Freistellen und Text gehören nach **MatPixel**. | entschieden 25.12.2026 |
| Technik | **Ein Editor für alles**, siehe Abschnitt 3. | Vorschlag |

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
- **Noch nicht gemessen:** WebView2 und WKWebView selbst (gemessen wurde Chromium ohne Fenster), Mac, iPhone, mehr als fünf Ebenen. Das ist die erste Aufgabe von Etappe 1.

### Aufbau

| Teil | Was |
| --- | --- |
| **Kern** `wwwroot/js/pixel/core` | Dokument, Kacheln, Ebenen mischen, Pinsel, Auswahl, Verlauf. Kennt keine Oberfläche, eigene Tests. |
| **Oberfläche** `wwwroot/js/pixel/ui` | schwebende Leisten, Tastatur, Dialoge; MatUi, Look `airy` |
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

Damit bleibt jedes Bild auch ohne MatPixel lesbar: umbenennen in `.ora`, und Programme mit OpenRaster öffnen es, Text und Effekte dann als Pixel. Ob GIMP und Krita das sauber tun,
prüft ein Test in Etappe 2.

- **PSD** über `ag-psd` (MIT): Ebenen, Gruppen und Masken; Text kommt als Pixel.
- **PDN** (Paint.NET): Es gibt keine offizielle Beschreibung, das Format ist eine .NET-Serialisierung. Ein Import wäre Desktop-Arbeit in C# und kommt nur, wenn du alte Dateien hast.

## 4. Fenster

| Bereich | Inhalt |
| --- | --- |
| oben links | Logo mit Menü, Name, Speicherstand, Rückgängig und Wiederholen |
| oben Mitte | geöffnete Bilder als kleine Vorschauen |
| oben rechts | Teilen, Exportieren, Fensterknöpfe |
| links | Werkzeuge, darunter Vorder- und Hintergrundfarbe |
| am Motiv | eine kurze Leiste mit dem, was zur Auswahl passt |
| rechts | Farbe, darunter Ebenen und Verlauf |
| unten links | Zoom |

- **Tab** blendet alles aus. Beim Malen werden Leisten durchlässig, sobald der Pinsel ihnen nahekommt.
- Leisten lassen sich einklappen, aber nicht frei verschieben. So bleibt das Fenster aufgeräumt.
- Unter 1100 px Breite werden Farbe und Ebenen zu Knöpfen, unter 760 px gilt der Aufbau des iPhones: Werkzeuge unten, Einstellungen als Blatt.
- Hell und dunkel, Deutsch und Englisch von Anfang an.

## 5. Verbindungen

Feste Wörter und Verhalten nach `Matthix.Apps/docs/CONNECTIONS.md`.

| Verbindung | Was MatPixel damit tut | Was dafür fehlt |
| --- | --- | --- |
| **Dieser Computer** | Dateien öffnen und speichern, „Öffnen mit“, zuletzt benutzt | nichts |
| **NAS** | Ordner auf der Freigabe; wird die Datei anderswo geändert, fragt MatPixel statt zu überschreiben | nichts |
| **Server** | „Meine Bilder“ mit Vorschau, Suche, Versionen und Link zum Ansehen | der MatPixel-Server (Etappe 3) |
| **MatCloud** | Bilder im Drive des Kontos; Pinsel, Farben und Verbindungen auf jedem Gerät gleich | App-ID `pixel` und Zugriff aufs Drive im MatCloud-Vertrag |
| **MatPhoto** | Foto holen, bearbeiten, als Kopie „… (bearbeitet)“ ins selbe Album legen | in MatPhoto: das entwickelte Foto in voller Größe für Apps (heute gibt es dort nur Vorschau und unentwickeltes Original) und der Knopf „In MatPixel öffnen“ |
| **MatIdentity, Mail** | Anmeldung über die Organisation, Links per Mail | nichts, kommt mit MatPlatform |

- Im Browser verbinden sich MatPhoto und MatPixel über eine neue Fähigkeit `image.edit`, gebaut wie `office.edit` zwischen MatDrive und MatOffice.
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
3. Schwebendes Fenster mit Werkzeugen, Farbe und Ebenen. PNG und JPG öffnen und exportieren.

**Fertig, wenn** man im Browser ein 24-MP-Foto öffnet, auf mehreren Ebenen malt und es dabei auf dem PC aus Abschnitt 3 in 95 % der Bilder unter 16,7 ms bleibt.
Reicht es in WebView2 oder WKWebView nicht, wird hier neu entschieden, bevor mehr darauf aufbaut.

### 2. Version 1, ohne Konto

1. Alles aus Abschnitt 2, dazu `.matpixel`, PSD und OpenRaster.
2. MatPixel Desktop für Windows und macOS: Startseite, Dateien, NAS, Zwischenablage, „Öffnen mit“, Wiederherstellen nach einem Absturz, Updates, MatLauncher.
3. Im Browser als PWA, auch offline.

**Fertig, wenn** du ein Bild am PC anlegst, im Browser weiterbearbeitest und beide dasselbe zeigen.

### 3. Verbindungen

1. Server: Konten, Meine Bilder, Versionen, Link, MatIdentity, Mail.
2. MatCloud: App-ID, Drive, Abgleich der Einstellungen.
3. MatPhoto: Foto holen und Kopie zurückgeben, am PC und im Browser.

**Fertig, wenn** „In MatPixel öffnen“ in MatPhoto ein Foto öffnet und die Kopie danach im Album liegt.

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
