# ClipAIble

Webartikel als PDF, EPUB, FB2, Markdown oder Audio speichern.

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## Verwendung

1. Einen Artikel, ein unterstütztes Video oder eine PDF-Datei öffnen.
2. In der Chrome-Symbolleiste auf ClipAIble klicken.
   Lesen Sie beim ersten Öffnen den Hinweis zur Datenverarbeitung und wählen Sie **Zustimmen und fortfahren**.
3. Wählen Sie ein Format. Für Webartikel ohne API-Schlüssel wählen Sie unter **Einstellungen** die Optionen **Automatisch (ohne KI)** und **Auto (Original)**.
4. Auf **Speichern** klicken.

Das Speichern einer Auswahl, das Kopieren von Markdown und das Erstellen einer EPUB-Datei aus mehreren Tabs sind ab Version 3.4.0 verfügbar. Die Version steht unten im Erweiterungsfenster.

Klicken Sie mit der rechten Maustaste auf die Seite und öffnen Sie **ClipAIble: Seite**. Für einen Auszug markieren Sie den Text und öffnen per Rechtsklick **ClipAIble: Markierter Text**. Beide Menüs bieten Dateiformate sowie **Markdown kopieren** und **Für Obsidian kopieren**. Letzteres ergänzt die verfügbaren Angaben zu Autor, Datum und Quelle.

Wählen Sie mit Strg (Command auf dem Mac) mehrere Artikel-Tabs im selben Fenster aus. Klicken Sie im Artikel mit der rechten Maustaste und wählen Sie **ClipAIble: Seite** → **Ausgewählte Tabs als ein EPUB speichern (ohne KI)**. Jeder Artikel wird in der Reihenfolge der Tabs als Kapitel in seiner Originalsprache gespeichert.

Mit `Ctrl+Shift+S` (macOS: `Command+Shift+S`) speichern Sie die Seite im zuletzt gewählten Format. Unter **Einstellungen** können Sie **Ohne Rückfrage im Downloadordner speichern** aktivieren.

Für lokale PDFs den Dateizugriff in den Chrome-Erweiterungseinstellungen erlauben oder bei Aufforderung die passende Datei auswählen. Das Popup geöffnet lassen, wenn eine Dateiauswahl erforderlich ist.

Bei Webartikeln verwendet **Automatisch** lokale Heuristiken und vorhandene zwischengespeicherte Selektoren. **AI Selector** lässt einen KI-Dienst CSS-Selektoren bestimmen und extrahiert anschließend die entsprechenden Seiteninhalte. **AI Extract** lässt den Dienst die Inhalte strukturieren. Bei PDFs liest Automatisch die Textebene; die KI-Modi verarbeiten gerenderte Seiten. Mit **OCR (Tesseract)** lässt sich der Text aller PDF-Seiten lokal erkennen.

Öffnen Sie bei einem Scan das PDF in Chrome und wählen Sie unter **Einstellungen → Extraktionsmodus** die Option **OCR (Tesseract)**. Stellen Sie direkt darunter unter **Ausgangssprache** die Sprache der Vorlage ein. Die **Zielsprache** bestimmt die Sprache einer optionalen Übersetzung nach der Texterkennung.

Für den Export von YouTube- und Vimeo-Videos sind Untertitel und ein API-Schlüssel des für Artikel ausgewählten KI-Anbieters erforderlich. Das gilt auch im Modus **Automatisch**.

In den Einstellungen finden Sie Text- und Bildübersetzung, Dokumentstile und ein Inhaltsverzeichnis. Im Popup lassen sich eine Zusammenfassung oder Kernaussagen erzeugen. Für die Audioausgabe stehen ein eingerichteter TTS-Dienst sowie die lokale Sprachausgabe mit Piper oder Supertonic nach dem Download des Modells zur Verfügung. Piper wählt mit **Automatisch (Artikelsprache)** eine passende Stimme und lädt sie bei Bedarf herunter.

Um einen gespeicherten API-Schlüssel ab Version 3.4.2 zu entfernen, wählen Sie oben den Anbieter aus, leeren Sie das Schlüsselfeld und klicken Sie auf **Schlüssel speichern**.

Fügen Sie die API-Schlüssel für die gewählten KI- und TTS-Funktionen hinzu. Einstellungen und eigene Prompts lassen sich als JSON sichern. Statistik, Verlauf und Selektor-Cache können Sie zusätzlich aufnehmen. API-Schlüssel sind von der Sicherung ausgeschlossen. Beim Import können Sie fehlende Verlaufseinträge und Regeln für neue Websites hinzufügen oder die ausgewählten Datenbereiche ersetzen. Siehe [Einstellungen sichern](guide.md#export-and-restore-settings).

## Entwicklung

Installation, Build und Tests sind in der [englischen Hauptanleitung](guide.md#development) beschrieben.

[Berechtigungen](../PERMISSIONS.md) · [Datenschutz](../PRIVACY.md) · [Technischer Überblick](technical-overview.md)
