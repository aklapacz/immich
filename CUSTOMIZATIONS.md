# Immich: Bibliotheksfilter und Zugriffsverwaltung

Dieser Fork enthaelt individuelle Anpassungen auf Basis von **Immich v3.3.5**
(Upstream-Commit `8303cb117e197c700332b33b61b45314c9cc5bb4`).

Entwicklungszweig: `custom/library-access`.
Versionsmarkierung: `v3.3.5-library-access.3`.

## Funktionen

- Fotostapel in Alben mit sicherem Ersatz-Hauptfoto und Aktionen zum Stapeln/Aufloesen eigener Fotos.

- Benutzerbezogener Bibliotheksfilter in Fotoansichten und deren Unterseiten.
- Administratoren verwalten die Zugriffsfreigaben externer Bibliotheken.
- Ohne Freigabe bleiben externe Fotos auch ueber Partnerschaften und geteilte
  Alben unsichtbar. Der Bibliotheksbesitzer behaelt Zugriff.
- Alben mit mindestens einem berechtigten Foto erscheinen automatisch lesbar;
  Inhalte, Anzahl und Cover beachten die Fotozugriffe.

Bedienung und Installation: [deployment/library-access/README.md](deployment/library-access/README.md).
Bereits durchgefuehrte Pruefungen: [deployment/library-access/VALIDATION.md](deployment/library-access/VALIDATION.md).

## Erstellen

Im Repository mit Docker ausfuehren:

```sh
docker build -f Dockerfile.library-filter -t immich-local/immich-server:v3.3.5-library-access.3 .
```

Das Repository enthaelt Quellcode, Tests und Installationsskripte. Das
Installationsskript benoetigt zusaetzlich das separat erstellte Image-Archiv
und dessen Pruefsumme. Produktionsdaten und Installationssicherungen gehoeren
nicht in Git.

## Neue Immich-Version uebernehmen

1. Produktionsdatenbank und Konfiguration sichern.
2. Neue Upstream-Version abrufen und einen separaten Upgrade-Zweig anlegen.
3. Anpassungen uebernehmen und Konflikte sowie geaenderte Schnittstellen pruefen.
4. Basis-Images und Versionspruefungen der Installationsskripte anpassen.
5. Builds und Tests einschliesslich Zugriffspruefungen in einer getrennten
   Testinstallation ausfuehren; anschliessend neues Image und neue Versionsmarkierung erstellen.
6. Erst nach erfolgreicher Pruefung auf der produktiven Installation aktivieren.

Ein Fork garantiert keine automatische Kompatibilitaet mit spaeteren Versionen.
Das offizielle Server-Image enthaelt diese Zugriffsverwaltung nicht.
Die uebernommenen GitHub-Actions sind im Fork deaktiviert; fuer automatisierte
Builds muessen sie zuerst an diesen Fork angepasst werden.
