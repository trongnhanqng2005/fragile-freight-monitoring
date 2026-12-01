import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendRoot = join(__dirname, '..');
const staticDir = join(backendRoot, 'src', 'main', 'resources', 'static');
const fontsOutDir = join(staticDir, 'fonts');
const vendorOutDir = join(staticDir, 'vendor');

mkdirSync(fontsOutDir, { recursive: true });
mkdirSync(vendorOutDir, { recursive: true });

function copyFontSubset(pkgName, prefix, allowedFiles) {
  const filesDir = join(backendRoot, 'node_modules', pkgName, 'files');
  if (!existsSync(filesDir)) {
    throw new Error(`Missing font package files directory: ${filesDir}`);
  }
  const destDir = join(fontsOutDir, prefix);
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });

  for (const file of readdirSync(filesDir)) {
    if (allowedFiles.includes(file)) {
      cpSync(join(filesDir, file), join(destDir, file));
    }
  }
}

copyFontSubset('@fontsource/inter', 'inter', [
  'inter-latin-300-normal.woff2',
  'inter-latin-400-normal.woff2',
  'inter-latin-500-normal.woff2',
  'inter-latin-600-normal.woff2',
  'inter-latin-700-normal.woff2',
  'inter-vietnamese-300-normal.woff2',
  'inter-vietnamese-400-normal.woff2',
  'inter-vietnamese-500-normal.woff2',
  'inter-vietnamese-600-normal.woff2',
  'inter-vietnamese-700-normal.woff2',
]);

copyFontSubset('@fontsource/fira-code', 'fira-code', [
  'fira-code-latin-400-normal.woff2',
  'fira-code-latin-500-normal.woff2',
  'fira-code-latin-600-normal.woff2',
  'fira-code-latin-700-normal.woff2',
]);

const lucideUmd = join(backendRoot, 'node_modules', 'lucide', 'dist', 'umd', 'lucide.min.js');
if (!existsSync(lucideUmd)) {
  throw new Error(`Missing Lucide UMD bundle at ${lucideUmd}`);
}
cpSync(lucideUmd, join(vendorOutDir, 'lucide.min.js'));

console.log('Synced self-hosted fonts (Inter, Fira Code) and Lucide UMD bundle.');
