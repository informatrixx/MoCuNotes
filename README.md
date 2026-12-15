# MoCuNotes

MoCuNotes ist eine selbstgehostete Team-WebApp für Notizen, Checklisten, Aufgaben und Kalender. Sie läuft mit PHP 8.5, SQLite, Vanilla JavaScript und CSS. Die JSON-API ist in [OpenAPI](public/openapi.json) dokumentiert. Ein privates ChatGPT-Sites-Plugin stellt die Funktionen als MCP-Werkzeuge bereit.

## Bereiche und Zugänge

Jedes freigeschaltete Konto kann Bereiche anlegen. Der Eigentümer lädt freigeschaltete Konten zum Lesen oder Bearbeiten ein und kann diese Freigaben ändern. Bearbeitende können Einträge und Kalender anlegen, bearbeiten und archivieren. Der Instanzadmin verwaltet Anmeldungen und erhält Inhaltsrechte über dieselben Bereichsfreigaben wie andere Konten.

Keycloak stellt die Identität bereit. Die Zuordnung in MoCuNotes verwendet den OIDC-Issuer und das Subject. Ein neues Konto erscheint nach seiner ersten Keycloak-Anmeldung als ausstehender Zugang. Der Instanzadmin schaltet es unter **Zugänge** frei. Eine Sperre gilt für Browser-Sitzungen und API-Tokens ab dem nächsten Aufruf.

## Selfhosting

Benötigt werden Docker Compose, ein HTTPS-Reverse-Proxy und ein bestehender Keycloak-Realm. Für die geplante Instanz ist `https://notes.mocu.at` vorgesehen.

1. Im vorhandenen Keycloak-Realm einen neuen vertraulichen OpenID-Connect-Client anlegen. Den Standard Flow und PKCE S256 aktivieren. Den Redirect auf exakt `https://notes.mocu.at/auth/callback` begrenzen. Issuer-Angabe im OAuth-Callback und RS256 für ID-Tokens aktiv lassen. Das signierende Realm-Zertifikat muss über die JWKS-Discovery unter `x5c` verfügbar sein.
2. `.env.example` nach `.env` kopieren. Die Datei nur für das Betriebskonto lesbar machen. Client-Secret eintragen und `MOCU_BOOTSTRAP_ADMIN_SUB` auf das exakte Subject des ersten Administrators setzen. Das erste Login mit diesem Subject legt den aktiven Admin an. Die weitere Zugangsverwaltung liegt in MoCuNotes.
3. `docker compose up -d --build` starten. Der App-Container wendet beim Start die SQLite-Migrationen an. Das Volume `notes` enthält die Daten. Der Webcontainer bindet ausschließlich an Loopback.
4. Den HTTPS-Reverse-Proxy an den konfigurierten Loopback-Port weiterleiten. `Host`, `Authorization`, Cookies und Antworten unverändert weiterreichen. OAuth-Callback-Querystrings aus Zugriffslogs heraushalten. Die Beispieleinstellungen verwenden Port `8094`.
5. `GET /healthz` prüfen, einen Keycloak-Login durchführen und ein zweites Testkonto in einem Bereich zunächst als lesend und dann als bearbeitend freigeben. Vor und nach Änderungen am Keycloak-Client die Discovery und den Login des bestehenden Projekts prüfen.

Für lokale Entwicklung sind PHP 8.5 und die Erweiterungen `curl`, `mbstring`, `openssl` und `pdo_sqlite` ausreichend.

```sh
php8.5 bin/manage.php migrate
MOCU_INSECURE_LOCAL=1 php8.5 -S 127.0.0.1:8094 -t public bin/router.php
```

Der lokale Prozess braucht dieselben OIDC-Umgebungsvariablen für einen echten Keycloak-Login. Dafür eine vertrauenswürdige HTTPS-Entwicklungsadresse mit eigener erlaubter Callback-URL verwenden. Die Test-Suite verwendet isolierte Sitzungen und braucht keinen Keycloak-Zugang.

## API und ChatGPT

Unter **API-Zugänge** einen Lesetoken oder einen Schreibtoken erstellen. Der Tokenwert wird einmal angezeigt und gilt 90 Tage. Alle Zugriffe unterliegen den aktuellen Bereichsrechten des Kontos. Per Token ausgeführte Änderungen werden mit Konto, Aktion, Zeit und Ressourcen-ID protokolliert. Über die Oberfläche können Tokens widerrufen werden.

Browser-Schreibzugriffe erfordern `X-CSRF-Token` aus `/api/v1/me`. API-Aufrufe verwenden `Authorization: Bearer …`. Einträge werden mit einem `Idempotency-Key` angelegt. Beim Bearbeiten oder Archivieren wird die zuletzt gelesene Version per `If-Match: "VERSION"` übergeben. Konflikte liefern HTTP 412 und erfordern einen neuen Abruf.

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
node --test tests/connector.test.mjs
```

Der Integrationstest verwendet eine temporäre Datenbank und einen lokalen HTTP-Server. Er prüft REST-API, Berechtigungen, ICS, Kalenderdaten und den MCP-Adapter gegen dieselbe API. Mit `MOCU_PLAYWRIGHT_MODULE=/absoluter/pfad/zu/playwright` prüft er zusätzlich Desktop- und Mobilansicht in Chromium. `MOCU_CHROMIUM` kann auf ein vorhandenes Chromium-Programm zeigen.
