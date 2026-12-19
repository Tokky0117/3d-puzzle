import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {generateLayout} from './ordinary-assets.mjs';
import {ordinaryBinaryKey} from './ordinary-cache.mjs';
import {solveCompact} from './ordinary-compact-solver.mjs';
import {officialWitness} from './ordinary-search-kernel.mjs';
import {screen} from './ordinary-prune.mjs';

const pieceCounts = {4: [3, 4, 5], 5: [4, 5, 7], 6: [5, 6, 8]};
const occupiedCells = {4: [8, 10, 12], 5: [13, 16, 19], 6: [18, 22, 27]};
const scenarios = ['shuffled', 'route-priority'];
const seed = 39211;
const pairs = 2;
const shortMax = 8;

// For each one-bend route, count pieces occupying its cells or able to
// slide into the cell beyond its bend to support the ball after a fall.
function routePriority(n, blocks, ball, hole) {
  if (ball[0] === hole[0] || ball[1] === hole[1]) return 0;
  const ids = new Map(blocks.flatMap((block, i) => block.cells.map(cell => [String(cell), i])));
  const slides = blocks.map((block, i) => [[1,0], [-1,0], [0,1], [0,-1]].flatMap(([dx,dy]) => {
    const cells = block.cells.map(([x,y]) => [x+dx,y+dy]);
    return cells.every(cell => cell.every(v => v >= 0 && v < n) && String(cell) !== String(ball)
      && (ids.get(String(cell)) ?? i) === i) ? cells.map(String) : [];
  }));
  function score(axis) {
    const bend = ball.slice();
    bend[axis] = hole[axis];
    const involved = new Set();
    function trace(from, to, direction) {
      const cell = from.slice();
      while (cell[direction] !== to[direction]) {
        cell[direction] += Math.sign(to[direction] - cell[direction]);
        const id = ids.get(String(cell));
        if (id !== undefined) involved.add(id);
      }
    }
    trace(ball, bend, axis);
    trace(bend, hole, 1-axis);
    const support = bend.slice();
    support[axis] += Math.sign(hole[axis] - ball[axis]);
    if (support[axis] >= 0 && support[axis] < n) {
      const key = String(support);
      for (const [i, cells] of slides.entries()) {
        if (ids.get(key) !== i && cells.includes(key)) involved.add(i);
      }
    }
    return involved.size;
  }
  return Math.max(score(0), score(1));
}

function classify(row, n, pieces) {
  if (row.status !== 'solved') {
    return row.status === 'unsolvable'
      ? {regular:'fail', introductory:'fail'}
      : {regular:'unknown', introductory:'unknown'};
  }
  const usesHalf = row.minDistinct === null ? 'unknown' : 2*row.minDistinct >= pieces ? 'pass' : 'fail';
  return {
    regular:row.shortest >= 2*n-1 ? usesHalf : 'fail',
    introductory:row.shortest <= shortMax ? usesHalf : 'fail'
  };
}

function survey(output, layouts, cap, sizes) {
  const groups = [], infeasible = [];
  for (const n of sizes) for (const pieces of pieceCounts[n]) for (const occupied of occupiedCells[n]) {
    const maxShape = 4;
    if (occupied > pieces*maxShape) {
      infeasible.push({n,pieces,occupied});
      continue;
    }
    const options = {n,seed,pairs,maxShape,minPieces:pieces,maxPieces:pieces,qualityCap:0,
      minDensity:(occupied-0.25)/(n*n),maxDensity:(occupied+0.25)/(n*n)};
    // Both rankings use the same packed layouts and budgets.
    const cached = new Map();
    for (const scenario of scenarios) {
      const rank = scenario === 'route-priority' ? {rankPair:(...args) => routePriority(n,...args)} : {};
      const rows = [], seen = new Set(), shortestHistogram = {};
      let packingFailed = 0, attempted = 0;
      for (let index = 0; index < layouts; index++) {
        const result = generateLayout(index,options,state => {
          attempted++;
          const root = ordinaryBinaryKey(state);
          if (seen.has(root)) return {status:'survey',visited:0};
          seen.add(root);
          assert.equal(state.layers[0].blocks.length,pieces);
          assert.equal(state.layers[0].blocks.reduce((sum,b) => sum+b.cells.length,0),occupied);
          if (!cached.has(root)) {
            const proof = solveCompact(root,{heuristic:'support',budget:cap,capacity:cap});
            const row = {status:proof.status};
            if (proof.status === 'solved') {
              const {stage,path,shortest} = officialWitness(root,proof.codes);
              const audit = screen(stage,shortest,cap,false,{distinct:true});
              assert(['solved','incomplete'].includes(audit.status),JSON.stringify(audit));
              Object.assign(row,{shortest,representative:new Set(path.filter(a => a.kind === 'move').map(a => a.i)).size,
                minDistinct:audit.minDistinct??null,auditLimit:audit.reason??null});
              assert(row.minDistinct === null || row.minDistinct <= row.representative);
            }
            cached.set(root,row);
          }
          const row = cached.get(root);
          rows.push({...row,...classify(row,n,pieces)});
          if (row.shortest !== undefined) shortestHistogram[row.shortest] = (shortestHistogram[row.shortest]??0)+1;
          return {status:'survey',visited:0};
        },rank);
        if (result.status === 'packing-failed') packingFailed++;
      }
      const count = predicate => rows.filter(predicate).length;
      const outcome = field => Object.fromEntries(['pass','fail','unknown'].map(status => [status,count(r => r[field] === status)]));
      const group = {n,pieces,occupied,scenario,packingFailed,attempted,duplicates:attempted-rows.length,
        unique:rows.length,unsolvable:count(r => r.status === 'unsolvable'),
        shortestUnknown:count(r => r.status === 'incomplete'),usageUnknown:count(r => r.minDistinct === null),
        shortProven:count(r => r.shortest <= shortMax),shortestHistogram,
        regular:outcome('regular'),introductory:outcome('introductory'),
        representativeOnlyRegular:count(r => r.shortest >= 2*n-1 && 2*r.representative >= pieces && r.regular === 'fail'),
        representativeOnlyIntroductory:count(r => r.shortest <= shortMax && 2*r.representative >= pieces && r.introductory === 'fail')};
      groups.push(group);
      console.log(JSON.stringify(group));
    }
  }
  const trial = JSON.parse(readFileSync(new URL('./joint-trials/ordinary-short-trial-v1.json',import.meta.url),'utf8'));
  const batch11 = trial.pairs.flatMap(pair => pair.stages.map(row => {
    const result = screen(row.stage,row.shortest,cap,false,{distinct:true});
    return {id:row.id,shortest:row.shortest,pieces:row.stage.layers[0].blocks.length,
      representative:row.metrics.moved,minDistinct:result.minDistinct??null,status:result.status};
  }));
  writeFileSync(output,JSON.stringify({version:1,seed,pairs,layouts,cap,shortMax,
    passRateDenominator:'unique candidate starts, including unknown outcomes',infeasible,groups,batch11},null,2)+'\n',{flag:'wx'});
}

const [output, layoutArg='20', capArg='50000', sizeArg] = process.argv.slice(2);
const layouts = Number(layoutArg), cap = Number(capArg);
const sizes = sizeArg ? [Number(sizeArg)] : [4,5,6];
if (!output || !Number.isSafeInteger(layouts) || layouts < 1 || layouts > 0xffffffff ||
    !Number.isSafeInteger(cap) || cap < 1 || sizes.some(n => !(n in pieceCounts))) {
  throw Error('usage: node ordinary-usage-survey.mjs OUTPUT [LAYOUTS_PER_PROFILE [SEARCH_CAP [SIZE]]]');
}
survey(output,layouts,cap,sizes);
