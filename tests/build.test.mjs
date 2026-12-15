// The builds: every file the service worker keeps offline must exist, and must be copied by both
// the Pages workflow and the Wavedash build (a data/ folder once went missing from both, and the
// live game lost its furniture).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');

// The paths the service worker lists, as quoted strings in sw.js.
function cached() {
  const sw = read('sw.js');
  return [...new Set([...sw.matchAll(/'([^']+\.(?:js|json|css|html|webmanifest|png|svg|gltf|glb|bin|toml|gbx|bst|woff2?))'/g)].map((m) => m[1].replace(/^\.\//, '')))];
}

// The top-level files and folders a `cp -r … <dest>/` line copies.
function copied(file, dest) {
  const line = read(file).split('\n').find((l) => l.includes('cp -r') && l.trim().endsWith(`${dest}/`));
  assert.ok(line, `${file} copies the site into ${dest}/`);
  return new Set(line.trim().split(/\s+/).slice(2, -1));
}

test('every file the service worker keeps exists in the repository', () => {
  const missing = cached().filter((p) => !existsSync(join(root, p)));
  assert.deepEqual(missing, []);
});

for (const [file, dest] of [['.github/workflows/pages.yml', '_site'], ['tools/wavedash.sh', '_wavedash']]) {
  test(`${file} copies everything the service worker keeps`, () => {
    const top = copied(file, dest);
    const notCopied = cached().filter((p) => !top.has(p.split('/')[0]) && !(p === 'sw.js' && dest === '_wavedash'));
    assert.deepEqual(notCopied, []);
  });
}
