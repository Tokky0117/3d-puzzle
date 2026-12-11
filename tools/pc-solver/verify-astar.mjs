import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine();
const witness=JSON.parse(readFileSync(new URL('./dense-2layer-witness.json',import.meta.url),'utf8'));
function replay(stage,path){let s=E.initial(stage);for(const a of path){const r=E.act(s,a);if(!r)throw Error('illegal');s=r.state;}if(!s.clear)throw Error('not clear');return s.moves;}
console.log('constructed witness',replay(witness.stage,witness.witness));
const rows=readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse);
for(const row of rows){if(row.status==='solved'){if(replay(row.stage,row.path)!==row.shortest)throw Error('move count');}console.log('A-star result',row.n,row.percent,row.seed,row.status,row.shortest,row.visited);}
const result=JSON.parse(readFileSync(process.argv[3],'utf8'));
if(result.result.status==='solved'){const moves=replay(witness.stage,result.result.path);if(moves>witness.verifiedMoves)throw Error('shortest longer than witness');console.log('multilayer shortest',moves);}
