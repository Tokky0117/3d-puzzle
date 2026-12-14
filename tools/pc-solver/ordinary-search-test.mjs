// Differential verification against official transitions; fixed work budgets
// are test budgets only. No depth limit in either new search mode.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {generateLayout,assetSettings} from './ordinary-assets.mjs';
import {ordinaryBinaryKey,solveCachedOrdinary,encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {successors,lowerBound,actionCode,officialWitness} from './ordinary-search-kernel.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {openSearch} from './ordinary-persistent-search.mjs';
import {reverseConstruct} from './ordinary-reverse-construction.mjs';
const game=createNaturalGame(),ranges={4:[3,5],6:[5,9],9:[13,20],12:[23,36]};
const n=Number(process.argv[2]??4),output=process.argv[3];assert.ok(ranges[n]);
const [minPieces,maxPieces]=ranges[n],settings=assetSettings({n,seed:34123,minPieces,maxPieces,pairs:2,qualityCap:0});
const dir=mkdtempSync(join(tmpdir(),'ordinary-search-test-')),roots=[];
function collect(index){generateLayout(index,settings,s=>{roots.push(s);return {status:'limit',path:[],visited:0};});}
function testEdges(root,cap=24){
 const nodes=[root],seen=new Set([ordinaryBinaryKey(root)]);let checked=0;
 for(let i=0;i<nodes.length&&i<cap;i++){
  const s=nodes[i],k=ordinaryBinaryKey(s),fast=new Map(successors(k).map(t=>[t.action,t]));
  assert.equal(fast.size,game.actions(s).length);
  for(const a of game.actions(s)){
   const r=game.apply(s,a),t=r.state,v=fast.get(actionCode(s,a));assert.ok(v);assert.equal(v.clear,t.clear);assert.equal(v.k,ordinaryBinaryKey(t));
   assert.ok(lowerBound(k)<=1+(v.clear?0:lowerBound(v.k)),'inconsistent relaxation');checked++;
   if(!t.clear&&!seen.has(v.k)&&nodes.length<cap){seen.add(v.k);nodes.push(t);}
  }
 }
 return checked;
}
function measure(fn){const t=performance.now(),v=fn();return {ms:performance.now()-t,...v};}
try{
 for(let i=0;i<4;i++)collect(i);
 assert.ok(roots.length>0);
 let edges=0;const results=[];
 for(const s of roots){
  const k=ordinaryBinaryKey(s);edges+=testEdges(s);
  const budget=n<=6?3000:1024;
  const legacy=measure(()=>solveCachedOrdinary(s,budget,{maxMoves:65533,learnBounds:false}));
  const zero=measure(()=>solveCompact(k,{budget,heuristic:false}));
  const pdb=measure(()=>solveCompact(k,{budget,heuristic:true}));
  const solved=[legacy.status==='solved'?legacy.path.length:null,zero.shortest??null,pdb.shortest??null].filter(x=>x!==null);
  assert.ok(solved.every(d=>d===solved[0]),'shortest mismatch');
  if(zero.status==='unsolvable'||pdb.status==='unsolvable')assert.equal(solved.length,0);
  const row={legacy:{status:legacy.status,ms:legacy.ms,expanded:legacy.expanded,shortest:legacy.status==='solved'?legacy.path.length:null},zero:{status:zero.status,ms:zero.ms,expanded:zero.expanded,visited:zero.visited,shortest:zero.shortest},pdb:{status:pdb.status,ms:pdb.ms,expanded:pdb.expanded,visited:pdb.visited,shortest:pdb.shortest}};
  results.push(row);
 }
 const report={n,roots:roots.length,edges,results};
 if(n===4){
  // Ring traps the ball under every rotation and cannot translate because
  // a ring cell would enter the ball. The entire reachable graph is finite.
  const trapped=game.initial({n:4,layers:[{holes:[[3,3]],blocks:[{fixed:false,cells:[[0,0],[1,0],[2,0],[0,1],[2,1],[0,2],[1,2],[2,2]]}],caves:[]}],ball:{z:0,p:[1,1]},waters:[],stones:[],winds:[]});
  const trap=ordinaryBinaryKey(trapped);assert.equal(game.solve(trapped,1000).status,'unsolvable');assert.equal(solveCompact(trap).status,'unsolvable');
  const chosen=roots.map(s=>({s,k:ordinaryBinaryKey(s),p:solveCompact(ordinaryBinaryKey(s),{budget:10000})})).find(x=>x.p.status==='solved'&&x.p.shortest>1&&x.p.expanded>1);
  assert.ok(chosen,'need a nontrivial fixture');
  const path=join(dir,'checkpoint.sqlite');let search=openSearch(path);
  assert.ok(search.enqueue(chosen.k,{fixture:'solved'}));assert.ok(search.enqueue(trap,{fixture:'trapped'}));
  const first=search.slice(1);assert.ok(['incomplete','witness-unproved'].includes(first.status));const before=search.status();assert.ok(before.frontier>0);search.close();
  search=openSearch(path);assert.deepEqual(search.status(),before);
  let slices=0;while(slices++<2000&&search.slice(16)){}
  assert.ok(slices<2000,'fixture did not finish');const final=search.status(),assets=[...search.exportSolved()];
  assert.equal(assets.length,1);assert.equal(assets[0].shortest,chosen.p.shortest);assert.equal(final.nodes,0);assert.ok(final.jobs.some(r=>r.status==='unsolvable'&&r.count===1));
  assert.equal(search.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');search.close();
  const constructed=reverseConstruct(chosen.k,chosen.p.codes,{steps:12,seed:34123});
  officialWitness(constructed.root,constructed.witness);
  const derived=solveCompact(constructed.root,{budget:10000});
  if(derived.status==='solved')assert.ok(derived.shortest<=constructed.witness.length);
  report.checkpoint={first,before,final,shortest:assets[0].shortest,slices};
  report.reverse={addedSteps:constructed.addedSteps,slides:constructed.slides,witness:constructed.witness.length,shortest:derived.shortest??null,status:derived.status};
  // Old cap and depth truncation: all attempted non-assets must be
  // recovered even if there is no corresponding old pending entry.
  const catalogue=join(dir,'old.sqlite'),cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
  const p=spawnSync(process.execPath,[cli,'--db',catalogue,'--count','4','--seed','34123','--pairs','4','--cap','32','--maxMoves','1'],{encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);const old=JSON.parse(p.stdout.trim().split('\n').at(-1)).summary;
  search=openSearch(join(dir,'migration.sqlite'),{catalogue});
  const recover=search.recover({limit:100});assert.equal(recover.layouts,4);assert.ok(recover.added>0);
  assert.ok(recover.added>old.pending,'depth-excluded roots were not recovered');assert.equal(search.recover({limit:100}).added,0);
  const guide=search.guide({size:4,limit:2,steps:4});assert.ok(guide.seeds>0);
  report.migration={old,recover,guide};search.close();
 }
 console.log(JSON.stringify(report));if(output)writeFileSync(output,JSON.stringify(report,null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}
