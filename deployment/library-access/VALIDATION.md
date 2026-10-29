# Validierung: Bibliothekszugriffe, 29.10.2026

## Erfolgreiche Pruefungen

- Server- und Web-Produktionsbuild, Server- und Web-TypeScript, Svelte: 0 Fehler/0 Warnungen.
- ESLint der geaenderten Server- und Webquellen. Beim Web-Lint wurde nur die bereits
  defekte Regel tscompat/tscompat per Kommandozeile deaktiviert; Projektkonfiguration unveraendert.
- 388 Server-Unit-Tests fuer Timeline, Alben, Bibliotheken, Personen, Medien, Suche
  und den neuen Anfrage-Interceptor; weitere 122 Tests fuer Authentifizierung und Freigabelinks.
- 8 Web-Tests einschliesslich Besitzer-Checkbox, Speichern expliziter Freigaben,
  Fehleranzeige und bestehendem Bibliotheksfilter.
- 19 Datenbanktests von Timeline und Bibliotheksfilter/-zugriff. Die neuen ACL-Faelle
  pruefen Standardverweigerung, Besitzer, aktive Benutzer, atomare Aenderungen,
  Partnerschaft, geteiltes Album, direkte Lesepruefungen, Synchronisierung,
  Personenbild, Entzug, fehlende Schreibrechte und parallele Benutzeranfragen.
- Datenbankschema der neuen Tabelle stimmt mit dem App-Schema ueberein.
- 16 Browser-Tests, einschliesslich Administration einer fremden Bibliothek:
  Besitzer bleibt gesperrt; Leser wird freigeschaltet und wieder entfernt.
- Start des finalen Images in einer getrennten Testinstallation mit eigener
  PostgreSQL-Datenbank und eigenem Redis: healthy, keine Schemaabweichung.
- HTTP-End-to-End-Pruefung mit echten Sitzungen und einer synthetischen PNG-Datei:
  * Admin kann alle Bibliotheksfreigaben verwalten.
  * Nicht-Admin-Besitzer und Leser erhalten fuer die Verwaltung HTTP 403; ohne Anmeldung HTTP 401.
  * Adminrolle allein ermoeglicht keinen fremden Fotozugriff.
  * Vor Freigabe keine Foto-Details und kein Originaldownload, auch mit Partnerschaft/geteiltem Album.
  * Nach Freigabe Details, Zeitleiste, Bibliotheksauswahl und echter PNG-Download erfolgreich.
  * Keine zusaetzlichen Schreibrechte; externe Dateien werden ohne langfristige Cachefreigabe geliefert.
  * Oeffentlicher Link liefert kein externes Foto aus.
  * Nach Entzug erneute Details und Downloads gesperrt; Besitzer bleibt berechtigt.

## Grenzen der Pruefung

Alle schreibenden Tests liefen gegen getrennte temporaere Datenbanken und
kuenstliche Benutzer/Dateien. Keine produktiven Foto-Datensaetze wurden veraendert.
Die Aktivierung und Kontrolle auf der produktiven Synology stehen noch aus.

Das Skript http-smoke.py dokumentiert den isolierten HTTP-Test. Es setzt die lokalen
Testcontainer immich-acl-smoke-server/db voraus und darf nur in einer leeren
Testinstallation verwendet werden. Testadresse: 127.0.0.1:2301.

## Revision 2: automatische Alben und Bibliotheksauswahl

- 170 Server-Unit-Tests fuer Album-, Timeline-, Download- und Bibliotheksdienste.
- 21 Datenbanktests, einschliesslich neuem gemischtem Album ohne Mitgliedschaft:
  ein freigegebenes externes Foto, ein fremder privater Upload und ein Foto aus
  einer nicht freigegebenen Bibliothek. Nur das lesbare Foto erscheint in Details,
  Cover, Anzahl, Zeitleiste, Download und Album-Synchronisierung.
- Automatischer Albumzugriff erlaubt Lesen/Download, aber kein Aendern, Loeschen,
  Hinzufuegen von Fotos oder Weitergeben. Freigabelink-Schluessel werden nicht
  an automatische Betrachter ausgegeben. Keine Album-Mitgliedschaften werden angelegt.
- Nach Entzug des letzten lesbaren Fotos verschwindet das automatische Album.
- Ein geloeschtes Partnerkonto vermittelt keinen automatischen Albumzugriff.
- 7 Web-Tests fuer Auswahl und gemeinsamem Filter, einschliesslich Entfernen einer
  nicht mehr freigegebenen Bibliothek beim Fokuswechsel.
- 17 Browsertests bestanden; Kontrolle von Fotoansichten, Menues, Verwaltung und
  Aktualisierung der Bibliotheksauswahl. Ein Testlauf hatte einen voruebergehenden
  Fehler beim Nachladen einer Test-Browserdatei; der abschliessende Gesamtlauf bestand.
- Erweiterter HTTP-Test gegen das fertige Image mit echten Benutzersitzungen:
  automatische Albumauflistung, Details, sicherer Cover-Ersatz, Fotoanzahl,
  Albumdownload, unveraendert fehlende Schreibrechte, keine sichtbare fremde
  Bibliothek, anschliessender Entzug. Finales Testimage healthy.
- Builds, TypeScript, Svelte und gezieltes ESLint bestanden.
- Keine neue Datenbankmigration gegenueber Revision 1; bestehende Freigaben bleiben erhalten.
