# ClipAIble

Salve artigos da web em PDF, EPUB, FB2, Markdown ou áudio.

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## Uso

1. Abra um artigo, um vídeo compatível ou um PDF.
2. Clique em ClipAIble na barra de ferramentas do Chrome.
   Ao abrir o ClipAIble pela primeira vez, leia o aviso sobre o tratamento de dados e selecione **Aceitar e continuar**.
3. Escolha um formato. Para salvar um artigo sem chave de API, abra **Configurações** e selecione **Automático (sem IA)** e **Auto (original)**.
4. Clique em **Salvar**.

A partir da versão 3.4.0, você pode salvar uma seleção, copiar em Markdown e reunir várias abas em um EPUB. A versão aparece na parte inferior da janela do ClipAIble.

Clique com o botão direito na página e abra **ClipAIble: Página**. Para salvar um trecho, selecione o texto, clique com o botão direito e abra **ClipAIble: Texto selecionado**. Nos dois menus, você pode escolher um formato de arquivo, **Copiar Markdown** ou **Copiar para o Obsidian**. A última opção inclui autor, data e fonte, quando disponíveis.

Com Ctrl (Command no Mac), selecione várias guias com artigos na mesma janela. Clique com o botão direito em um artigo e escolha **ClipAIble: Página** → **Unir as guias selecionadas em um EPUB (sem IA)**. Os capítulos seguem a ordem das guias e mantêm o idioma de cada artigo.

Use `Ctrl+Shift+S` (macOS: `Command+Shift+S`) para salvar a página no formato selecionado. Em **Configurações**, você pode ativar **Salvar em Downloads sem perguntar**.

Para PDFs locais, permita o acesso a arquivos nas configurações da extensão no Chrome ou selecione o arquivo correspondente quando solicitado. Mantenha o painel da extensão aberto se for necessário selecionar um arquivo.

Para artigos da web, **Automático** usa heurísticas locais e seletores disponíveis no cache. **AI Selector** pede a um serviço de IA os seletores CSS e depois extrai o conteúdo correspondente. **AI Extract** pede ao serviço que estruture o conteúdo. Para PDFs, Automático extrai a camada de texto; os modos de IA processam as páginas renderizadas. **OCR (Tesseract)** reconhece localmente o texto de todas as páginas do PDF.

Abra o PDF digitalizado no Chrome e selecione **OCR (Tesseract)** em **Configurações → Modo de extração**. Logo abaixo, escolha o idioma do documento em **Idioma de origem**. Para traduzir o texto reconhecido, escolha o **Idioma alvo** separadamente.

Para exportar vídeos do YouTube e do Vimeo, é preciso ter legendas e uma chave de API do serviço de IA selecionado para artigos. Isso também vale no modo **Automático**.

As configurações incluem tradução de texto e imagens, estilos de documento e um sumário. No painel, você também pode gerar um resumo ou afirmações principais. Para criar áudio, use um serviço de síntese de voz configurado ou baixe o modelo do Piper ou do Supertonic para gerar áudio no computador. Com a opção **Automática (idioma do artigo)**, o Piper escolhe uma voz adequada e faz o download se necessário.

Para remover uma chave de API salva a partir da versão 3.4.2, selecione o provedor na parte superior, esvazie o campo da chave e clique em **Salvar chaves**.

Adicione as chaves de API necessárias para as funções de IA e de síntese de voz escolhidas. O backup JSON inclui as configurações e os prompts personalizados. Você também pode incluir estatísticas, histórico e cache de seletores. As chaves de API ficam fora do backup. Na importação, você pode incluir entradas ausentes no histórico e regras de novos sites ou substituir as seções selecionadas. Consulte [Backup das configurações](guide.md#export-and-restore-settings).

## Desenvolvimento

As instruções de instalação, compilação e testes estão no [guia principal em inglês](guide.md#development).

[Permissões](../PERMISSIONS.md) · [Privacidade](../PRIVACY.md) · [Visão técnica](technical-overview.md)
