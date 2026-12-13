import { performance } from 'node:perf_hooks';
import { createNaturalGame } from './natural-game.mjs';
import { largeBoardFixture } from './natural-game-test.mjs';

const [size, depth, cap, mode = 'load', output] = process.argv.slice(2);
const [n, layers, limit] = [size, depth, cap].map(Number);
if(![n,layers,limit].every(Number.isInteger)||n<6||n>12||layers<1||layers>5||limit<0||
   !['load','solve','mixed'].includes(mode)||mode==='mixed'&&(n<8||layers<4)||
   output!==undefined&&output!=='--rust-input'){
 throw Error('Usage: node natural-game-benchmark.mjs <size 6–12> <layers 1–5> <cap> [load|solve|mixed] [--rust-input]');
}
const state=largeBoardFixture(n,layers,mode);
if(output==='--rust-input'){
 console.log(JSON.stringify([{state,cap:limit}]));
}else{
 const game=createNaturalGame();
 const root=game.initial(state);
 const start=performance.now();
 const result=game.solve(root,limit);
 console.log(JSON.stringify({
  n,layers,cap:limit,mode,status:result.status,moves:result.path.length,
  visited:result.visited,expanded:result.expanded,ms:Math.round(performance.now()-start),
  peakRssMiB:Math.round(process.resourceUsage().maxRSS/1024),
 }));
}
