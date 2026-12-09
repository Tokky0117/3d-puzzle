import {makeEngine,stages} from './engine.mjs';
import {generator as G} from './generator.mjs';
import {readFileSync} from 'node:fs';
const E=makeEngine(),data=JSON.parse(readFileSync(new URL('./generated-samples.json',import.meta.url),'utf8'));
let count=0;const ok=(v,m)=>{if(!v)throw Error(m);count++;};
for(const batch of data.batches){for(const a of batch.accepted){const s=E.initial(a.stage),sol=E.solve(s,batch.options.cap);ok(sol.status==='solved'&&sol.path.length===a.shortest,'minimum');const q=G.audit(a.stage,sol.path);ok(q.clear&&q.allHolesUsed&&q.supportedHoles.length<=1,'coverage');ok(batch.options.required.every(k=>q.counts[k]>0),'mechanic');if(batch.options.requireWaterAdvantage){const dry=E.solve(E.initial({...a.stage,waterEnabled:false}),batch.options.cap);ok(dry.status==='unsolvable'||dry.status==='solved'&&dry.path.length>sol.path.length,'water advantage');}}}
for(const st of stages.slice(6)){const sol=E.solve(E.initial(st));ok(sol.status==='solved'&&G.audit(st,sol.path).allHolesUsed,'playable samples');}
const a=G.generate(data.configs[0]),b=G.generate(data.configs[0]);ok(JSON.stringify(a)===JSON.stringify(b),'seed deterministic');
let invalid=false;try{G.generate({waterEnabled:false,depth:2,holesPerLayer:2});}catch(e){invalid=true;}ok(invalid,'impossible strict coverage config');
console.log('Generator assertions passed:',count);
