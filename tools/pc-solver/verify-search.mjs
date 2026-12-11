import {readFileSync} from 'node:fs';
import {makeEngine} from '../layered-test/engine.mjs';
const E=makeEngine(), rows=readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse);
const matches=new Map();
for(const r of rows){
 const k=[r.n,r.percent,r.seed,r.cap].join(':');
 if(r.status==='solved'){let s=E.initial(r.stage);for(const a of r.path){const q=E.act(s,a);if(!q)throw Error('invalid Rust move '+k);s=q.state;}if(!s.clear||s.moves!==r.shortest)throw Error('not clear '+k);}
 const prev=matches.get(k);
 if(prev){for(const field of ['status','shortest','visited','expanded'])if(prev[field]!==r[field])throw Error('baseline mismatch '+k+' '+field);}
 matches.set(k,r);
 console.log('verified',r.mode,k,r.status,r.shortest);
}
