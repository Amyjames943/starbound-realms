#!/usr/bin/env node
/**
 * Fails when the routes mounted in backend/src/index.ts disagree with the
 * operations documented in docs/openapi.yaml (#404).
 *
 * Dependency-free: reads the sources as text, the same way
 * backend/src/api/openapi.test.ts does. Mount prefixes come from the
 * app.use(...) calls in index.ts; each router's routes come from its factory file.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKEND_SRC = join(ROOT, 'backend', 'src');
const INDEX_FILE = join(BACKEND_SRC, 'index.ts');
const SPEC_FILE = join(ROOT, 'docs', 'openapi.yaml');
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const ROUTE_CALL = new RegExp(`\\.(${METHODS.join('|')})\\(\\s*'(\\/[^']*)'`, 'g');

function read(file) {
  return readFileSync(file, 'utf8');
}

function toOpenApiPath(expressPath) {
  return expressPath.replace(/:([A-Za-z]+)/g, '{$1}');
}

/** "METHOD /path" for every route registered in a source file under a mount prefix. */
function routeOperations(source, prefix) {
  return [...source.matchAll(ROUTE_CALL)].map(([, method, path]) => {
    const full = path === '/' ? prefix || '/' : prefix + path;
    return `${method.toUpperCase()} ${toOpenApiPath(full)}`;
  });
}

/** Router factories mounted in index.ts, as { prefix, file } pairs. */
function mountedRouters(indexSource) {
  const factoryFiles = new Map(
    [...indexSource.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*'\.\/(api\/routes\/[^']+)'/g)].map(
      ([, factory, rel]) => [factory, join(BACKEND_SRC, `${rel}.ts`)]
    )
  );
  return [...indexSource.matchAll(/app\.use\(\s*'([^']+)',\s*(?:\w+,\s*)*(\w+)\(/g)]
    .filter(([, , factory]) => factoryFiles.has(factory))
    .map(([, prefix, factory]) => ({ prefix, file: factoryFiles.get(factory) }));
}

/** Operations the running API serves, as "METHOD /path" strings. */
function actualOperations() {
  const indexSource = read(INDEX_FILE);
  const appLevel = routeOperations(indexSource, '');
  const mounted = mountedRouters(indexSource).flatMap(({ prefix, file }) =>
    routeOperations(read(file), prefix)
  );
  return [...new Set([...appLevel, ...mounted])].sort();
}

/** Operations documented under the `paths:` block, as "METHOD /path" strings. */
function documentedOperations(yaml) {
  const operations = [];
  let currentPath = null;

  for (const line of yaml.split('\n')) {
    if (/^\S/.test(line)) {
      currentPath = null;
      continue;
    }
    const pathMatch = /^ {2}(\/\S*):\s*$/.exec(line);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }
    const methodMatch = /^ {4}([a-z]+):/.exec(line);
    if (currentPath && methodMatch && METHODS.includes(methodMatch[1])) {
      operations.push(`${methodMatch[1].toUpperCase()} ${currentPath}`);
    }
  }

  return [...new Set(operations)].sort();
}

const actual = actualOperations();
const documented = documentedOperations(read(SPEC_FILE));

if (actual.length === 0 || documented.length === 0) {
  console.error('No operations parsed from index.ts or openapi.yaml; the parsers need updating.');
  process.exit(1);
}

const undocumented = actual.filter((op) => !documented.includes(op));
const stale = documented.filter((op) => !actual.includes(op));

for (const op of undocumented) console.error(`Served by index.ts but not in docs/openapi.yaml: ${op}`);
for (const op of stale) console.error(`Documented in docs/openapi.yaml but not served: ${op}`);

if (undocumented.length > 0 || stale.length > 0) {
  process.exit(1);
}

console.log(`OK: ${actual.length} operations match docs/openapi.yaml`);
