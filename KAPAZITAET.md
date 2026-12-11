# Wie viele Konten schafft der Server? (Messung 11.12.2026)

Gemessen mit `scripts/loadtest.ts` (nur Simulation, eigene Datenbank). Je Konto und Tag ein voller Lauf mit hohen Werten (30–40 Besuche, 20–25 Einladungen, je 15 Nachrichten), dazu Abgleich der Vernetzungen.

| Messwert | 20 Konten nacheinander | 200 Konten gleichzeitig |
|---|---|---|
| Aktionen je Konto und Tag | 81 | 88 |
| CPU-Zeit Worker je Konto und Tag | 0,1 s | 0,1 s |
| Datenbank-Transaktionen je Konto und Tag | 514 | 602 |
| Speicher Worker (Spitze) | 141 MB | 228 MB |
| Datenbank-Wachstum | ca. 60 KB je Konto und Tag | |

Dazu im Betrieb: Web-App ca. 190 MB, Postgres ca. 150 bis 250 MB, Caddy ca. 40 MB, System und Docker ca. 400 MB. Grundlast also gut 1 GB.

## Ergebnis
- Rechenleistung ist kein Engpass: 100 Konten brauchen etwa 10 Sekunden CPU am Tag. Die Läufe warten fast nur (zufällige Pausen von 45 bis 150 Sekunden), wartende Läufe kosten keinen Rechenaufwand und blockieren sich nicht gegenseitig.
- Speicher: Bei 200 gleichzeitig laufenden Konten bleibt der Worker unter 250 MB.
- Festplatte: ca. 22 MB je Konto und Jahr (vor allem Protokoll). 100 Konten = gut 2 GB im Jahr. Später Protokolle nach 12 Monaten löschen.
- Behoben: Der Zeitplaner ging die Konten bisher streng nacheinander durch. Ein hängender Unipile-Aufruf (bis 60 s) hätte alle anderen Konten verzögert. Jetzt 5 Konten parallel.

| Server (Hetzner, netto) | Kerne / RAM / SSD | Empfehlung |
|---|---|---|
| CX23, 5,99 € | 2 / 4 GB / 40 GB | bis ca. 100 Konten (technisch über 200) |
| CPX12, 9,49 € | 1 / 2 GB / 40 GB | bis ca. 30 Konten, knapper Speicher, teurer als CX23. Nicht empfohlen. |
| CX33, 8,99 € | 4 / 8 GB / 80 GB | 100 bis ca. 300 Konten |
| CX43, 16,49 € | 8 / 16 GB / 160 GB | über 300 Konten |

Ab etwa 100 Konten sind nicht Server, sondern Betrieb und Unipile die Grenze: ein einzelner Worker als einziger Ablauf, Überwachung, Support für Kunden. Dann zusätzlich Überwachung (z. B. Uptime-Prüfung auf `/api/health`) und Sicherung außerhalb des Servers.

Annahme: Die Unipile-Limits gelten je LinkedIn-Konto, nicht je Server. Mehr Konten erhöhen also nicht das Sperrrisiko der anderen.
