// Bundles public/ into one self-contained HTML file: dist/inverter-console.html
// (open it by double-clicking, or upload it anywhere). No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const modules = new Map(); // id -> code
const order = [];

function load(id) {
  if (modules.has(id)) return;
  modules.set(id, null);
  let src = fs.readFileSync(path.join(PUB, 'js', id), 'utf8');
  const exportsList = [];
  // import { a, b as c } from './x.js'  ->  const { a, b: c } = __m['x.js'];
  src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*'\.\/([\w.-]+)';?$/gm, (_, names, dep) => {
    load(dep);
    return `const {${names.replace(/\bas\b/g, ':')}} = __m['${dep}'];`;
  });
  // export { a, b };
  src = src.replace(/^export\s*\{([^}]*)\};?$/gm, (_, names) => {
    exportsList.push(...names.split(',').map((n) => n.trim()).filter(Boolean));
    return '';
  });
  // export function/class/const/let/async function
  src = src.replace(/^export\s+((?:async\s+)?function\*?|class|const|let)\s+([\w$]+)/gm, (_, kw, name) => {
    exportsList.push(name);
    return `${kw} ${name}`;
  });
  if (/^\s*(import|export)\s/m.test(src)) throw new Error(`Unsupported import/export form in ${id}`);
  modules.set(id, `__m['${id}'] = (() => {\n${src}\nreturn { ${exportsList.join(', ')} };\n})();`);
  order.push(id);
}

load('app.js');
const js = `(() => {\nconst __m = {};\n${order.map((id) => modules.get(id)).join('\n\n')}\n})();`;
const solar = encodeURIComponent(fs.readFileSync(path.join(PUB, 'solar.svg'), 'utf8').trim());
const css = fs.readFileSync(path.join(PUB, 'styles.css'), 'utf8').replace('url("solar.svg")', () => `url("data:image/svg+xml,${solar}")`);
const icon = `data:image/svg+xml,${encodeURIComponent(fs.readFileSync(path.join(PUB, 'icon.svg'), 'utf8').trim())}`;

let html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8')
  .replace(/<link rel="stylesheet" href="styles\.css(?:\?[^"<>]*)?">/, () => `<style>\n${css}\n</style>`)
  .replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="${icon}" type="image/svg+xml">`)
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/<script type="module" src="js\/app.js"><\/script>/, () => `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`);

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const out = path.join(ROOT, 'dist', 'inverter-console.html');
fs.writeFileSync(out, html);
console.log(`Built ${path.relative(ROOT, out)} (${(html.length / 1024).toFixed(0)} KB, ${order.length} modules)`);
