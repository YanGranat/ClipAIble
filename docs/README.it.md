# ClipAIble

Salva gli articoli web in PDF, EPUB, FB2, Markdown o audio.

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## Utilizzo

1. Apri un articolo, un video supportato o un PDF.
2. Fai clic su ClipAIble nella barra degli strumenti di Chrome.
   Alla prima apertura, leggi l’informativa sul trattamento dei dati e seleziona **Accetta e continua**.
3. Scegli un formato. Per salvare un articolo senza chiave API, apri **Impostazioni** e seleziona **Automatico (senza IA)** e **Auto (originale)**.
4. Fai clic su **Salva**.

Dalla versione 3.4.0 puoi salvare una selezione, copiare il testo in Markdown e riunire più schede in un EPUB. La versione è indicata in fondo alla finestra di ClipAIble.

Fai clic con il pulsante destro sulla pagina e apri **ClipAIble: Pagina**. Per salvare un brano, seleziona il testo, fai clic con il pulsante destro e apri **ClipAIble: Testo selezionato**. In entrambi i menu puoi scegliere un formato di file, **Copia Markdown** o **Copia per Obsidian**. Quest’ultima opzione aggiunge autore, data e fonte, se disponibili.

Con Ctrl (Command su Mac) seleziona più schede con articoli nella stessa finestra. Fai clic destro in un articolo e scegli **ClipAIble: Pagina** → **Riunisci le schede selezionate in un EPUB (senza IA)**. I capitoli rispettano l’ordine delle schede e la lingua originale.

Usa `Ctrl+Shift+S` (macOS: `Command+Shift+S`) per salvare la pagina nel formato selezionato. In **Impostazioni** puoi attivare **Salva in Download senza chiedere conferma**.

Per i PDF locali, consenti l’accesso ai file nelle impostazioni dell’estensione in Chrome oppure seleziona il file corrispondente quando richiesto. Lascia aperto il pannello dell’estensione se è necessario selezionare un file.

Per gli articoli web, **Automatico** usa euristiche locali e i selettori disponibili nella cache. **AI Selector** chiede a un servizio IA i selettori CSS, poi estrae il contenuto corrispondente. **AI Extract** chiede al servizio di strutturare il contenuto. Per i PDF, Automatico estrae il livello di testo; le modalità IA elaborano le pagine renderizzate. **OCR (Tesseract)** riconosce localmente il testo di tutte le pagine del PDF.

Apri il PDF scansionato in Chrome e scegli **OCR (Tesseract)** in **Impostazioni → Modalità estrazione**. Subito sotto, seleziona la lingua del documento in **Lingua di origine**. Per tradurre il testo riconosciuto, scegli separatamente la **Lingua obiettivo**.

Per esportare video di YouTube e Vimeo servono i sottotitoli e una chiave API del servizio IA selezionato per gli articoli. Vale anche in modalità **Automatico**.

Le impostazioni includono la traduzione di testo e immagini, gli stili del documento e un indice. Il pannello consente anche di generare un riepilogo o affermazioni chiave. Per l’audio puoi usare un servizio di sintesi vocale configurato oppure scaricare il modello di Piper o Supertonic per la sintesi locale. Con **Automatica (lingua dell’articolo)**, Piper sceglie una voce adatta e la scarica se necessario.

Per rimuovere una chiave API salvata, dalla versione 3.4.2 seleziona il provider in alto, svuota il campo della chiave e fai clic su **Salva chiavi**.

Aggiungi le chiavi API richieste dalle funzioni IA e di sintesi vocale selezionate. Il backup JSON salva impostazioni e prompt personalizzati. Può includere anche statistiche, cronologia e cache dei selettori. Le chiavi API sono escluse dal backup. Durante l’importazione puoi aggiungere le voci mancanti nella cronologia e le regole per i nuovi siti oppure sostituire le sezioni selezionate. Vedi [Backup delle impostazioni](guide.md#export-and-restore-settings).

## Sviluppo

Le istruzioni per installazione, compilazione e test si trovano nella [guida principale in inglese](guide.md#development).

[Autorizzazioni](../PERMISSIONS.md) · [Privacy](../PRIVACY.md) · [Panoramica tecnica](technical-overview.md)
