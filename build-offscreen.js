// @ts-check
// build-offscreen.js
// Build script for offscreen.js bundle using esbuild
// This resolves all module imports at build time, eliminating need for import maps

import * as esbuild from 'esbuild';
import * as fs from 'fs/promises';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const OCR_RUNTIME_ASSETS = Object.freeze({
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'worker.min.js.LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
  'TESSERACT-JS-LICENSE': 'tesseract.js/LICENSE.md',
  'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'TESSERACT-CORE-LICENSE': 'tesseract.js-core/LICENSE'
});

async function build() {
  try {
    console.log('🔨 Building offscreen bundle...');
    
    const outdir = path.resolve(__dirname, process.argv[2] || 'dist');
    const outfile = path.join(outdir, 'offscreen-bundle.js');
    
    // Ensure the output directory exists
    await fs.mkdir(outdir, { recursive: true });
    
    await esbuild.build({
      absWorkingDir: __dirname,
      entryPoints: ['offscreen.js'],
      bundle: true,
      format: 'iife', // Self-contained, not a module
      platform: 'browser',
      target: 'es2020',
      outfile: outfile,
      
      // CRITICAL: Bundle EVERYTHING (no externals)
      external: [],
      
      // Handle special file types
      loader: {
        '.wasm': 'file',
        '.onnx': 'file',
        '.data': 'file'
      },
      
      // CRITICAL: Use browser-friendly resolution
      mainFields: ['browser', 'module', 'main'],
      conditions: ['browser', 'import', 'module', 'default'],
      
      // Resolve all extensions
      resolveExtensions: ['.js', '.mjs', '.ts', '.json'],
      
      // Minification (disable for debugging)
      minify: false,
      sourcemap: true,
      
      plugins: [{
        name: 'chrome-runtime-url',
        setup(build) {
          // Handle chrome.runtime.getURL() calls - keep them for runtime resolution
          build.onLoad({ filter: /\.js$/ }, async (args) => {
            let contents = await fs.readFile(args.path, 'utf8');
            
            // Log chrome.runtime.getURL usage for debugging
            const matches = contents.match(/chrome\.runtime\.getURL\(['"`]([^'"`]+)['"`]\)/g);
            if (matches) {
              console.log(`📦 Found chrome.runtime.getURL calls: ${matches.length}`);
            }
            
            return { contents, loader: 'js' };
          });
        }
      }],
      
      // Define globals for browser environment
      define: {
        'process.env.NODE_ENV': '"production"',
        'global': 'window'
      }
    });

    const ocrDir = path.join(outdir, 'ocr');
    await fs.mkdir(ocrDir, { recursive: true });
    await Promise.all(Object.entries(OCR_RUNTIME_ASSETS).map(([target, source]) =>
      fs.copyFile(require.resolve(source), path.join(ocrDir, target))
    ));
    
    console.log('✅ Offscreen bundle created successfully!');
    console.log(`📦 Output: ${outfile}`);
    
    // Check bundle size
    const stats = await fs.stat(outfile);
    const sizeInMB = (stats.size / 1024 / 1024).toFixed(2);
    console.log(`📊 Bundle size: ${sizeInMB} MB`);
    
    if (stats.size > 10 * 1024 * 1024) {
      console.warn('⚠️  Bundle is larger than 10MB - consider code splitting');
    }
    
  } catch (error) {
    console.error('❌ Build failed:', error);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  build();
}

