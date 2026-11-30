# Externe Bibliotheken: Zugriffsverwaltung, Immich v3.3.5

Image: immich-local/immich-server:v3.3.5-library-access.3
Enthaelt Bibliotheksfilter Revision 5 einschliesslich aller Unterseiten.

## Bedienung

Revision 3 ergaenzt Fotostapel in der Albenansicht. Im Album mehrere eigene
Fotos auswaehlen und im Menue „Stapeln“ verwenden. Einen eigenen Stapel auswaehlen
und „Stapel aufloesen“ verwenden, um ihn wieder zu trennen. Stapel gelten global:
Diese Aenderungen wirken auch in der Fotoansicht und in anderen Alben.

Im Album wird nur ein sichtbarer Vertreter je Stapel angezeigt. Fehlt das globale
Hauptfoto im Album oder wird es ausgeblendet, dient ein sichtbares Foto als Ersatz.
Stapelanzahl und geoeffnete Stapel enthalten nur berechtigte, nicht ausgeblendete
Fotos dieses Albums. Ein einzelnes sichtbares Foto erscheint ohne Stapelsymbol.
Bei der Auswahl eines Albumcovers und beim Hinzufuegen von Fotos bleiben die
Einzelbilder auswaehlbar. Reine Betrachter koennen Stapel lesen, aber nicht aendern.

Als Administrator: Verwaltung > Externe Bibliotheken > Bibliothek oeffnen > Benutzerzugriff.
Alle aktiven Benutzer werden angezeigt. Einziges Recht: Zugriff gewaehren.
Nur Administratoren koennen Freigaben aller Bibliotheken setzen oder entziehen.
Der Besitzer hat immer Zugriff; seine Checkbox bleibt gesperrt. Andere Benutzer
und Administratoren ohne Freigabe haben standardmaessig keinen Fotozugriff.
Aenderungen speichern. Betroffene angemeldete Webbenutzer laden automatisch neu.

Freigaben erlauben Lesen, Anzeigen und Herunterladen. Sie erteilen keine
zusaetzlichen Schreib-, Loesch- oder Verwaltungsrechte. Bestehende eigene Rechte
bleiben erhalten. Partnerschaften, geteilte Alben und direkte Fotolinks umgehen
fehlende Bibliotheksfreigaben nicht. Oeffentliche Links liefern externe Fotos
nicht aus. Interne Immich-Uploads behalten die vorhandenen Freigaberegeln.

Pruefung in Fotoansichten, Suchabfragen, Ordnern, Karten, Erinnerungen,
Albumcovern, Personenbildern, Dateiabrufen, Video- und Synchronisationsabfragen.
Der Bibliotheksfilter listet nur eigene oder explizit freigegebene Bibliotheken.
Sichtbar leere Alben werden nicht automatisch geloescht.

## Installation auf der Synology

In der bestehenden NAS-Root-Sitzung:

```sh
sh /volume2/docker/immich/work/library-access-v3.3.5-stacks/install-library-access.sh
```

Das Skript verifiziert das Image, sichert Konfiguration und die laufende
PostgreSQL-Datenbank, prueft das Sicherungsformat und startet nur den NAS-Server
neu. Eine Migration erstellt die leere Tabelle library_user mit Indizes und
Fremdschluesseln. Bestehende Bibliotheken erhalten keine automatischen Freigaben.
Originalfotos werden nicht veraendert. Die PC-Hintergrunddienste auf v3.3.5
verwenden die unveraenderten bestehenden Tabellen weiter.

```sh
cd /volume2/docker/immich
docker compose ps immich-server
docker compose logs --since=5m --tail=60 immich-server
```

Danach Strg+F5. Administrative Aktivierung auf der Synology steht bei Auslieferung aus.

## Betrieb und Rueckkehr

Die Zugriffspruefung gehoert zum angepassten Server. Ein Wechsel auf ein altes
Filter-Image oder das offizielle Image hebt diese Bibliotheksregeln auf. Das
Installationsskript schaltet deshalb bei Startfehlern nicht automatisch zurueck.
Im Fehlerfall den Server stoppen und Diagnose vor einem Versionswechsel durchfuehren.
Die Datenbanksicherung liegt im geschuetzten install-backup-Unterordner.
Bereits heruntergeladene oder frueher zwischengespeicherte Dateien koennen nicht
nachtraeglich vom Endgeraet entfernt werden. Neue Abrufe werden serverseitig geprueft;
externe Mediendateien erhalten keine langfristige private Browser-Cachefreigabe.

## Quellcode und Tests

Basis v3.3.5, Commit 8303cb117e197c700332b33b61b45314c9cc5bb4.
Vollstaendiger Quellcode und Patch zum offiziellen Release liegen im Paket.
Lizenz: AGPL-3.0. Die Zugriffspruefung ist unabhaengig vom Anzeigefilter.
API-Abfragen erhalten ihre Identitaet ueber einen zentralen HTTP-Interceptor;
Datenbankabfragen pruefen Bibliotheksbesitz oder eine aktive Benutzerfreigabe.
Hintergrundaufgaben laufen ohne Endbenutzer-Kontext. Testdatenbanken sind von
der produktiven Fotodatenbank getrennt. Einzelheiten stehen in VALIDATION.md.

## Revision 2: automatische Albumansicht und aktuelle Bibliotheksauswahl

Alben mit mindestens einem individuell lesbaren Foto erscheinen automatisch in
Alben, auch ohne gesonderte Albumfreigabe. Andere Fotos des Albums bleiben
verborgen. Cover, Fotoanzahl, Zeitleiste, Karte, Synchronisierung und Albumdownload
verwenden dieselbe fotoweise Zugriffspruefung. Daraus entstehen keine neuen
Bearbeitungs-, Loesch- oder Freigaberechte. Nach Entzug des letzten Fotozugriffs
ist ein automatisch sichtbares Album nicht mehr erreichbar.

Die Bibliotheksauswahl enthaelt nur eigene oder explizit freigegebene Bibliotheken.
Sie wird bei einem Benutzerwechsel und bei Rueckkehr ins Browserfenster neu geladen;
veraltete Antworten des vorherigen Benutzers werden verworfen. Die Administration
zeigt weiterhin alle Bibliotheken, um deren Rechte verwalten zu koennen.

## Bibliotheksmigration zwischen Mounts

Der Server versucht zuerst einen Hardlink. Bei EXDEV kann er das Ziel über SMB adressieren, um das ursprüngliche Erstellungsdatum einzustellen. Der SMB-Pfad und der lokale Containerpfad müssen dieselbe Datei bezeichnen. Ein zufälliger Prüfwert in einer temporären Datei überprüft diese Zuordnung. Quelle und Ziel werden per SHA-256 verglichen. Vor der Freigabe werden unter anderem SMB-Erstellungszeit, native Dateizeiten, Eigentümer, Modus und erweiterte Attribute geprüft. Falls Samba ausschließlich einen abweichenden Windows-Zeitstempel speichern kann, bleibt die Quelle erhalten. Die SMB-Zeitauflösung beträgt 100 ns.

Für den NAS-Dienst immich-server die Konfigurationsdatei als nur lesbares Secret einbinden und die Umgebungsvariable IMMICH_MIGRATION_SMB_CONFIG auf ihren Containerpfad setzen, beispielsweise /run/secrets/immich-migration-smb.json. Die Zugangsdaten nur auf der NAS speichern. Beispielinhalt mit Platzhaltern:

```json
{
  "username": "<DSM-Benutzer>",
  "password": "<Passwort>",
  "roots": [
    {
      "mount": "/mnt/fotos-touren",
      "unc": "\\\\FileServer\\Fotos und Filme\\Fotos Touren"
    }
  ]
}
```

Für jedes gewünschte Ziel einen passenden Eintrag verwenden. Für interne Ziele muss auch deren tatsächliche Freigabe zugeordnet werden. Der Container braucht Schreibzugriff auf den Ziel-Mount. Das SMB-Konto braucht dort Lesezugriff und das Recht, Dateiattribute zu schreiben. Mit entbehrlichen Testdateien auf der konkreten DSM-Freigabe prüfen. Bei inkompatiblen Attributen meldet die Migration einen Fehler für die Gruppe.
