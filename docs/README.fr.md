# ClipAIble

Enregistrez des articles web au format PDF, EPUB, FB2, Markdown ou audio.

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## Utilisation

1. Ouvrez un article, une vidéo prise en charge ou un PDF.
2. Cliquez sur ClipAIble dans la barre d’outils de Chrome.
   À la première ouverture, lisez l’avis sur le traitement des données et sélectionnez **Accepter et continuer**.
3. Choisissez un format. Pour enregistrer un article sans clé API, ouvrez **Paramètres** et sélectionnez **Automatique (sans IA)** et **Auto (original)**.
4. Cliquez sur **Enregistrer**.

Depuis la version 3.4.0, vous pouvez enregistrer une sélection, copier du Markdown et regrouper plusieurs onglets dans un EPUB. La version figure en bas de la fenêtre de ClipAIble.

Faites un clic droit sur la page et ouvrez **ClipAIble: Page**. Pour enregistrer un extrait, sélectionnez le texte, faites un clic droit et ouvrez **ClipAIble: Texte sélectionné**. Ces deux menus proposent des formats de fichier ainsi que les commandes **Copier en Markdown** et **Copier pour Obsidian**. La seconde ajoute les informations disponibles sur l’auteur, la date et la source.

Avec Ctrl (Command sur Mac), sélectionnez plusieurs onglets d’articles dans la même fenêtre. Faites un clic droit dans un article et choisissez **ClipAIble: Page** → **Réunir les onglets sélectionnés en un EPUB (sans IA)**. Chaque article devient un chapitre dans sa langue d’origine, dans l’ordre des onglets.

Le raccourci `Ctrl+Shift+S` (macOS: `Command+Shift+S`) enregistre la page au format sélectionné. Dans **Paramètres**, vous pouvez activer **Enregistrer dans Téléchargements sans demander**.

Pour les PDF locaux, autorisez l’accès aux fichiers dans les paramètres de l’extension Chrome ou sélectionnez le fichier correspondant lorsque cela vous est demandé. Gardez le panneau de l’extension ouvert si une sélection de fichier est nécessaire.

Pour les articles web, **Automatique** utilise des heuristiques locales et les sélecteurs disponibles en cache. **AI Selector** demande à un service d’IA des sélecteurs CSS, puis extrait le contenu correspondant. **AI Extract** demande au service de structurer le contenu. Pour les PDF, Automatique extrait la couche de texte ; les modes IA traitent les pages rendues. **OCR (Tesseract)** reconnaît localement le texte de toutes les pages du PDF.

Ouvrez le PDF numérisé dans Chrome et choisissez **OCR (Tesseract)** dans **Paramètres → Mode d’extraction**. Juste en dessous, sélectionnez la langue du document dans **Langue source**. Pour traduire le texte reconnu, choisissez séparément la **Langue cible**.

L’exportation de vidéos YouTube et Vimeo nécessite des sous-titres et une clé API du fournisseur d’IA choisi pour les articles. Cela s’applique aussi au mode **Automatique**.

Les paramètres comprennent la traduction du texte et des images, les styles du document et une table des matières. Le panneau permet aussi de générer un résumé ou des affirmations clés. Pour créer un fichier audio, utilisez un service de synthèse vocale configuré ou téléchargez le modèle de Piper ou de Supertonic pour l’utiliser en local. Dans Piper, l’option **Automatique (langue de l’article)** choisit une voix adaptée et la télécharge si nécessaire.

Pour supprimer une clé API enregistrée à partir de la version 3.4.2, sélectionnez le fournisseur en haut de la fenêtre, videz le champ de la clé et cliquez sur **Enregistrer les clés**.

Ajoutez les clés API nécessaires aux fonctions d’IA et de synthèse vocale choisies. La sauvegarde JSON comprend les paramètres et les instructions personnalisées. Elle peut aussi inclure les statistiques, l’historique et le cache des sélecteurs. Les clés API sont exclues de la sauvegarde. À l’importation, vous pouvez ajouter les entrées manquantes de l’historique et les règles des nouveaux sites ou remplacer les sections sélectionnées. Voir [Sauvegarder les paramètres](guide.md#export-and-restore-settings).

## Développement

Les instructions d’installation, de compilation et de test figurent dans le [guide principal en anglais](guide.md#development).

[Autorisations](../PERMISSIONS.md) · [Confidentialité](../PRIVACY.md) · [Présentation technique](technical-overview.md)
