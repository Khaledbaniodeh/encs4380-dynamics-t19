import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFileSync(path.join(root, name), 'utf8');
const join = (file, url) =>
    path.posix.normalize(path.posix.join(path.posix.dirname(file), url));
const plain = url => url.split('?')[0];

// Like the shared M5 page regression test, check the static imports (not
// intentional lazy imports, such as the optional WebGL view).
test('M6 preloads the complete static module graph with one URL per module', () => {
    const html = read('index.html');
    const need = new Set();
    function follow(file) {
        if (need.has(file)) return;
        need.add(file);
        const source = read(plain(file));
        for (const [, url] of source.matchAll(
            /(?:^|[;}\n>])\s*import\s*(?:[^'";()]*?from\s*)?['"](\.[^'"]+)['"]/g
        )) follow(join(file, url));
    }
    for (const [, url] of html.matchAll(/<script type="module" src="([^"]+)"/g)) {
        follow(join('index.html', url));
    }
    const declared = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)]
        .map(([, url]) => join('index.html', url));
    assert.ok(need.size > 0, 'missing module entry point');
    assert.deepEqual(declared.sort(), [...need].sort());
    assert.equal(new Set(declared.map(plain)).size, declared.length,
        'the same module must not have two versioned URLs');
});

test('Control Lab entrance links to M6 with a dedicated opening animation', () => {
    const entrance = read('../index.html');
    assert.match(entrance, /href="m6\/"\s+data-part="m6"/);
    assert.match(entrance, /Open M6 Lab/);
    assert.match(read('index.html'), /href="\.\.\/"[^>]*>Control Lab<\/a>/);
});

test('the button that needs the page code is off until it has loaded',()=>{
    const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
    assert.match(html,/<button id="open-simulator"[^>]*disabled/);
});
