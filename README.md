# Aislo

Einkaufsliste für den Haushalt: Liste frei schreiben, Rezepte importieren, und im
Laden in der Reihenfolge des Laufwegs der jeweiligen Filiale abhaken.

**Stand:** Meilenstein 6: als App installierbar, startet offline, nächtliche Backups.
Bereit für den Alltagstest (siehe „Die erste Woche“ unten).

**Einkaufsliste**
- Freie Eingabe mit Mengen-Erkennung: „500g Hackfleisch“, „1,5 kg Kartoffeln“,
  „2 Dosen Tomaten“, „Milch x2“, „½ Bund Petersilie“
- Automatische Kategorie aus einem Wörterbuch mit über 500 Produkten
  (inkl. Plural und Synonyme); Korrekturen gelten für den ganzen Haushalt
- Gleiche Produkte werden zusammengefasst („Milch“ + „Milch“ = 2 Milch,
  500 g + 1 kg = 1,5 kg); unpassende Einheiten bleiben getrennt
- Änderungen erscheinen sofort auf allen Geräten des Haushalts (WebSocket)

**Rezepte**
- Import per Link von Seiten mit schema.org-Rezeptdaten, z. B. Emmi kocht einfach
- Portionen umrechnen, Zutaten auswählen; Vorräte (Salz, Pfeffer, Öl …) sind abgewählt
- Rezeptsammlung mit Suche und Tags; Rezepte auch von Hand anlegen
- Jeder Listeneintrag zeigt, für welches Rezept er ist; „Von der Liste nehmen“
  zieht genau den Anteil des Rezepts wieder ab

**Einkaufen**
- Filialen mit Vorlagen je Kette (Rewe, Edeka, Penny, Aldi/Lidl/Netto,
  Kaufland, dm, Rossmann); Bereiche pro Filiale sortieren und ausblenden
  („gibt's hier nicht“, z. B. Obst bei dm), Reihenfolge einer anderen
  Filiale übernehmen
- Einkaufen-Modus: Liste in Laufweg-Reihenfolge, große Zeilen, ein Tipp hakt ab
- Lernt aus der Abhak-Reihenfolge (gleitender Mittelwert pro Produkt und
  Filiale, nur Einkäufe ab 5 Artikeln); nach 3 Einkäufen dürfen Produkte in
  den Bereich wandern, in dem sie in dieser Filiale wirklich liegen
- Offline: Abhaken, Einkauf starten und abschließen landen in einem
  Postausgang im Browser und werden in Reihenfolge übertragen, sobald wieder
  Netz da ist; Liste, Filialen und Laufwege werden lokal gespeichert.
  Dank Service Worker startet die installierte App auch ganz ohne Netz.

**Text aus Fotos**
- Kochbuchseite, Screenshot oder Einkaufszettel fotografieren; die App erkennt,
  ob es ein Rezept oder ein Zettel ist, und zeigt jede Zeile zum Korrigieren an
- Erkennung lokal mit Tesseract (Deutsch), auch bei zweispaltigen Kochbüchern;
  unsicher gelesene Zeilen sind markiert
- Optional mit KI (Claude): liest auch Handschrift. Nur aktiv, wenn ein
  `ANTHROPIC_API_KEY` gesetzt ist; fällt bei Fehlern auf Tesseract zurück
- Fotos werden verkleinert, nach EXIF gedreht und ohne Metadaten (z. B. GPS)
  im Volume `uploads` gespeichert

## Aufbau

```
apps/server      API (Node, Fastify, Drizzle, Postgres); liefert auch die Web-App aus
apps/app         App (Expo / React Native Web), läuft als Web-App, später nativ
packages/shared  Gemeinsame Typen und Validierung (zod)
```

Ein Container enthält API und Web-App, daneben läuft Postgres. HTTPS übernimmt
der vorhandene Reverse Proxy (Nginx Proxy Manager).

## Betrieb auf dem eigenen Server (Proxmox)

Voraussetzung: eine VM oder ein LXC-Container mit Docker und Docker Compose
(bei LXC unter *Options → Features* „Nesting“ aktivieren).

```bash
git clone <repo-url> aislo && cd aislo
cp .env.example .env
# POSTGRES_PASSWORD in .env setzen, z. B. mit: openssl rand -base64 24
docker compose up -d --build
```

Danach antwortet `http://<Server-IP>:3000/api/health` mit `{"ok":true}`.

**Nginx Proxy Manager:** einen Proxy Host für eure Domain anlegen

- Forward Hostname/IP: IP des Docker-Hosts, Port `3000` (bzw. `AISLO_PORT`)
- *Websockets Support* einschalten (ab Meilenstein 2 für den Live-Sync nötig)
- SSL: Let's-Encrypt-Zertifikat, *Force SSL* an. Ist die Domain nur intern
  erreichbar, das Zertifikat per DNS-Challenge holen.

Ein gültiges HTTPS-Zertifikat ist Pflicht: Die Session-Cookies sind `Secure`,
und PWA-Installation und Offline-Modus funktionieren nur über HTTPS.

**Twingate:** die Domain (bzw. die IP des Proxys) als Resource anlegen, damit sie
auch unterwegs auflöst.

**Nach dem Einrichten:** Wenn alle Accounts angelegt sind, in `.env`
`ALLOW_REGISTRATION=false` setzen und `docker compose up -d` ausführen.
Neue Haushaltsmitglieder brauchen dann vorübergehend wieder `true`.

**App aufs Handy:** Seite im Browser öffnen und anmelden, dann
- Android (Chrome): Menü ⋮ → „App installieren“
- iPhone (Safari): Teilen → „Zum Home-Bildschirm“

Die App startet danach wie eine normale App und funktioniert auch ohne Netz.
Gibt es eine neue Version auf dem Server, erscheint unten „Neue Version
verfügbar – Aktualisieren“; eine offene App wird nie ungefragt neu geladen.

**Update:** `git pull && docker compose up -d --build`. Datenbank-Migrationen
laufen beim Start automatisch.

**Backup:** Der Dienst `backup` sichert jede Nacht um 3 Uhr (`BACKUP_HOUR`)
Datenbank und Fotos nach `./backups` neben der `compose.yaml` und behält
14 Tage (`BACKUP_KEEP_DAYS`). Beim Start wird gesichert, wenn die letzte
Sicherung älter als ein Tag ist.

```bash
docker compose run --rm backup once                 # sofort sichern
ls backups/                                         # aislo-<Datum>.dump, uploads-<Datum>.tar.gz
./scripts/restore.sh backups/aislo-2026-12-02_0300.dump   # wiederherstellen (fragt nach)
```

`./backups` liegt auf demselben Server. Gegen Plattenausfall den Ordner
zusätzlich woanders hin kopieren (z. B. Proxmox-Backup des Containers bzw. der
VM auf ein NAS oder `rsync`).

### Konfiguration (`.env`)

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | – (Pflicht) | Passwort der Datenbank |
| `AISLO_PORT` | `3000` | Port auf dem Docker-Host |
| `ALLOW_REGISTRATION` | `true` | Neue Accounts erlauben |
| `COOKIE_SECURE` | `true` | Cookies nur über HTTPS; `false` nur zum Testen ohne HTTPS |
| `LOG_LEVEL` | `info` | `debug` für mehr Details |
| `TZ` | `Europe/Berlin` | Zeitzone für die nächtliche Sicherung |
| `BACKUP_HOUR` | `3` | Uhrzeit der Sicherung |
| `BACKUP_KEEP_DAYS` | `14` | So viele Tage bleiben Sicherungen liegen |
| `ANTHROPIC_API_KEY` | leer | Optional: KI-Texterkennung für Fotos. Fotos gehen dann an die Anthropic-API (ca. 1–2 Cent pro Foto mit Claude Opus 5.5) |

## Entwicklung

Voraussetzungen: Node 22, Docker (für Postgres), Tesseract mit deutschem
Sprachpaket für die Fototests (`apt install tesseract-ocr tesseract-ocr-deu`;
ohne Tesseract werden diese Tests übersprungen).

```bash
npm install
docker run -d --name aislo-dev-db -p 5432:5432 \
  -e POSTGRES_USER=aislo -e POSTGRES_PASSWORD=aislo -e POSTGRES_DB=aislo postgres:17-alpine
cp apps/server/.env.example apps/server/.env

npm run build -w @aislo/shared
npm run dev:server                                         # API auf :3000
EXPO_PUBLIC_API_URL=http://localhost:3000 npm run dev:app  # App auf :8081
```

| Befehl | Zweck |
| --- | --- |
| `npm test` | Tests für Parser/Wörterbuch und Server (gegen PGlite, keine Datenbank nötig) |
| `npm run typecheck` | TypeScript in allen Paketen |
| `npm run build` | Shared, Server-Bundle und Web-App bauen |
| `npm run db:generate -w @aislo/server` | Migration aus `src/db/schema.ts` erzeugen |
| `npx tsx apps/server/scripts/check-import.ts <url> …` | Rezept-Import an echten Seiten prüfen (ohne Datenbank) |

## API

| Methode | Pfad | Zweck |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Account anlegen und anmelden |
| `POST` | `/api/auth/login` | Anmelden |
| `POST` | `/api/auth/logout` | Abmelden |
| `GET` | `/api/me` | Aktueller Nutzer und Haushalt |
| `POST` | `/api/households` | Haushalt anlegen |
| `POST` | `/api/households/join` | Mit Einladungscode beitreten |
| `GET` | `/api/households/current` | Haushalt mit Mitgliedern |
| `POST` | `/api/households/current/invite-code` | Neuen Einladungscode erzeugen (nur owner) |
| `GET` | `/api/list` | Alle Einträge der Liste |
| `POST` | `/api/list/items` | Eintrag aus Freitext (`{ text, id? }`), fasst Gleiches zusammen |
| `PATCH` | `/api/list/items/:id` | Abhaken, Text, Notiz oder Kategorie ändern |
| `DELETE` | `/api/list/items/:id` | Eintrag löschen |
| `POST` | `/api/list/clear-checked` | Alle abgehakten Einträge entfernen |
| `GET` | `/api/products` | Bekannte Produkte (für die Autovervollständigung) |
| `GET` | `/api/categories` | Kategorien in Standard-Reihenfolge |
| `POST` | `/api/recipes/preview` | Rezept von einer URL lesen (`{ url }`), ohne zu speichern |
| `GET` | `/api/recipes?q=` | Rezeptsammlung, optional gefiltert nach Titel oder Tag |
| `POST` | `/api/recipes` | Rezept speichern, optional direkt auf die Liste (`addToList`) |
| `GET` / `PATCH` / `DELETE` | `/api/recipes/:id` | Rezept lesen, Titel/Tags ändern, löschen |
| `POST` | `/api/recipes/:id/add-to-list` | Zutaten (skaliert) auf die Liste |
| `POST` | `/api/recipes/:id/remove-from-list` | Anteil des Rezepts wieder abziehen |
| `POST` | `/api/uploads` | Foto hochladen (multipart, Feld `image`, max. 15 MB), Text erkennen |
| `GET` | `/api/uploads/:id` | Gespeichertes Foto (nur im eigenen Haushalt) |
| `POST` | `/api/list/items/bulk` | Mehrere Einträge auf einmal (`{ texts }`) |
| `GET` / `POST` | `/api/stores` | Filialen lesen / anlegen (`{ name, chain, copyFrom? }`) |
| `PATCH` / `DELETE` | `/api/stores/:id` | Name oder Bereichs-Reihenfolge ändern / löschen |
| `GET` | `/api/stores/:id/layout` | Bereiche und gelernte Produktpositionen der Filiale |
| `POST` | `/api/trips` | Einkauf starten (`{ id, storeId }`, ID vom Gerät, idempotent) |
| `POST` | `/api/trips/:id/finish` | Einkauf abschließen und Reihenfolge lernen (idempotent) |
| `WS` | `/api/ws` | Meldet `list.changed`, sobald jemand im Haushalt etwas ändert |

Die Anmeldung läuft über ein httpOnly-Session-Cookie. Native Apps können
alternativ das Token aus der Login-Antwort als `Authorization: Bearer` senden.
Passwörter werden mit Argon2id gehasht, Login und Beitritt sind auf
10 Versuche pro Minute begrenzt.

**Rezept-Import und Heimnetz:** Der Server lädt die Seite selbst. Damit ein
eingefügter Link nie Geräte im Heimnetz erreicht (Router, Proxmox, NAS),
werden interne Adressen abgelehnt: private IP-Bereiche, `localhost`,
`.local`/`.lan`/`.home`, Ports außer 80/443. Geprüft wird nach der
DNS-Auflösung und bei jeder Weiterleitung. Seiten sind auf 5 MB und
10 Sekunden begrenzt.

## Die erste Woche (Alltagstest)

1. Server einrichten (siehe oben), beide Accounts anlegen, dann
   `ALLOW_REGISTRATION=false` setzen.
2. App auf beiden Handys installieren und einmal öffnen, solange Netz da ist.
3. Eure Filialen anlegen und die Bereiche einmal grob in die Reihenfolge eures
   Laufwegs bringen (Einstellungen → Filialen und Laufwege).
4. Eine Woche lang alles über Aislo: schreiben, Rezepte importieren, im Laden
   abhaken, Einkauf abschließen. Die Sortierung wird mit jedem Einkauf besser.
5. Was stört oder fehlt, als Kommentar ins Planungsdokument schreiben.
6. Einmal prüfen, ob in `./backups` jeden Morgen neue Dateien liegen.
