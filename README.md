# Französisch · Mein Wörterbuch

Ein Übersetzer, der jedes nachgeschlagene Wort automatisch in einem eigenen
Wörterbuch sammelt. Läuft komplett im Browser — auf dem Mac und als App auf dem
Handy. Keine Anmeldung, kein Server, keine Fremdbibliotheken.

## Was drin ist

* **Übersetzen** DE↔FR über die [MyMemory-API](https://mymemory.translated.net)
  (ohne Schlüssel), mit Alternativvorschlägen zum Antippen.
* **Automatisches Speichern** — jede Eingabe landet im Wörterbuch, inklusive
  Zähler, wie oft du sie nachgeschlagen hast.
* **Wörterbuchdaten** von [Wiktionary](https://de.wiktionary.org): Genus, Plural,
  Lautschrift, Bedeutungen, Beispielsätze.
* **Üben** nach Leitner-System, fünf Fächer, Wiederholung nach 2, 5, 12, 30 Tagen.
* **Export** als CSV, als Anki-Datei und als vollständiges JSON-Backup. Import
  von CSV und JSON.

Die Daten liegen in der IndexedDB des jeweiligen Geräts. Nichts wird übertragen,
nichts liegt auf einem fremden Server — und genau deshalb ist der Export deine
einzige Sicherung.

## Lokal ausprobieren

```
python3 serve.py          # http://127.0.0.1:8765
python3 serve.py --lan    # zusätzlich für Geräte im gleichen WLAN
```

Nur Python 3, keine Installation nötig.

## Auf GitHub Pages veröffentlichen

```
gh repo create franzoesisch-woerterbuch --public --source=. --push
gh api -X POST repos/:owner/franzoesisch-woerterbuch/pages \
  -f 'source[branch]=main' -f 'source[path]=/'
```

Nach ein paar Minuten liegt die App unter
`https://<dein-name>.github.io/franzoesisch-woerterbuch/`.

## Aufs Handy

1. Die Pages-Adresse im Handy-Browser öffnen.
2. **iPhone:** Teilen-Symbol → „Zum Home-Bildschirm“.
   **Android:** Menü → „App installieren“.
3. Das Icon startet die App im eigenen Fenster, ohne Browserleiste.

Wichtig für iOS: Daten von Seiten, die nur in Safari-Tabs geöffnet werden, räumt
das System nach etwa sieben Tagen ohne Nutzung weg. Für Apps auf dem
Home-Bildschirm gilt diese Regel laut Apple nicht — dokumentiert ist das aber
nicht, also exportiere gelegentlich über „Daten → CSV exportieren“.

## Grenzen

* Maschinelle Übersetzung einzelner Wörter ohne Kontext liegt regelmäßig daneben
  (`ausgerechnet` → `calculé`). Jeder Eintrag ist deshalb bearbeitbar.
* MyMemory erlaubt rund 5.000 Wörter pro Tag, mit hinterlegter E-Mail-Adresse
  etwa 50.000. Die Adresse bleibt im Gerät und steht nicht im Quelltext.
* Französische Substantive werden automatisch kleingeschrieben, wenn es das Wort
  klein im französischen Wiktionary gibt — MyMemory übernimmt sonst einfach die
  Großschreibung des deutschen Worts. Eigennamen wie `Allemagne` bleiben deshalb
  erhalten, `Paris` dagegen nicht, weil `paris` (Wetten) ebenfalls existiert.
  Jeder Eintrag ist bearbeitbar.
* Die Wiktionary-Auswertung ist eine Textanalyse des Artikels — bei gängigen
  Wörtern gut, bei Fachbegriffen lückenhaft.
* Beugungsformen werden nicht auf die Grundform zurückgeführt: `suis` und `être`
  sind zwei Einträge. Zusammenführen geht von Hand.
* Neue Übersetzungen brauchen Internet. Das vorhandene Wörterbuch funktioniert
  offline.

## Herkunft der Daten

Übersetzungen von MyMemory, Wörterbuchangaben aus dem deutschen Wiktionary
(CC BY-SA 4.0). Wer die exportierten Daten weitergibt, nennt die Quelle.
