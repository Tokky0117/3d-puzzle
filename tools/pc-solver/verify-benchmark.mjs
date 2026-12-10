import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(),report=JSON.parse(readFileSync(process.argv[2],'utf8'));
for(const g of report.groups){
  const b=g.best;if(!b)continue;
  let s=E.initial(b.stage);for(const a of b.path){const r=E.act(s,a);if(!r)throw Error('illegal Rust action');s=r.state;}
  if(!s.clear||s.moves!==b.shortest)throw Error('Rust path does not clear JS');
  console.log('JS replay verified',g.n,g.target_percent,b.shortest,b.block_moves);
}
const stage=JSON.parse(readFileSync(new URL('./dense-5x5.json',import.meta.url),'utf8'));
let t=performance.now();const r=E.solve(E.initial(stage),1000000);console.log(JSON.stringify({jsBaseline:{status:r.status,shortest:r.path?.length,visited:r.visited,elapsed_ms:performance.now()-t}}));
if(r.status!=='solved'||r.path.length!==21)throw Error('baseline regression');
