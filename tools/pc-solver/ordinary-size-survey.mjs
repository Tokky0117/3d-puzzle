// Build a comparable first-pass dataset across every supported ordinary size.
// Each size and seed gets an isolated temporary sidecar and equal wall budget.
// Incomplete roots remain explicitly queued during the run, then the temporary
// database is removed. This is a survey, not a quality gate or a no-solution test.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openSearch} from './ordinary-persistent-search.mjs';
import {ordinaryBinaryKey,decodeOrdinaryAsset} from './ordinary-cache.mjs';
import {screen} from './ordinary-prune.mjs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';

const game=createNaturalGame();
const ms=Number(process.argv[2]??2000),first=Number(process.argv[3]??34301),seeds=Number(process.argv[4]??2);
assert(Number.isSafeInteger(ms)&&ms>0&&Number.isSafeInteger(first)&&first>=0&&first<=0xffffffff);
assert(Number.isSafeInteger(seeds)&&seeds>0&&first+seeds<=0x100000000);
const ranges={4:[3,5],5:[4,7],6:[5,9],7:[8,12],8:[10,16],9:[13,20],10:[16,25],11:[19,31],12:[23,36]};
function coverage(stage,path){
 const n=stage.n,cells=new Set(),blocks=new Set();let s=game.initial(stage),turns=0;
 const world=([x,y])=>{for(let i=0;i<turns;i++)[x,y]=[y,n-1-x];return y*n+x;};
 for(const a of path){
  const {start,state}=game.apply(s,a,{withStart:true});
  if(a.kind==='rotate')turns=(turns+a.d+4)%4;
  else for(const v of [s,start])for(const p of v.layers[0].blocks[a.i].cells)blocks.add(world(p));
  const [x,y]=start.ball.p;
  for(let row=y;row<=state.ball.p[1];row++)cells.add(world([x,row]));
  s=state;
 }
 assert(s.clear);
 const all=[...cells,...blocks],extent=values=>Math.max(...values)-Math.min(...values)+1;
 return {ballCells:cells.size,movedBlockCells:blocks.size,width:extent(all.map(p=>p%n)),height:extent(all.map(p=>Math.floor(p/n)))};
}
const dir=mkdtempSync(join(process.cwd(),'ordinary-size-survey-')),rows=[];
try{
 for(let n=4;n<=12;n++)for(let seed=first;seed<first+seeds;seed++){
  const db=join(dir,n+'-'+seed+'.sqlite'),s=openSearch(db,{heuristic:'support'});
  const [minPieces,maxPieces]=ranges[n],start=performance.now(),read=s.db.prepare('SELECT root,best,origin FROM jobs WHERE id=?');
  let index=0,slices=0,expanded=0,generated=0;
  const assets=[];
  try{
   while(performance.now()-start<ms){
    if(index===0||index%4!==0||slices>=8||!s.db.prepare("SELECT 1 FROM jobs WHERE status='queued' LIMIT 1").get()){
     const result=s.addLayouts({n,seed,minPieces,maxPieces,pairs:n>=7?1:4,qualityCap:0},index,1);
     generated+=result.attempted;index++;slices=0;continue;
    }
    const r=s.slice(128,{schedule:'priority',memoryNodes:30000});if(!r)break;
    slices++;expanded+=r.expanded;
    if(r.status!=='solved')continue;
    const row=read.get(r.id),key=Buffer.from(row.root).toString('latin1');
    const a=decodeOrdinaryAsset(key,row.best);
    const metric=screen(a.stage,a.shortest,50000);
    assets.push({shortest:a.shortest,screen:metric.status==='solved'?{
     essentialPieces:metric.essential.length,activePieces:metric.active.length,
     minimumSlides:metric.minSlides}:null,screenStatus:metric.status,
     occupiedCells:a.stage.layers[0].blocks.reduce((sum,b)=>sum+b.cells.length,0),
     pieces:a.stage.layers[0].blocks.length,holes:1,coverage:coverage(a.stage,a.path)});
   }
   const elapsed=Math.round(performance.now()-start),status=s.status();
   const queued=s.db.prepare("SELECT count(*) AS n FROM jobs WHERE status='queued'").get().n;
   const unsolvable=s.db.prepare("SELECT count(*) AS n FROM jobs WHERE status='unsolvable'").get().n;
   const solved=s.db.prepare("SELECT count(*) AS n FROM jobs WHERE status='solved'").get().n;
   assert.equal(assets.length,solved);
   assert.equal(status.nodes>=0,true);
   const row={n,seed,budgetMs:ms,elapsed,generated,expanded,solved,queued,unsolvable,
    nodeCapacity:n*n,assets};
   rows.push(row);console.log(JSON.stringify({...row,assets:undefined}));
  }finally{s.close();}
 }
 const summary=[];
 for(let n=4;n<=12;n++){
  const group=rows.filter(r=>r.n===n),assets=group.flatMap(r=>r.assets);
  const screened=assets.filter(a=>a.screenStatus==='solved');
  const lengths=assets.map(a=>a.shortest).sort((a,b)=>a-b);
  const sum=k=>group.reduce((total,r)=>total+r[k],0);
  const avg=(values)=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  summary.push({n,seeds:group.length,budgetMsPerSeed:ms,
   generated:sum('generated'),solved:sum('solved'),queued:sum('queued'),unsolvable:sum('unsolvable'),
   shortestMin:lengths[0]??null,shortestMedian:lengths.length?lengths[Math.floor(lengths.length/2)]:null,shortestMax:lengths.at(-1)??null,
   meanOccupiedFraction:+(avg(assets.map(a=>a.occupiedCells/(n*n)))??0).toFixed(4),
   screenSolved:screened.length,
   essentialPieceFraction:screened.length?+(screened.reduce((t,a)=>t+a.screen.essentialPieces,0)/screened.reduce((t,a)=>t+a.pieces,0)).toFixed(4):null,
   activePieceFraction:screened.length?+(screened.reduce((t,a)=>t+a.screen.activePieces,0)/screened.reduce((t,a)=>t+a.pieces,0)).toFixed(4):null,
   meanBallCoverage:avg(assets.map(a=>a.coverage.ballCells/(n*n))),
   meanPathWidth:avg(assets.map(a=>a.coverage.width/n)),
   meanPathHeight:avg(assets.map(a=>a.coverage.height/n))});
 }
 const output={version:1,node:process.version,platform:process.platform,heuristic:'support',schedule:'priority',summary,rows};
 if(process.argv[5])writeFileSync(process.argv[5],JSON.stringify(output,null,2)+'\n',{flag:'wx'});
}finally{rmSync(dir,{recursive:true,force:true});}
