// The pages name their code files up front so the browser fetches them together. This keeps those lists true.
import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync,existsSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'../..'),read=f=>readFileSync(path.join(root,f),'utf8'),join=(from,u)=>path.posix.normalize(path.posix.join(path.posix.dirname(from),u));
const imports=text=>[...text.matchAll(/(?:^|[;}\n>])\s*import\s*(?:[^'";()]*?from\s*)?['"](\.[^'"]+)['"]/g)].map(m=>m[1]);
function follow(file,text,seen){for(const u of imports(text)){const k=join(file,u);if(seen.has(k))continue;seen.add(k);follow(k.split('?')[0],read(k.split('?')[0]),seen);}return seen;}
for(const page of ['index.html','m4.html','m5/index.html','m5/report.html','m4/report.html'])test(page+' announces exactly the code it loads, each file once',()=>{
 const s=read(page),need=new Set();for(const [,u] of s.matchAll(/<script type="module" src="([^"]+)"/g)){const k=join(page,u);need.add(k);follow(k.split('?')[0],read(k.split('?')[0]),need);}for(const [,t] of s.matchAll(/<script type="module">([\s\S]*?)<\/script>/g))follow(page,t,need);
 const said=[...s.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m=>join(page,m[1]));assert.deepEqual([...said].sort(),[...need].sort());assert.equal(new Set(said.map(k=>k.split('?')[0])).size,said.length,'one file under two versions');
 for(const [,u] of s.matchAll(/<link rel="(?:stylesheet|icon)" href="(?!https:)([^"]+)"/g))assert(existsSync(path.join(root,join(page,u).split('?')[0])),u);assert.match(s,/rel="icon"/);});
test('no style sheet waits for another one',()=>{for(const f of ['home.css','lab.css','m5/style.css','m5/report.css'])assert.doesNotMatch(read(f),/@import/,f);});
// Before the code arrives a click would do nothing, so these wait for it. render() switches them on. STOP is never switched off.
test('connection buttons wait for the code, STOP does not',()=>{for(const page of ['m4.html','m5/index.html']){const s=read(page);for(const id of ['connect','simulate','disconnect'])assert.match(s,new RegExp('<button id="'+id+'"[^>]* disabled>'),page+' '+id);assert.match(s,/<button id="stop" class="stop">/,page);}});
