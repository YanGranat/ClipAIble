# ClipAIble

将网页文章保存为 PDF、EPUB、FB2、Markdown 或音频。

[Chrome Web Store](https://chromewebstore.google.com/detail/clipaible/khcklmlkddcaflkoonkkefjhdldcfolc)

## 使用方法

1. 打开文章、支持的视频或 PDF。
2. 点击 Chrome 工具栏中的 ClipAIble 图标。
   首次打开时，请阅读数据处理说明，然后选择**同意并继续**。
3. 选择输出格式。要在不使用 API 密钥的情况下保存网页文章，请打开“设置”，选择“自动（无AI）”，并将目标语言设为“自动（原文）”。
4. 点击**保存**。

右键点击网页，打开“ClipAIble: 网页”。如果只需保存片段，请先选中文字，再右键点击并打开“ClipAIble: 所选文本”。这两个菜单均可选择文件格式，也可以选择“复制 Markdown”或“复制到 Obsidian 格式”。后者会在笔记开头添加可用的作者、日期和来源信息。

按住 Ctrl（Mac 上为 Command），在同一窗口中选择多个文章标签页。右键点击文章，选择 **ClipAIble: 网页** → **将所选标签页合并为一本 EPUB（不用 AI）**。每篇文章按标签页顺序成为单独的一章，保留原文。

按 `Ctrl+Shift+S`（macOS 上为 `Command+Shift+S`）即可按所选格式保存网页。在“设置”中可启用 **直接保存到“下载”文件夹，不再询问**。

处理本地 PDF 时，请在 Chrome 扩展程序设置中允许访问文件，或在提示时选择对应文件。需要选择文件时，请保持扩展程序弹出窗口打开。

对于网页文章，**自动**模式使用本地启发式规则和可用的缓存选择器。**AI Selector**向 AI 服务请求 CSS 选择器，然后提取匹配的页面内容。**AI Extract**由 AI 服务整理内容结构。对于 PDF，自动模式提取文本层，AI 模式处理渲染后的页面。 **OCR (Tesseract)** 在设备上识别 PDF 每一页的文字。

在 Chrome 中打开扫描版 PDF，在**设置 → 提取模式**中选择 **OCR (Tesseract)**。在正下方的**源语言**中选择文档所用的语言。如果需要翻译识别出的文字，请另行设置**目标语言**。

导出 YouTube 和 Vimeo 视频需要字幕和所选文章处理 AI 服务的 API 密钥。**自动**模式也需要满足这些条件。

设置中可配置文本与图片翻译、文档样式和目录。弹出窗口还可生成摘要或核心主张。可通过已配置的语音合成服务生成音频，也可下载 Piper 或 Supertonic 的模型后在本地合成。在“自动（按文章语言）”模式下，Piper 会选择合适的语音，并在需要时下载语音模型。

请添加所选 AI 和语音合成功能需要的 API 密钥。JSON 备份包含设置和自定义提示词，可选择加入统计数据、历史记录和选择器缓存。备份不包含 API 密钥。导入时，可以添加缺少的历史记录和新网站的规则，也可以用备份里的数据替换所选部分。请参阅[备份设置](guide.md#export-and-restore-settings)。

## 开发

安装、构建和测试步骤见[英文主指南](guide.md#development)。

[权限](../PERMISSIONS.md) · [隐私政策](../PRIVACY.md) · [技术概述](technical-overview.md)
