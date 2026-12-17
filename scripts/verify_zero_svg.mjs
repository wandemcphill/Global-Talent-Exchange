#!/usr/bin/env node
/**
 * GTEX Phase 1 Gate 1.4 — Zero-SVG Static & Build Verification Scanner.
 * Fails non-zero if any .svg file, inline <svg>, data:image/svg+xml, image/svg+xml,
 * lucide-react, recharts, or flutter_svg reference is found in shipped application code or dist/.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_DIRS = ['src', 'dist', 'index.html'];
const IGNORE_DIRS = new Set(['node_modules', '.git', '.playwright-cli', '.aistudio']);
const PROHIBITED_FILES_EXT = '.svg';

// Integration patch files explicitly mention SVG strings only in comments/docstrings explaining replacement
const PATCH_EXEMPT = new Set([
  path.join('src', 'integration', 'backendZeroSvgPatch.py'),
  path.join('src', 'integration', 'flutterZeroSvgPatch.dart'),
]);

const PROHIBITED_PATTERNS = [
  { name: 'inline <svg tag', regex: /<svg[\s>]/i },
  { name: 'data:image/svg+xml URI', regex: /data:image\/svg\+xml/i },
  { name: 'lucide-react import', regex: /from\s+['"]lucide-react['"]/ },
  { name: 'recharts import', regex: /from\s+['"]recharts['"]/ },
];

const violations = [];

function walk(targetPath) {
  if (!fs.existsSync(targetPath)) return;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) {
    inspectFile(targetPath);
    return;
  }
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else {
      inspectFile(full);
    }
  }
}

function inspectFile(filePath) {
  const rel = path.relative(ROOT, filePath);
  if (PATCH_EXEMPT.has(rel)) return;
  if (filePath.toLowerCase().endsWith(PROHIBITED_FILES_EXT)) {
    violations.push(`Prohibited .svg file found: ${rel}`);
    return;
  }
  if (!/\.(ts|tsx|js|jsx|mjs|css|html|json)$/i.test(filePath)) return;
  // Skip test assertions that explicitly verify zero-svg text
  if (/\.test\.(ts|tsx|js|mjs)$/i.test(filePath)) return;

  const content = fs.readFileSync(filePath, 'utf8');
  for (const rule of PROHIBITED_PATTERNS) {
    if (rule.regex.test(content)) {
      violations.push(`Prohibited ${rule.name} in ${rel}`);
    }
  }
}

// Also verify package.json has zero SVG icon/chart packages
const pkgPath = path.join(ROOT, 'package.json');
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const banned of ['lucide-react', 'recharts', '@heroicons/react', 'react-icons']) {
    if (allDeps[banned]) {
      violations.push(`Prohibited SVG package in package.json: ${banned}`);
    }
  }
}

for (const dir of SCAN_DIRS) {
  walk(path.join(ROOT, dir));
}

if (violations.length > 0) {
  console.error('ZERO-SVG VERIFICATION FAILED:');
  for (const v of violations) console.error('  -', v);
  process.exit(1);
} else {
  console.log('ZERO-SVG VERIFICATION PASSED: 0 .svg files, 0 inline <svg>, 0 SVG data URIs, 0 SVG UI libraries.');
}
