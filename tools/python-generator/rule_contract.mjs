// Assert the same explicit outcomes with the existing JS runtime.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createNaturalPhysics} from "../layered-test/natural-physics.mjs";
import {createNaturalGame} from "../layered-test/natural-game.mjs";
const cases=JSON.parse(readFileSync(new URL("./rule_contract_cases.json",import.meta.url),"utf8"));
const physics=createNaturalPhysics(),game=createNaturalGame(),results={};
for(const f of cases){
 const r=physics.settle(f.state),s=r.state;
 const events=[...new Set([...r.events.map(e=>e.kind),...r.proofEvents])].sort();
 const obs={ball:s.ball,ice:s.layers.map(l=>l.blocks.filter(b=>b.ice).map(b=>b.cells[0])),
  events,waters:s.waters,stones:s.stones,held:s.heldBy,support:s.riseSupport??null,failed:s.failed,clear:s.clear};
 assert.deepEqual(obs,f.expected,f.id);
 assert.ok(s.layers.flatMap(l=>l.blocks).filter(b=>b.ice).every(b=>b.fixed&&b.cells.length===1),f.id);
 results[f.id]={state:s,events};
}
const root=game.initial({n:4,ball:{z:0,p:[0,3]},waters:[],stones:[],winds:[],
 layers:[{holes:[[3,0]],blocks:[{fixed:true,ice:true,cells:[[2,2]]},{fixed:false,cells:[[1,2]]}],caves:[]},
 {holes:[[3,0]],blocks:[],caves:[]}]});
const moves=game.actions(root);
assert.ok(moves.every(a=>a.z===0));
assert.ok(!moves.some(a=>a.kind==="move"&&a.i===0));
assert.ok(!game.legal(root,{kind:"move",z:0,i:1,d:1}));
assert.ok(game.legal(root,{kind:"move",z:0,i:1,d:0}));
assert.deepEqual(game.apply(root,{kind:"rotate",z:0,d:1}).state.layers[1],root.layers[1]);
console.log(JSON.stringify(results));
