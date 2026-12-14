// Bounded scale benchmark: actual SQLite generation, not a quality screen.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {encodeOrdinaryAsset} from './ordinary-cache.mjs';
import {ordinaryClassCodec} from './ordinary-class-codec.mjs';
const n=Number(process.argv[2]??4),count=Number(process.argv[3]??8),output=process.argv[4];
const pieceRanges={4:[3,5],5:[4,7],6:[5,9],7:[8,12],8:[10,16],9:[13,20],10:[16,25],11:[19,31],12:[23,36]};
if(!pieceRanges[n]||!Number.isSafeInteger(count)||count<1||count>64)throw Error('bad scale parameters');
const [minPieces,maxPieces]=pieceRanges[n],seeds=[34121,34122],smoke=n>=7,caps=smoke?[256,1024]:[3000,12000],pairs=smoke?2:4,maxMoves=smoke?12:20;
const dir=mkdtempSync(join(tmpdir(),'ordinary-scale-'));
const cli=fileURLToPath(new URL('./ordinary-group-library-cli.mjs',import.meta.url));
const game=createNaturalGame(),results=[];
function run(args){
 const start=performance.now(),p=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',maxBuffer:64*1024*1024,timeout:240000});
 if(p.status!==0)throw Error(p.stderr||p.error||p.stdout);
 return {ms:performance.now()-start,rows:p.stdout.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x))};
}
try{
 for(const seed of seeds){
  let low=null;
  for(const cap of caps){
   const path=join(dir,seed+'-'+cap+'.sqlite');
   const first=run(['--db',path,'--n',String(n),'--minPieces',String(minPieces),'--maxPieces',String(maxPieces),'--minShape','1','--maxShape','4','--minDensity','0.5','--maxDensity','0.75','--seed',String(seed),'--count',String(count),'--pairs',String(pairs),'--cap',String(cap),'--maxMoves',String(maxMoves),'--groupSpan','1','--memoPreload','1']);
   const summary=first.rows.at(-1).summary,layouts=first.rows.slice(0,-1),counts={};
   assert.equal(summary.generated,count);assert.equal(layouts.length,count);
   let attempted=0,packingFailed=0;
   for(const l of layouts){
    attempted+=l.attempted;packingFailed+=Number(l.status==='packing-failed');
    for(const [k,v] of Object.entries(l.counts))counts[k]=(counts[k]??0)+v;
   }
   assert.equal(attempted,(counts.solved??0)+(counts.limit??0)+(counts['no-solution-within-depth']??0));
   const exported=run(['--db',path,'--exportLimit',String(count*pairs)]).rows;
   const assets=new Map(),histogram={},shapes=new Set();let maxKeyBytes=0;
   for(const a of exported){
    const b=encodeOrdinaryAsset(a.stage,a.path),codec=ordinaryClassCodec(b.key),k=codec.encode(b.key);
    assert.equal(a.stage.n,n);assert.equal(codec.decode(k),b.key);assert.ok(!assets.has(b.key));
    assert.equal(a.shortest,a.path.length);
    const h=a.stage.layers[0].holes[0];
    assert.ok(!a.stage.layers[0].blocks.some(p=>p.cells.some(q=>q[0]===h[0]&&q[1]===h[1])));
    assets.set(b.key,a.shortest);
    histogram[a.shortest]=(histogram[a.shortest]??0)+1;
    shapes.add(JSON.stringify(codec.groups.map(g=>[g.k,g.count])));
    maxKeyBytes=Math.max(maxKeyBytes,k.length);
   }
   assert.equal(assets.size,summary.totalAssets);
   // Independently call the existing official JS BFS, without shared cache,
   // on the longest and shortest saved assets. A limit is not a proof.
   const audit={confirmed:0,limited:0,visited:0};
   const samples=exported.length>1?[exported[0],exported.at(-1)]:exported;
   for(const a of samples){
    const p=game.solve(game.initial(a.stage),smoke?4096:24000,{maxMoves:a.shortest});
    audit.visited+=p.visited;
    if(p.status==='limit'){audit.limited++;continue;}
    assert.equal(p.status,'solved');assert.equal(p.path.length,a.shortest);audit.confirmed++;
   }
   const db=new DatabaseSync(path,{readOnly:true});
   assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
   const deferred=db.prepare('SELECT p.k,p.max_moves,p.cap,c.example FROM pending p JOIN classes c ON p.g=c.id').all();
   assert.equal(deferred.length,summary.pending);
   for(const p of deferred){
    const codec=ordinaryClassCodec(Buffer.from(p.example).toString('latin1')),k=Buffer.from(p.k).toString('latin1'),raw=codec.decode(k);
    assert.equal(raw.charCodeAt(0),n);assert.equal(codec.encode(raw),k);
    assert.equal(p.max_moves,maxMoves);assert.equal(p.cap,cap);
   }
   db.close();
   let comparison=null;
   if(low){
    assert.equal(attempted,low.attempted);assert.equal(packingFailed,low.packingFailed);
    let common=0,lowOnly=0,highOnly=0;
    for(const [k,d] of low.assets){if(assets.has(k)){assert.equal(assets.get(k),d);common++;}else lowOnly++;}
    for(const k of assets.keys())if(!low.assets.has(k))highOnly++;
    comparison={common,lowOnly,highOnly};
   }else low={assets,attempted,packingFailed};
   const row={n,seed,cap,elapsedMs:Math.round(first.ms),attempted,packingFailed,counts,summary,histogram,shapeCompositions:shapes.size,maxKeyBytes,pending:deferred.length,dbBytes:statSync(path).size,audit,comparison,integrity:'ok'};
   results.push(row);console.log(JSON.stringify(row));
  }
 }
 // Non-vacuous large-board round trip, including 2-byte class-local
 // anchor/orientation values for asymmetric shapes on sizes >=9.
 // A synthetic legal fixture is deliberately separate from random yield.
 let fixture=null;
 if(smoke){
  const blocks=[{fixed:false,cells:[[0,0],[1,0],[0,1]]}],used=new Set(blocks[0].cells.map(String));
  const target=Math.ceil(n*n*.6);
  for(let y=0;y<n-1&&used.size<target;y++)for(let x=0;x<n&&used.size<target;x++){
   if(used.has(String([x,y])))continue;
   const cells=[[x,y]];
   if(x+1<n&&!used.has(String([x+1,y]))&&used.size+2<=target){cells.push([x+1,y]);x++;}
   for(const p of cells)used.add(String(p));blocks.push({fixed:false,cells});
  }
  const stage={n,layers:[{holes:[[n-1,n-1]],blocks,caves:[]}],ball:{z:0,p:[0,n-1]},waters:[],stones:[],winds:[]};
  const proof=game.solve(game.initial(stage),1024,{maxMoves:1});
  assert.equal(proof.status,'solved');assert.equal(proof.path.length,1);
  const asset=encodeOrdinaryAsset(stage,proof.path),codec=ordinaryClassCodec(asset.key);
  assert.equal(codec.decode(codec.encode(asset.key)),asset.key);
  if(n>=9)assert.ok(codec.groups.some(g=>g.width===2),'wide encoding not exercised');
  const source=join(dir,'fixture.json'),dbPath=join(dir,'fixture.sqlite');
  writeFileSync(source,JSON.stringify({version:1,settings:{seed:0},rows:[{index:0,assets:[{id:'scale-fixture-'+n,stage,shortest:1,proof,quality:{status:'disabled'}}]}]}));
  const first=run(['--db',dbPath,'--importFile',source]).rows[0].importSummary;
  assert.equal(first.imported,1);assert.equal(first.reproved,1);
  const restored=run(['--db',dbPath,'--exportLimit','1']).rows[0];
  assert.equal(restored.shortest,1);assert.equal(encodeOrdinaryAsset(restored.stage,restored.path).key,asset.key);
  const db=new DatabaseSync(dbPath,{readOnly:true});
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');db.close();
  fixture={n,shortest:1,occupied:used.size,localKeyBytes:codec.length,wideGroups:codec.groups.filter(g=>g.width===2).length,integrity:'ok'};
  console.log(JSON.stringify({fixture}));
 }
 const aggregate=caps.map(cap=>{
  const rows=results.filter(r=>r.cap===cap),sum=f=>rows.reduce((s,r)=>s+f(r),0);
  const attempted=sum(r=>r.attempted),elapsedMs=sum(r=>r.elapsedMs),assets=sum(r=>r.summary.newAssets);
  return {n,cap,attempted,solved:sum(r=>r.counts.solved??0),limited:sum(r=>r.counts.limit??0),noSolutionWithinDepth:sum(r=>r.counts['no-solution-within-depth']??0),assets,elapsedMs,assetsPerSecond:assets*1000/elapsedMs,expanded:sum(r=>r.summary.expanded),dbReads:sum(r=>r.summary.dbReads),dbBytes:sum(r=>r.dbBytes),auditConfirmed:sum(r=>r.audit.confirmed),auditLimited:sum(r=>r.audit.limited)};
 });
 console.log(JSON.stringify({aggregate}));
 if(output)writeFileSync(output,JSON.stringify({version:1,platform:process.platform,node:process.version,n,count,pairs,maxMoves,seeds,caps,minPieces,maxPieces,fixture,scope:'Independent fresh DBs; same candidates within size/seed across caps. Generation time includes startup and writes. No quality screen. Depth-limited or capped is not global unsolvability. Official JS sample check is not independent Python proof.',results,aggregate},null,2)+'\n');
}finally{rmSync(dir,{recursive:true,force:true});}
