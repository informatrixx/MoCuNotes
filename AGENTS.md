# Arbeitsregeln für MoCuNotes

## Entwicklung und Browserabnahme

1. Entwickle lokal im MoCuNotes-Arbeitsverzeichnis. Nutze pro Arbeitsstand die kurzen, gezielten Prüfungen, die für einen brauchbaren Teststand nötig sind.
2. Stelle Frontend-Änderungen für den Browsertest auf der [MoCuNotes-Sandbox](https://sandbox.road.mocu.at/codex/MoCuNotes/) bereit. Prüfe, welche Version die Sandbox tatsächlich ausliefert, und nenne dem Nutzer die Test-URL.
3. Der Nutzer testet im Browser. Arbeite Rückmeldungen lokal ein und stelle den nächsten Teststand wieder in der Sandbox bereit. Die ausdrückliche Bestätigung durch den Nutzer schließt diese Schleife ab.
4. Gleiche die bestätigte Fassung erst auf ausdrücklichen Auftrag mit GitHub ab und führe dann die vollständigen Tests und freigegebenen Actions aus. Prüfe die Ergebnisse vor einem freigegebenen Rollout. Veröffentliche ein Release oder Pre-Release im ausdrücklich beauftragten Umfang.

## GitHub und Freigaben

- GitHub-Abgleich, Pushes, Pull Requests und GitHub Actions erfordern eine ausdrückliche Freigabe. Die bestehende CI startet bei Pushes und Pull Requests automatisch. Beziehe den dadurch ausgelösten CI-Lauf in die Freigabe ein.
- Produktive Deployments erfordern eine ausdrückliche Freigabe. Das gilt auch für die Veröffentlichung eines produktiven Connectors.
- SSH-Zugriff auf andere Rechner erfordert vorab eine ausdrückliche Freigabe für Ziel, Zweck und Umfang. Diese Regel gilt auch bei Deployments.
- Zugriff auf andere Projekte erfordert eine ausdrückliche Aufforderung. Das gilt für Lesen, Suchen, Schreiben, Testen und die Nutzung projektspezifischer Werkzeuge oder Abhängigkeiten.
- Stelle Rückfragen ohne selbst gesetzte Antwortfrist. Lass davon abhängige Schritte offen, bis der Nutzer antwortet. Beendet die Oberfläche eine Rückfrage technisch, bleibt sie im Chat offen. Eine Freigabe erfordert eine ausdrückliche Antwort.

## Eigenentwicklung und Daten

- Halte MoCuNotes mit PHP, SQLite und Vanilla HTML, CSS und JavaScript selbsthostbar. Bevorzuge eigenen Code, vorhandenen Projektcode und Standardfunktionen. Stimme neue Laufzeitabhängigkeiten und externe Dienste vorher ab.
- Verwende für Tests separate Testdaten. Halte Zugangsdaten und produktive Daten vertraulich und aus Git, Testdaten sowie Ausgaben heraus. Erstelle und prüfe vor produktiven Datenbankmigrationen eine konsistente Sicherung.
- Nenne im Abschluss den tatsächlichen Stand der Arbeit, die Ziel-URL einer Bereitstellung, die durchgeführten Tests und offene Prüfungen.
