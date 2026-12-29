# ClipAIble

Guarda artículos web como PDF, EPUB, FB2, Markdown o audio.

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## Uso

1. Abre un artículo, un vídeo compatible o un PDF.
2. Haz clic en ClipAIble en la barra de herramientas de Chrome.
   Al abrir ClipAIble por primera vez, lee el aviso sobre el tratamiento de datos y selecciona **Aceptar y continuar**.
3. Elige un formato. Para guardar un artículo sin clave API, abre **Configuración** y elige **Automático (sin IA)** y **Auto (original)**.
4. Haz clic en **Guardar**.

Desde la versión 3.4.0 puedes guardar una selección, copiar Markdown y reunir varias pestañas en un EPUB. La versión aparece al pie de la ventana de ClipAIble.

Haz clic derecho en la página y abre **ClipAIble: Página**. Para guardar un fragmento, selecciona el texto, haz clic derecho y abre **ClipAIble: Texto seleccionado**. En ambos menús puedes elegir un formato de archivo, **Copiar Markdown** o **Copiar para Obsidian**. Esta última opción añade el autor, la fecha y la fuente si están disponibles.

Con Ctrl (Command en Mac), selecciona varias pestañas con artículos en la misma ventana. Haz clic derecho en un artículo y elige **ClipAIble: Página** → **Unir las pestañas seleccionadas en un EPUB (sin IA)**. Los capítulos conservan el idioma original y el orden de las pestañas.

Usa `Ctrl+Shift+S` (macOS: `Command+Shift+S`) para guardar la página en el formato seleccionado. En **Configuración** puedes activar **Guardar en Descargas sin preguntar**.

Para los PDF locales, permite el acceso a archivos en la configuración de la extensión en Chrome o selecciona el archivo correspondiente cuando se solicite. Mantén abierto el panel de la extensión si es necesario seleccionar un archivo.

Para artículos web, **Automático** utiliza heurísticas locales y selectores disponibles en caché. **AI Selector** pide a un servicio de IA que identifique selectores CSS y después extrae el contenido correspondiente. **AI Extract** pide al servicio que estructure el contenido. Para los PDF, Automático extrae la capa de texto; los modos de IA procesan las páginas renderizadas. **OCR (Tesseract)** reconoce localmente el texto de todas las páginas del PDF.

Abre el PDF escaneado en Chrome y selecciona **OCR (Tesseract)** en **Configuración → Modo de extracción**. Justo debajo, selecciona el idioma del documento en **Idioma de origen**. Si quieres traducir el texto reconocido, elige el **Idioma objetivo** por separado.

Para exportar vídeos de YouTube y Vimeo se necesitan subtítulos y una clave API del proveedor de IA seleccionado para artículos. Esto también se aplica al modo **Automático**.

Los ajustes incluyen traducción de texto e imágenes, estilos de documento y un índice. En el panel también puedes generar un resumen o afirmaciones clave. Para crear audio, usa un servicio de síntesis de voz configurado o descarga el modelo de Piper o Supertonic para generar audio en el equipo. En Piper, la opción **Automática (idioma del artículo)** elige una voz compatible y la descarga si es necesario.

Para eliminar una clave API guardada a partir de la versión 3.4.2, elige el proveedor en la parte superior, borra el contenido del campo de la clave y pulsa **Guardar claves**.

Añade las claves API necesarias para las funciones de IA y de síntesis de voz que elijas. La copia JSON guarda los ajustes y los prompts personalizados. También puede incluir estadísticas, historial y la caché de selectores. Las claves API quedan fuera de la copia. Al importarla, puedes añadir entradas de historial que falten y reglas para sitios nuevos o reemplazar las secciones seleccionadas. Consulta [Copias de los ajustes](guide.md#export-and-restore-settings).

## Desarrollo

Las instrucciones de instalación, compilación y pruebas están en la [guía principal en inglés](guide.md#development).

[Permisos](../PERMISSIONS.md) · [Privacidad](../PRIVACY.md) · [Descripción técnica](technical-overview.md)
