import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initialWaterStages as stages} from '../layered-test/initial-water-stages.mjs';
const legacy=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./ice-fixtures.mjs',import.meta.url))],{encoding:'utf8'}));
const r=(z=0)=>({kind:'rotate',z,d:1});
const paths=[[r()],[r(),r(),r(1),r(1)],[r()]];
console.log(JSON.stringify({cases:[...legacy.cases,...stages.map((stage,i)=>({stage,path:paths[i],checkSolve:true}))]}));
