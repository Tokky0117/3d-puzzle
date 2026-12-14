// Node.js CLI: one immutable JSON shard per layout, safely resumable.
import {mkdirSync,readFileSync,writeFileSync,linkSync,unlinkSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {assetSettings,generateLayout} from './ordinary-assets.mjs';
const args=process.argv.slice(2),opts={};let out='ordinary-assets-output',from=0,count=100;
if(args.includes('--help')){console.log('node ordinary-assets-cli.mjs --out DIR --from 0 --count 100 [--n 4 --seed 34121 --pairs 8 --cap 5000 --qualityCap 5000 --maxMoves 26 --minPieces 3 --maxPieces 5 --minShape 1 --maxShape 4 --minDensity 0.5 --maxDensity 0.75]');process.exit(0);}
const allowed=new Set(Object.keys(assetSettings()));
for(let i=0;i<args.length;i+=2){
 const name=args[i].replace(/^--/,''),v=args[i+1];
 if(!args[i].startsWith('--')||v===undefined||v.startsWith('--'))throw Error('expected --option value');
 if(name==='out')out=v;else if(name==='from')from=Number(v);else if(name==='count')count=Number(v);else if(allowed.has(name))opts[name]=Number(v);else throw Error('unknown option '+name);
}
if(!Number.isSafeInteger(from)||from<0||!Number.isSafeInteger(count)||count<1||from+count>0xffffffff)throw Error('invalid index range');
const settings=assetSettings(opts),manifest={version:1,settings};
mkdirSync(out,{recursive:true});
function publish(path,value){
 const tmp=path+'.tmp-'+process.pid;writeFileSync(tmp,JSON.stringify(value)+'\n',{flag:'wx'});
 try{linkSync(tmp,path);}finally{unlinkSync(tmp);}
}
const manifestPath=join(out,'manifest.json');
if(!existsSync(manifestPath)){try{publish(manifestPath,manifest);}catch(e){if(e.code!=='EEXIST')throw e;}}
if(JSON.stringify(JSON.parse(readFileSync(manifestPath,'utf8')))!==JSON.stringify(manifest))throw Error('output settings mismatch; use another directory');
const counts={};let reused=0,generated=0,searchVisited=0,qualityVisited=0;
for(let i=from;i<from+count;i++){
 const path=join(out,'layout-'+String(i).padStart(10,'0')+'.json');let row;
 if(existsSync(path)){row=JSON.parse(readFileSync(path,'utf8'));if(row.index!==i||!Array.isArray(row.assets))throw Error('invalid shard '+path);reused++;}
 else{
  row=generateLayout(i,settings);
  try{publish(path,row);generated++;}catch(e){if(e.code!=='EEXIST')throw e;row=JSON.parse(readFileSync(path,'utf8'));reused++;}
 }
 for(const [k,v] of Object.entries(row.counts))counts[k]=(counts[k]??0)+v;
 if(row.status==='packing-failed')counts[row.status]=(counts[row.status]??0)+1;
 searchVisited+=row.searchVisited??0;qualityVisited+=row.qualityVisited??0;
 console.log(JSON.stringify({index:i,status:row.status,counts:row.counts,generated,reused}));
}
console.log(JSON.stringify({summary:{from,count,generated,reused,counts,searchVisited,qualityVisited}}));
