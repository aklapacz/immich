# Bibliotheksfilter fuer Immich v3.3.5

Basis: offizielles Release v3.3.5, Commit `8303cb117e197c700332b33b61b45314c9cc5bb4`.
Lokales Server-Image: `immich-local/immich-server:v3.3.5-library-filter.5`.

## Bedienung

In der Weboberflaeche unter **Fotos, Erkunden, Karte, Favoriten, Alben, Ordnern
und Papierkorb** sowie **Personen, Orte, Erinnerungen und Kuerzlich hinzugefuegt** erscheint **Bibliotheken**. Der Filter ist auch innerhalb
eines Albums verfuegbar.
Die angehakten externen Bibliotheken werden angezeigt. Die Aenderung wirkt sofort
auf Monatszahlen, Nachladen und neue Fotos in dieser Zeitleiste.
Der Eintrag **Immich-Bibliothek** steuert direkt in Immich hochgeladene Fotos und
Videos (einschliesslich in der Zeitleiste freigegebener Partner-Uploads).
Die weisse Auswahlflaeche schliesst sich, wenn die Maus sie verlaesst.
Die Auswahl wird pro angemeldetem Benutzer in diesem
Browser gespeichert. Nicht mehr vorhandene Bibliotheken werden aus der Auswahl
entfernt; neue Bibliotheken sind standardmaessig eingeblendet.

Aufgelistet werden eigene externe Bibliotheken, die der Partner mit aktivierter
Zeitleistenfreigabe und Bibliotheken aus zugaenglichen geteilten Alben. Der Endpunkt liefert
nur ID, Name und Besitzer-ID, keine Importpfade oder Verwaltungsoptionen.
Die vorhandenen Zugriffskontrollen fuer Fotos werden weiterhin angewendet.

Die gespeicherte Auswahl wird auf allen genannten Seiten gemeinsam verwendet.
Gefiltert werden Zeitleisten samt Monatszahlen und Nachladen, Kartenpunkte samt
Kartenraster und Albumkarten, Albumcover und sichtbare Albumanzahlen sowie
Ordnerbaum und Ordnerinhalte. Erkunden beruecksichtigt Bibliotheken vor der
Auswahl der Orts- und Neuigkeitenvorschauen. Personen mit ausgeblendeter
Repraesentativaufnahme werden nicht als Vorschau angezeigt. Erinnerungen in
Erkunden erhalten nur passende Vorschauassets; die Erinnerungsleiste auf der
Haupt-Fotoseite bleibt bei aktivem Filter ausgeblendet.
Auch die Orts-Suchergebnisse und geoeffnete Personen verwenden die gemeinsame Auswahl.
Die Handy-App hat weiterhin ihre eigene Ansicht.
Ein gewaehltes Albumcover bleibt erhalten, solange es im Filter sichtbar ist. Andernfalls
erscheint das Standardcover aus den verbleibenden Fotos. Die gespeicherte Coverauswahl
wird dabei nicht geaendert. Erinnerungen werden samt Inhalt und Gesamtzahl serverseitig
gefiltert und beim Umschalten neu geladen.

Im Papierkorb werden globale Aktionen fuer alle Inhalte bei aktivem Filter
ausgeblendet; ausgewaehlte sichtbare Fotos koennen weiterhin bearbeitet werden.
Ein durch den Filter scheinbar leeres Album wird niemals automatisch geloescht.
Albumgesamtzahlen fuer interne Bearbeitungsentscheidungen bleiben unveraendert;
lediglich die sichtbaren Vorschauen und Zusammenfassungen werden gefiltert.
Ein Anzeigefilter ist keine Zugriffssperre fuer die ausgeblendeten Fotos.
Fotooriginale, Metadaten und Bibliothekskonfiguration werden nicht veraendert.
Das Paket enthaelt keine neuen Datenbankmigrationen.

## Installation auf der Synology

Das fertige Paket liegt unter `/volume2/docker/immich/work/library-filter-v3.3.5`.
In der vorhandenen administrativen NAS-Sitzung ausfuehren:

```sh
sh /volume2/docker/immich/work/library-filter-v3.3.5/install-library-filter.sh
```

Das Skript prueft Version und Pruefsumme, importiert das Image, sichert `.env` und
Compose-Konfiguration in einem nur fuer root lesbaren Unterordner und ersetzt
gezielt das Image des NAS-Webservers. Datenbank, Redis, Mounts, PC-Worker und
KI-Dienste werden dabei nicht umkonfiguriert. Der NAS-Webserver wird kurz neu
gestartet. Anschliessend die Seite neu laden, gegebenenfalls mit Strg+F5.

## Rueckkehr zur offiziellen Version

```sh
sh /volume2/docker/immich/work/library-filter-v3.3.5/rollback-library-filter.sh
```

Das setzt ausschliesslich das NAS-Server-Image auf die offizielle v3.3.5 zurueck.
Es ist keine Datenbankwiederherstellung notwendig, weil beide Images denselben
Datenbankstand verwenden.

## Spaetere Immich-Updates

Der angepasste Server ist bewusst auf v3.3.5 festgelegt. Vor einem kuenftigen
Upgrade muss dieser Filter auf das neue Release uebertragen und erneut geprueft
werden oder zuerst zur offiziellen Version zurueckgewechselt werden. Eine reine
Aenderung von IMMICH_VERSION in `.env` aktualisiert das angepasste Server-Image
nicht. Den NAS-Server und die PC-Dienste stets gemeinsam beruecksichtigen.

## Quellcode und reproduzierbarer Build

Der vollstaendige Arbeitsstand liegt auf dem PC unter
`C:\TEMP\CopyFotos\immich-filter` sowie in Ubuntu unter
`/opt/immich-library-filter`. Die Aenderungen werden zusaetzlich als Patch
im Installationspaket bereitgestellt. Die Immich-Lizenz (AGPL-3.0) gilt weiter.

```sh
docker build -f Dockerfile.library-filter -t immich-local/immich-server:v3.3.5-library-filter.5 .
```

Das Image verwendet die offizielle v3.3.5 als Laufzeitbasis und ersetzt nur die
gebauten Serverdateien und die Weboberflaeche. Zugangsdaten, Fotos und NAS-
Konfiguration sind kein Bestandteil des Images oder Quellcodepatches.
