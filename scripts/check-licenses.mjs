/**
 * CI License Compliance Gate.
 * Fails with exit code 1 if any installed production or dev dependency declares
 * a copyleft AGPL / GPL / SSPL / EUPL license.
 */
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_PATTERNS = [
  /\bAGPL\b/i,
  /\bGPL(?:-|\s|$|v|\d|\+)/i,
  /\bSSPL\b/i,
  /\bEUPL\b/i,
  /\bCPAL\b/i,
  /\bCC-BY-NC\b/i,
];

// Exceptions explicitly documented as dual-licensed with a permissive option (e.g., "MIT OR GPL-2.0")
function isPermissiveOrDual(licenseStr) {
  if (!licenseStr || licenseStr === 'UNLICENSED') return true;
  if (/\bOR\b/i.test(licenseStr)) {
    const branches = licenseStr.split(/\s+OR\s+/i).map((b) => b.replace(/[()]/g, '').trim());
    return branches.some((branch) => !FORBIDDEN_PATTERNS.some((rx) => rx.test(branch)));
  }
  return !FORBIDDEN_PATTERNS.some((rx) => rx.test(licenseStr));
}

function collectPackages(nodeModulesDir, seen = new Map()) {
  if (!fs.existsSync(nodeModulesDir)) return seen;

  for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (entry.name.startsWith('.')) continue;

    if (entry.name.startsWith('@')) {
      const scopeDir = path.join(nodeModulesDir, entry.name);
      for (const scoped of fs.readdirSync(scopeDir, { withFileTypes: true })) {
        if (!scoped.isDirectory() && !scoped.isSymbolicLink()) continue;
        inspectPackage(path.join(scopeDir, scoped.name), seen);
      }
    } else {
      inspectPackage(path.join(nodeModulesDir, entry.name), seen);
    }
  }
  return seen;
}

function inspectPackage(pkgDir, seen) {
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) return;

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch {
    return;
  }

  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;

  const license =
    typeof pkg.license === 'string'
      ? pkg.license
      : pkg.license?.type
        ? pkg.license.type
        : Array.isArray(pkg.licenses)
          ? pkg.licenses.map((l) => (typeof l === 'string' ? l : l.type)).join(' OR ')
          : 'UNKNOWN';

  seen.set(key, { name: pkg.name, version: pkg.version, license });

  // Inspect nested node_modules
  collectPackages(path.join(pkgDir, 'node_modules'), seen);
}

const packages = collectPackages(path.resolve(process.cwd(), 'node_modules'));
const violations = [];

for (const info of packages.values()) {
  if (!isPermissiveOrDual(info.license)) {
    violations.push(info);
  }
}

console.log(`Checked ${packages.size} installed packages for AGPL/GPL/SSPL/EUPL licenses.`);

if (violations.length > 0) {
  console.error('\nLicense check FAILED — disallowed copyleft dependencies found:');
  for (const v of violations) {
    console.error(`  - ${v.name}@${v.version}: ${v.license}`);
  }
  process.exit(1);
}

console.log('License check PASSED — zero disallowed copyleft dependencies detected.');
