# MoCuNotes

MoCuNotes ist eine selbstgehostete Team-WebApp für Notizen, Checklisten, Aufgaben und Kalender. Sie läuft mit PHP 8.5, SQLite, Vanilla JavaScript und CSS. Die JSON-API ist in [OpenAPI](public/openapi.json) dokumentiert. Ein privates ChatGPT-Sites-Plugin stellt die Funktionen als MCP-Werkzeuge bereit.

## Bereiche und Zugänge

Jedes freigeschaltete Konto kann Bereiche anlegen. Der Eigentümer lädt freigeschaltete Konten zum Lesen oder Bearbeiten ein und kann diese Freigaben ändern. Bearbeitende können Einträge und Kalender anlegen, bearbeiten und archivieren. Der Instanzadmin verwaltet Anmeldungen und erhält Inhaltsrechte über dieselben Bereichsfreigaben wie andere Konten.

Unter **Zugänge** legst du ein Konto an und kopierst den Einmal-Link zum Passwortsetzen. Der Link gilt 24 Stunden. Wenn jemand sein Passwort vergisst, stellt der Admin dort einen neuen Link aus. Das Sperren eines Kontos beendet seine Browser-Sitzungen und widerruft seine API-Tokens.

Eine Browser-Anmeldung gilt 30 Tage ab dem Login, auch nach einem Browser-Neustart. Bei einer nativen PHP-FPM-Installation einen eigenen `session.save_path` für MoCuNotes verwenden und Sitzungsdateien bei externer Bereinigung mindestens 30 Tage aufbewahren.

## Selfhosting

Benötigt werden Docker Compose und ein HTTPS-Reverse-Proxy.

1. `.env.example` nach `.env` kopieren. `MOCU_BASE_URL` auf die aufrufbare HTTPS-Adresse einschließlich eines eventuellen Unterpfads setzen.
   Die ersten drei Oktette des privaten Docker-Netzes sind über `MOCU_BRIDGE_PREFIX` einstellbar. Der Standard ist `172.30.94`. Vor dem Start ein freies /24-Netz wählen. Bei Umstellung eines bestehenden Compose-Netzes die Container mit `docker compose down` stoppen und das Volume behalten.
2. `docker compose up -d --build` starten. Der App-Container wendet beim Start die SQLite-Migrationen an. Das Volume `notes` enthält die Daten. Der Webcontainer bindet an Loopback.
3. Den HTTPS-Reverse-Proxy an den konfigurierten Loopback-Port weiterleiten. `Host`, `Authorization`, Cookies und Antworten unverändert weiterreichen. Die Beispieleinstellungen verwenden Port `8094`. Der äußere Proxy muss `X-Real-IP` bei jeder Anfrage mit der geprüften Client-Adresse überschreiben. Bei nginx direkt am Internet dafür `proxy_set_header X-Real-IP $remote_addr;` im weiterleitenden location-Block setzen. Bei weiteren vorgeschalteten Proxys deren Adressen vorher explizit als vertrauenswürdig konfigurieren. Der innere nginx akzeptiert diese Angabe nur vom Docker-Gateway (`.1`) und verwirft dessen Anfragen ohne gültige Client-Adresse. Den Loopback-Port nur vertrauenswürdigen lokalen Prozessen zugänglich machen. PHP verwendet ausschließlich die vom Webserver ermittelte Adresse. Erfolgreiche Anmeldungen verbrauchen kein Fehlversuchsbudget. Bei einem Unterpfad erhält PHP den ursprünglichen Request-Pfad, während der Webserver die öffentlichen Assets und die OpenAPI-Datei unter diesem Unterpfad bereitstellt.
4. Über `docker compose exec -u www-data app php bin/manage.php bootstrap-admin admin "MoCuNotes Admin"` das erste Administratorkonto anlegen. Den ausgegebenen Einmal-Link vertraulich behandeln und darüber das Passwort setzen. Der CLI-Befehl `password-link KONTO-ID [BENUTZERNAME]` stellt bei Bedarf einen neuen Link für ein vorhandenes aktives Konto aus.
5. `GET /healthz` prüfen, sich anmelden, ein Testkonto anlegen und es in einem Bereich zunächst lesend und dann bearbeitend freigeben.

Bei einem Update mit bereits vorhandenen Konten bleiben die bisherigen Konto-IDs und damit Besitz und Freigaben erhalten. Für den Umstieg eines aktiven bisherigen Kontos setzt ein Admin über **Zugänge** oder den CLI-Befehl `password-link` einmalig den neuen lokalen Benutzernamen und händigt den Link aus. Der Instanzadmin kann den ersten solchen Link per CLI für sein vorhandenes Konto erzeugen.

Für lokale Entwicklung werden PHP 8.5 mit Argon2id und die Erweiterungen `curl`, `gd`, `mbstring`, `openssl` und `pdo_sqlite` benötigt.

```sh
php8.5 bin/manage.php migrate
export MOCU_BASE_URL=http://127.0.0.1:8094 MOCU_INSECURE_LOCAL=1
php8.5 bin/manage.php bootstrap-admin admin "MoCuNotes Admin"
php8.5 -S 127.0.0.1:8094 -t public bin/router.php
```

## API und ChatGPT

Unter **API-Zugänge** einen Lesetoken oder einen Schreibtoken erstellen. Der Tokenwert wird einmal angezeigt und gilt 90 Tage. Alle Zugriffe unterliegen den aktuellen Bereichsrechten des Kontos. Per Token ausgeführte Änderungen werden mit Konto, Aktion, Zeit und Ressourcen-ID protokolliert. Über die Oberfläche können Tokens widerrufen werden.

Browser-Schreibzugriffe erfordern `X-CSRF-Token` aus `/api/v1/me` oder vor dem Login aus `/api/v1/auth/csrf`. API-Aufrufe verwenden `Authorization: Bearer …`. Einträge und per Schreibtoken angelegte Bereiche benötigen einen `Idempotency-Key`. Beim Bearbeiten oder Archivieren wird die zuletzt gelesene Version per `If-Match: "VERSION"` übergeben. Konflikte liefern HTTP 412 und erfordern einen neuen Abruf.

Die Einrichtung des privaten ChatGPT-Plugins ist in [connector/README.md](connector/README.md) beschrieben.

## Kalender und Datenpflege

Ganztägige Termine haben ein exklusives Enddatum. Zeitgebundene Termine speichern den UTC-Zeitpunkt und die IANA-Zeitzone. Geburtstage am 29. Februar werden in anderen Jahren am 28. Februar angezeigt.

Der ICS-Import zeigt eine Vorschau und importiert nach Bestätigung Einzeltermine sowie einfache jährliche Geburtstage. Jährliche ganztägige Termine mit einer einfachen Jahresregel werden dabei als Geburtstage behandelt. Terminserien und Ausnahmen außerhalb dieses Umfangs erscheinen als übersprungen. Vorhandene UIDs bleiben erhalten. Für die Vorschau und den Import gilt ein Limit von 1 MiB und 1000 Terminen pro Datei.

Ein konsistentes SQLite-Backup kann während des Betriebs erstellt werden.

```sh
docker compose exec -u www-data app php bin/manage.php backup /data/notes-backup.sqlite
docker compose cp app:/data/notes-backup.sqlite ./notes-backup.sqlite
```

Die Sicherung außerhalb des Server-Volumes aufbewahren. Für eine Wiederherstellungsprobe die Sicherung in ein frisches Volume als `notes.sqlite` kopieren und eine getrennte Instanz starten. Bei einer produktiven Wiederherstellung zuerst den Schreibzugriff stoppen, das aktuelle Volume archivieren und in ein frisches Volume zurücksichern, damit ältere WAL-Dateien nicht mit der Sicherung vermischt werden.

## Tests

```sh
php8.5 tests/integration.php
php8.5 tests/attachments.php
node --test tests/connector.test.mjs
# Separater Loopback-Test mit nginx, PHP-FPM 8.5 und Python 3
python3 tests/proxy.py
```

Der Integrationstest verwendet eine temporäre Datenbank und einen lokalen HTTP-Server. Er prüft REST-API, Berechtigungen, ICS, Kalenderdaten und den MCP-Adapter gegen dieselbe API. Mit `MOCU_PLAYWRIGHT_MODULE=/absoluter/pfad/zu/playwright` prüft er zusätzlich Desktop- und Mobilansicht in Chromium. `MOCU_CHROMIUM` kann auf ein vorhandenes Chromium-Programm zeigen.

## Dateianhänge und Objektspeicher

Notizen, Aufgaben und Termine unterstützen je 10 Dateien bis einschließlich 25 MiB. PHP-GD mit JPEG, PNG, GIF, WebP, BMP und bei verfügbarer GD-Unterstützung AVIF erstellt für Bilder bis 20 Megapixel und maximal 16.000 Pixel pro Seite zwei JPEG-Kopien mit 320 und 1600 Pixeln maximaler Kantenlänge. Die Kopien enthalten keine EXIF-Daten. Weitere Bildformate und größere Bilder können im Browser bei vorhandenem Decoder über das Bildsymbol als Vorschau angezeigt werden. Das Original bleibt zum Download verfügbar. Die Originaldatei bleibt unverändert. Es gibt keinen Virenscanner. Dateien aus unbekannten Quellen vor dem Öffnen prüfen.

Der lokale Standard speichert die Objekte im Verzeichnis `objects` neben der SQLite-Datei außerhalb des Webroots. Für S3 in der Serverumgebung `MOCU_STORAGE_DRIVER=s3` und die Werte aus `.env.example` setzen. Der Adapter nutzt HTTPS, einen regionalen Endpunkt ohne Bucket im Hostnamen, Pfadadressierung und cURL mit AWS SigV4. Einen privaten Bucket mit eigenem Präfix je Instanz verwenden und GET, PUT und DELETE auf dieses Präfix beschränken. Für die nächtliche Bereinigung benötigt der Sicherungsprozess außerdem PHP SimpleXML und die S3-Berechtigung `s3:ListBucket` mit dem auf `<Präfix>/backups/database/` begrenzten `s3:prefix`. Webprozess und Sicherungsbefehl müssen denselben Speicher und dieselbe Datenbank nutzen. Vor einem Speicherwechsel Schreibzugriffe stoppen, den vollständigen Objektbestand mit unveränderten relativen Pfaden kopieren und prüfen. Ein Konfigurationswechsel allein verschiebt keine Dateien.

Die Übertragung erfolgt über HTTPS. Anhänge und Sicherungen liegen ohne zusätzliche Verschlüsselung im Speicher. Die Sicherung enthält alle Konten, Passwort-Hashes und Bereiche. Zugriff auf die S3-Schlüssel beschränken und eine unabhängige Kopie von Datenbank und Objekten außerhalb des Buckets aufbewahren.

Die API nimmt pro Datei einen binären PUT auf `/areas/{area_id}/uploads` mit URL-kodiertem `X-File-Name` und Content-Type `application/octet-stream` entgegen. Am Reverse-Proxy dafür 26 MiB zulassen. PHP liest direkt aus dem Eingabestrom. Die Grenzen für multipart-Formulare bleiben unverändert. Beim POST oder PATCH des Eintrags die gewünschten IDs unter `attachment_ids` übergeben. Auslassen beim PATCH erhält die Anhänge. Eine leere Liste entfernt alle. Die Lesepfade für Original, Miniatur und Analysebild stehen in OpenAPI. Die Bereichsrechte gelten auch für Dateien.

### Nächtliche Sicherung und Wiederherstellung

Auf einem Host mit Zeitzone Europe/Vienna täglich um 03:00 über Cron ausführen. Für Compose im Projektverzeichnis beispielsweise folgenden Eintrag mit angepasstem Pfad verwenden.

```cron
0 3 * * * cd /pfad/zu/MoCuNotes && docker compose exec -T -u www-data app php bin/manage.php nightly
```

Der Befehl erzeugt eine geprüfte SQLite-Kopie, lädt sie hoch, verifiziert den Inhalt durch erneutes Lesen und gibt den Objektschlüssel aus. Unter **Zugänge** steht der letzte erfolgreiche Sicherungszeitpunkt. Fehler erscheinen auf stderr. Cron-Ausgabe überwachen. Nach jeder erfolgreichen Sicherung gleicht der Job den Katalog mit dem lokalen Sicherungsverzeichnis oder dem S3-Präfix ab. So erfasst er auch nach einem Restore neuere Sicherungen und bei einem Abbruch bereits hochgeladene Sicherungsdateien. Sicherungen und abgehängte Dateien werden nach 30 Tagen entfernt. Nicht zugeordnete Uploads werden nach 24 Stunden gesperrt und ab dann weitere 30 Tage aufbewahrt, damit neuere Sicherungen nach einem Restore lesbar bleiben. Archivierte Einträge behalten ihre Dateien. Bei Bucket-Versionierung können frühere Objektversionen weiter gespeichert sein.

Für eine Wiederherstellungsprobe den vollständigen Objektschlüssel aus der Ausgabe oder dem Verzeichnis `backups/database/` einsetzen.

```sh
docker compose exec -T -u www-data app php bin/manage.php restore "$OBJEKTSCHLUESSEL" /data/probe.sqlite
```

Der Befehl prüft die Prüfsumme, die Datenbankintegrität sowie die Verfügbarkeit verknüpfter Dateien und die Prüfsummen der Originale. Er schreibt ausschließlich in eine neue Zieldatei. In dieser Kopie bleiben entfernte Anhänge ausgeblendet. Ihre 30-tägige Schutzfrist beginnt beim ersten erfolgreichen `nightly` mit der wiederhergestellten Datenbank neu. So bleiben Dateien für neuere Sicherungen verfügbar, auch wenn zwischenzeitlich mehrmals ein älterer Stand aktiviert wurde.

Für die Wiederherstellung mit dem bestehenden Objektspeicher immer `restore` verwenden. Eine direkt kopierte SQLite-Datei enthält noch die alten Löschfristen. Die Sicherungen enthalten Verweise auf Objekte. Ein Verlust des Buckets erfordert eine unabhängige Kopie. Vor Aktivierung einer Wiederherstellung Schreibzugriffe und Sicherungsjobs stoppen, den aktuellen Stand sichern und die wiederhergestellten Berechtigungen und API-Tokens prüfen. Eine Testinstanz nur mit separater Objektkopie betreiben.
