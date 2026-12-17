# Privater ChatGPT-Adapter

Der Adapter läuft als privater ChatGPT Site Worker. Die eigentliche WebApp und SQLite-Datenbank laufen auf dem Selfhosting-Server. Der Worker hält weder Notizen noch Kalenderdaten in einem eigenen Datenspeicher.

## Installation

1. Eine **private, nur für den Eigentümer sichtbare** ChatGPT Site verwenden. In deren Checkout `connector/hosting.example.json` als `.openai/hosting.json` mit der Projekt-ID der Site übernehmen.
2. `worker.mjs` als `dist/server/index.js` bereitstellen. Die gleiche `.openai/hosting.json` unter `dist/.openai/hosting.json` in das Worker-Artefakt aufnehmen. Die Site privat veröffentlichen. Die Capability `mcp` erzeugt das zugehörige Plugin.
3. Die veröffentlichte private Site im Browser öffnen und die angezeigte Site-ID als Worker-Secret `MOCU_SITE_OWNER` hinterlegen. In MoCuNotes einen beschreibbaren API-Token erzeugen und als Worker-Secret `MOCU_API_TOKEN` setzen. Der Adapter akzeptiert Tool-Aufrufe nur für diese Site-Identität. Secrets gehören weder in den Quellcode noch in das Deployment-Archiv.
4. In ChatGPT unter **Plugins → Persönlich** das Plugin installieren. Zur Abnahme in einem Testbereich eine Notiz erstellen lassen, sie suchen, ihren Titel ändern und das Ergebnis in MoCuNotes überprüfen.

Der Zielserver ist in `worker.mjs` auf `https://notes.mocu.at` festgelegt. Für eine andere Installation diese feste HTTPS-Origin vor dem Build anpassen. Parameter eines Tools können das Upstream-Ziel nicht ändern.

Planbare Änderungen wie Anlegen, Bearbeiten oder Archivieren laufen innerhalb der aktuellen Mitgliedschaften des Token-Kontos. Werden dessen Schreibrechte entzogen oder wird der Token in MoCuNotes widerrufen, blockiert die API weitere Änderungen. API-Tokens werden in MoCuNotes erneuert. Der private Sites-Adapter verwendet das lokale Konto des Token-Inhabers.

## Bildanalyse

`list_attachments` liefert die Metadaten eines Eintrags. `get_attachment_image` ruft mit Bereichs-, Eintrags- und Anhangs-ID gezielt eine JPEG-Kopie bis 1600 Pixel ab und liefert einen MCP-Bildblock. Der Adapter erhält keine S3-Schlüssel. Bildinhalte und Dateinamen sind als Daten zu behandeln. Für die Abnahme nach einer separat freigegebenen Veröffentlichung ein Testbild in der Web-App anhängen, seine ID auflisten und den Bildinhalt in ChatGPT prüfen.
