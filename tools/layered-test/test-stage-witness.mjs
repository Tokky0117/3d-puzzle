import {readFileSync} from 'node:fs';
const read=name=>JSON.parse(readFileSync(new URL('../pc-solver/'+name,import.meta.url),'utf8'));
const candidates=[...read('dense-candidates.json').map(c=>({stage:c.stage,path:c.path,shortest:c.shortest})),read('dense-2layer-witness.json')];
// Ignore display name only; compare full geometry including mobility and piece order.
const geometry=s=>JSON.stringify([s.n,s.start,!!s.waterEnabled,s.layers.map(l=>[l.holes,l.blocks.map(b=>[!!b.fixed,b.cells])])]);
export function stageWitness(E,stage){
 const saved=candidates.find(c=>geometry(c.stage)===geometry(stage));
 if(!saved)return E.solve(E.initial(stage));
 return {status:'solved',path:saved.path??saved.witness,visited:null,proof:saved.shortest==null?'witness':'stored-dry-proof'};
}
