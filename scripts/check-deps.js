const fs = require('fs');
const path = require('path');
const { builtinModules } = require('module');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const BIN = path.join(ROOT, 'bin');
const ENV_READERS = [path.join(SRC, 'infrastructure', 'config')];
const CONSOLE_USERS = [path.join(SRC, 'infrastructure', 'logging'), path.join(SRC, 'interfaces', 'cli')];
const BIN_LAYERS = ['composition', 'interfaces'];
const REQUIRE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

const LAYERS = {
  domain: { layers: ['domain'], packages: 'none' },
  application: { layers: ['domain', 'application'], packages: 'builtin' },
  infrastructure: { layers: ['domain', 'application', 'infrastructure'], packages: 'any' },
  interfaces: { layers: ['domain', 'application', 'interfaces'], packages: 'any' },
  composition: { layers: ['domain', 'application', 'infrastructure', 'interfaces', 'composition'], packages: 'any' },
};

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return walk(full);
    return d.name.endsWith('.js') ? [full] : [];
  });
}

const isBuiltin = (spec) => builtinModules.includes(spec.replace(/^node:/, '').split('/')[0]);
const layerOf = (file) => path.relative(SRC, file).split(path.sep)[0];

function checkRequires(file, source, violations) {
  const layer = layerOf(file);
  const rule = LAYERS[layer];
  const where = path.relative(ROOT, file);
  if (!rule) return violations.push(`${where}: unknown layer "${layer}"`);
  for (const [, spec] of source.matchAll(REQUIRE)) {
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(file), spec);
      const inside = target.startsWith(SRC + path.sep);
      if (!inside) violations.push(`${where}: requires "${spec}" outside src`);
      else if (!rule.layers.includes(layerOf(target))) violations.push(`${where}: ${layer} must not require ${layerOf(target)} ("${spec}")`);
    } else if (rule.packages === 'none' || (rule.packages === 'builtin' && !isBuiltin(spec))) {
      violations.push(`${where}: ${layer} must not require package "${spec}"`);
    }
  }
}

function checkBin(file, source, violations) {
  const where = path.relative(ROOT, file);
  for (const [, spec] of source.matchAll(REQUIRE)) {
    const target = spec.startsWith('.') ? path.resolve(path.dirname(file), spec) : null;
    if (!target || !target.startsWith(SRC + path.sep) || !BIN_LAYERS.includes(layerOf(target))) {
      violations.push(`${where}: entry points may only require src/composition or src/interfaces ("${spec}")`);
    }
  }
}

function checkConsole(file, source, violations) {
  if (CONSOLE_USERS.some((dir) => file.startsWith(dir + path.sep))) return;
  if (/\bconsole\.(log|info|warn|error|debug)\(/.test(source)) violations.push(`${path.relative(ROOT, file)}: uses console instead of the Logger port`);
}

function checkEnv(file, source, violations) {
  if (ENV_READERS.some((dir) => file.startsWith(dir + path.sep))) return;
  if (/process\.env/.test(source)) violations.push(`${path.relative(ROOT, file)}: reads process.env outside infrastructure/config`);
}

const violations = [];
for (const file of walk(SRC)) {
  const source = fs.readFileSync(file, 'utf8');
  checkRequires(file, source, violations);
  checkEnv(file, source, violations);
  checkConsole(file, source, violations);
}
for (const file of walk(BIN)) {
  const source = fs.readFileSync(file, 'utf8');
  checkEnv(file, source, violations);
  checkBin(file, source, violations);
}

if (violations.length) {
  console.error(violations.join('\n'));
  process.exit(1);
}
console.log('dependency rule ok');
