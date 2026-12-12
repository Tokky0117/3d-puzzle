import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const [kind,actual,expected]=process.argv.slice(2);
assert.deepEqual(read(actual),read(expected),kind+' regression');
console.log(kind+' exact report parity: pass');
