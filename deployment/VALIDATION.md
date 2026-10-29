# Validierung

Gepruefter Stand: Immich v3.3.5 mit Bibliotheksfilter, 28.10.2026.

Erfolgreich:

- Server-Produktionsbuild (`nest build`).
- Web-Produktionsbuild (`vite build`, statische Ausgabe).
- TypeScript-Pruefungen fuer Server und Web.
- Svelte-Pruefung: 0 Fehler, 0 Warnungen.
- Server-Tests von Timeline, View, Map, Search und Album: 111 Tests.
- Web-Tests von TimelineManager, Filtermenue, gemeinsamem Filter und Ordnercache: 56 Tests.
- Integrationstests der TimelineService mit eigener temporaerer PostgreSQL-
  Datenbank: 14 Tests, einschliesslich Ausschluss zweier Bibliotheken,
  unveraendert sichtbarer Uploads und ausgeschlossener fremder Fotos.
- Import der angepassten Controller und Repositorys im fertigen Laufzeitimage.
- Syntaxpruefung der Installations- und Rueckrollskripte.
- Revision 2: Browsertest reproduziert den Fehler der unsichtbaren Fotozeitleiste
  in Revision 1. Nach der Korrektur zeigt derselbe Test sichtbare Fotos, korrekte
  Filterabfragen beim Umschalten und sichtbare Fotos nach dem Neuladen mit
  gespeicherter Auswahl. Ursache war das verspaetete Einbinden der Timeline,
  wodurch deren Navigationsinitialisierung nicht rechtzeitig ausgefuehrt wurde.
- Revision 3: Ausblenden der internen Immich-Bibliothek separat und in Kombination
  mit externen Bibliotheken in der Testdatenbank geprueft. Browsertest bestaetigt
  weissen Hintergrund, gespeicherten Upload-Filter nach Neuladen, sichtbare Fotos
  und Schliessen beim Verlassen des Menues mit der Maus.
- Revision 4: 9 Browsertests fuer Fotos, Erkunden, Karte, Favoriten, Alben,
  Papierkorb, Ordner und Albumdetailansicht, inklusive gespeicherter Auswahl
  beim Seitenwechsel und Schutz scheinbar leerer Alben vor automatischer
  Bereinigung. Integrationstests pruefen Kartenpunkte, Albumkarten, Ordner,
  Erkunden-Vorschauen, Personen und unveraenderte gespeicherte Albuminhalte.

Die Tests haben keine Verbindung zur produktiven Foto-Datenbank verwendet.

Die Web-ESLint-Regel `tscompat/tscompat` stuerzt im vorhandenen Plugin mit
`Cannot read properties of undefined (reading 'Class')` ab. Fuer den gezielten
Lintlauf wurde nur diese Regel per Kommandozeilenoption deaktiviert. Die
Projektkonfiguration wurde nicht geaendert. Die uebrigen Regeln wurden geprueft.

Die Pruefung auf der produktiven Synology und die visuelle Kontrolle in der
angemeldeten Fotooberflaeche stehen bis zur administrativen Installation aus.

## Revision 5, 29.10.2026

- Albumcover: gewaehltes sichtbares Cover bleibt erhalten; ausgeschlossenes Cover
  erhaelt eine temporaere Vorschau aus sichtbaren Fotos. Datenbankwert unveraendert.
- Personenuebersicht und Personendetails, Ortsuebersicht und Orts-Suchergebnisse,
  Erinnerungen sowie Kuerzlich hinzugefuegt verwenden die gemeinsame Auswahl.
- Orte vor Auswahl der Repraesentativbilder gefiltert; Suchergebnisse vor Pagination.
- Erinnerungen: gefilterte Inhalte und Statistik, Cachewechsel beim Umschalten;
  Entfernen eines sichtbaren Fotos loescht bei aktivem Filter nicht die ganze Erinnerung.
- Server: 113 Unit-Tests sowie Datenbankintegrationstest mit Albumcovern, Orten,
  Suchresultaten und Erinnerungen. Web: 6 Filter-Tests.
- TypeScript, Svelte (0 Fehler/0 Warnungen), ESLint und Produktionsbuilds bestanden.
- 15 unterschiedliche Browserpruefungen: 14 im Gesamtlauf und der abschliessende
  Erinnerungstest separat nach Korrektur seines Textselektors. Personendetails
  einschliesslich im Fenster bedienbarer Auswahl und Erinnerungen mit Aus-/Einblenden.
- Testdatenbank ist getrennt von produktiven Fotos.
