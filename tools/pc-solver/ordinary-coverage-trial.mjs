import {readFileSync, writeFileSync} from 'node:fs';
import {createNaturalGame} from '../layered-test/natural-game.mjs';
import {generateLayout, geometryKey} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';

const n = Number(process.argv[2]);
const output = process.argv[3];
const limit = Number(process.argv[4] || 500);
const offset = Number(process.argv[5] || 0);
const settings = {4: [3, 5, 9], 5: [4, 7, 11], 6: [5, 9, 14]}[n];
if (!settings || !output) throw Error('usage: ordinary-coverage-trial.mjs SIZE OUTPUT [LIMIT [OFFSET]]');
const [minPieces, maxPieces, minimum] = settings;
const seed = 39137;
const game = createNaturalGame();

function geometryFamily(stage) {
  const variants = [];
  for (const reflected of [false, true]) {
    let blocks = stage.layers[0].blocks.map(b => ({cells: b.cells.map(([x,y]) => [reflected ? n-1-x : x,y])}));
    for (let turn = 0; turn < 4; turn++) {
      variants.push(geometryKey(n, blocks));
      blocks = blocks.map(b => ({cells: b.cells.map(([x,y]) => [n-1-y,x])}));
    }
  }
  return variants.sort()[0];
}

function measure(stage, path) {
  let state = game.initial(stage), turns = 0, rotations = 0, away = 0;
  const moved = new Set(), cells = new Set(), ballCells = new Set();
  const distance = s => s.ball.p.reduce((sum, coordinate, i) =>
    sum + Math.abs(coordinate - s.layers[0].holes[0][i]), 0);
  function add([x,y], ball = false) {
    for (let i = 0; i < turns; i++) [x,y] = [y,n-1-x];
    const key = y*n+x;
    cells.add(key);
    if (ball) ballCells.add(key);
  }
  add(state.ball.p, true);
  for (const action of path) {
    const {start, state: next} = game.apply(state, action, {withStart:true});
    if (action.kind === 'rotate') {
      turns = (turns + action.d + 4) % 4;
      rotations++;
    } else {
      moved.add(action.i);
      for (const frame of [state,start]) {
        for (const cell of frame.layers[0].blocks[action.i].cells) add(cell);
      }
    }
    const [x,y] = start.ball.p;
    for (let row = y; row <= next.ball.p[1]; row++) add([x,row], true);
    if (distance(next) > distance(state)) away++;
    state = next;
  }
  if (!state.clear) throw Error('Replay did not clear');
  return {total:stage.layers[0].blocks.length, moved:moved.size, cells:cells.size, ballCells:ballCells.size, rotations, away};
}

const oldStages = [];
for (const name of ['ordinary-calibration-v1', 'ordinary-order-trial-v1', 'priority-18']) {
  const data = JSON.parse(readFileSync(new URL('./joint-trials/'+name+'.json',import.meta.url), 'utf8'));
  const records = Array.isArray(data) ? data : data.groups.flatMap(g => g.candidates);
  oldStages.push(...records.map(c => c.stage).filter(s => s.n === n));
}
const known = new Set(oldStages.map(geometryFamily)), seen = new Set(), pool = [];
for (let index = offset; index < offset+limit; index++) {
  generateLayout(index,{n,minPieces,maxPieces,seed,pairs:4,qualityCap:0},state => {
    const root = ordinaryBinaryKey(state);
    if (seen.has(root)) return {status:'limit',visited:0};
    seen.add(root);
    const proof = solveCompact(root,{heuristic:'support',budget:6000});
    if (proof.status === 'solved' && proof.shortest >= minimum) {
      const {stage,path,shortest} = officialWitness(root,proof.codes);
      const family = geometryFamily(stage);
      if (!known.has(family)) pool.push({index,family,stage,path,shortest,metrics:measure(stage,path)});
    }
    return {status:'limit',visited:proof.visited};
  });
}
writeFileSync(output, JSON.stringify({seed,n,pool})+'\n');
console.log(n, pool.length, Object.fromEntries([...new Set(pool.map(c=>c.shortest))].sort((a,b)=>a-b).map(d=>[d,pool.filter(c=>c.shortest===d).length])));
