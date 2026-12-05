// @ts-check
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateExtractAutomaticallyInlined } from './scripts/extraction/extractor/builder.js';

const directory = resolve(fileURLToPath(new URL('.', import.meta.url)), process.argv[2] || 'dist');
const source = await generateExtractAutomaticallyInlined();
await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, 'extraction-automatic-generated.js'), source, 'utf8');
console.log(`Built article extractor (${Buffer.byteLength(source)} bytes).`);
