function makeEngine(){
 const clone=s=>JSON.parse(JSON.stringify(s)),same=(a,b)=>a[0]===b[0]&&a[1]===b[1],dirs=[[0,-1],[1,0],[0,1],[-1,0]],inside=(s,p)=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n),occupied=(l,p,except=-1)=>l.blocks.some((b,i)=>i!==except&&b.cells.some(c=>same(c,p))),hole=(l,p)=>l.holes.some(c=>same(c,p)),at=(a,z,p)=>a.z===z&&same(a.p,p),waterAt=(s,z,p)=>(s.waters||[]).find(w=>at(w,z,p));
 const poskey=(z,p)=>z+':'+p.join(','),waterKey=s=>(s.waters||[]).map(w=>poskey(w.z,w.p)).sort(),key=s=>JSON.stringify([s.ball,s.clear,!!s.waterEnabled,waterKey(s),s.layers.map(l=>[l.holes.map(String).sort(),l.blocks.map(b=>s.iceMode?[!!b.fixed,!!b.ice,b.cells.map(String).sort()]:b.cells.map(String).sort())])]);
 function validate(s){
  if(!Number.isInteger(s.n)||s.n<2||!Array.isArray(s.layers)||!s.layers.length||s.ball.z!==0)throw Error("bad stage");
  for(const [z,l] of s.layers.entries()){
   if(!l.holes.length||(z===s.layers.length-1&&l.holes.length!==1)||l.holes.some(p=>!inside(s,p))||new Set(l.holes.map(String)).size!==l.holes.length)throw Error("bad holes");
   const all=l.blocks.flatMap(b=>b.cells);if(all.some(p=>!inside(s,p))||new Set(all.map(String)).size!==all.length)throw Error("bad blocks");
   for(const b of l.blocks){if(b.ice!==undefined&&typeof b.ice!=="boolean")throw Error("bad ice flag");if(b.ice&&(b.fixed!==false||b.cells.length!==1))throw Error("ice must be a movable single cell");if(!b.cells.length)throw Error("empty block");let seen=[b.cells[0]];for(let i=0;i<seen.length;i++)for(const p of b.cells)if(!seen.some(q=>same(p,q))&&Math.abs(p[0]-seen[i][0])+Math.abs(p[1]-seen[i][1])===1)seen.push(p);if(seen.length!==b.cells.length)throw Error("disconnected block");}
  }
  if(!inside(s,s.ball.p)||occupied(s.layers[0],s.ball.p))throw Error("bad start");
 }
 function initialFormal(stage){if(!Array.isArray(stage.layers)||stage.layers.length>3||stage.n>12)throw Error('formal stage maximum 12x12, 3 layers');return initial(stage);}
 function initial(stage){let s={n:stage.n,layers:clone(stage.layers),ball:{z:0,p:clone(stage.start)},waters:[],waterEnabled:!!stage.waterEnabled,reached:0,moves:0,clear:false};validate(s);if(s.layers.some(l=>l.blocks.some(b=>b.ice)))s.iceMode=true;if(settle(clone(s)).length)throw Error("unstable start");return s;}
 // Determine all moves from the unchanged state. Direction is acyclic, so process leading water first.
 function plan(s,kind){
  const fall=kind==="fall",last=s.layers.length-1,waters=s.waters||[],map=new Map(waters.map(w=>[poskey(w.z,w.p),w])),eligible=new Map();
  const dest=o=>fall?{z:o.z+1,p:o.p.slice()}:{z:o.z,p:[o.p[0],o.p[1]+1]};
  const basic=o=>{if(fall&&!hole(s.layers[o.z],o.p))return false;let q=dest(o);return fall&&o.z===last||q.z<=last&&inside(s,q.p)&&!occupied(s.layers[q.z],q.p);};
  const ordered=waters.slice().sort((a,b)=>fall?b.z-a.z:b.p[1]-a.p[1]);
  for(const w of ordered){const q=dest(w),next=map.get(poskey(q.z,q.p));eligible.set(w.id,basic(w)&&(!next||eligible.get(next.id)===true));}
  let ball=basic(s.ball);
  if(fall&&ball){const q=dest(s.ball),below=map.get(poskey(q.z,q.p)),together=map.get(poskey(s.ball.z,s.ball.p));if(below&&!eligible.get(below.id)||together&&!eligible.get(together.id))ball=false;}
  return {kind,ball,water:waters.filter(w=>eligible.get(w.id)).map(w=>w.id),dest};
 }
 function apply(s,p){
  const moving=new Set(p.water),last=s.layers.length-1,events=[];
  s.waters=(s.waters||[]).flatMap(w=>{if(!moving.has(w.id))return [w];let q=p.dest(w);events.push({id:w.id,from:{z:w.z,p:w.p.slice()},to:q.z>last?null:q});return q.z>last?[]:[{id:w.id,...q}];});
  let ballMove=null;if(p.ball){let from=clone(s.ball),q=p.dest(s.ball);if(q.z>last){s.clear=true;ballMove={from,to:null};}else{s.ball=q;s.reached=Math.max(s.reached,q.z);ballMove={from,to:clone(q)};}}
  return {kind:p.ball?(s.clear?'goal':p.kind):'water-'+p.kind,state:clone(s),ballMove,waterMoves:events};
 }
 function canRise(s){let b=s.ball;return b.z>0&&!!waterAt(s,b.z,b.p)&&hole(s.layers[b.z-1],b.p)&&!occupied(s.layers[b.z-1],b.p);}
 function settle(s){
  s.waters??=[];const events=[],seen=new Set();let phase="fall",momentum=null;
  // Direction is transient within one automatic movement run, never carried
  // across player operations or inferred from rotation. Only the ball's
  // actual one-cell downward or horizontal movement creates impact.
  function breakIce(p){
   if(!s.iceMode||momentum!==p.kind||p.ball)return false;
   const q=p.dest(s.ball);
   if(p.kind==="fall"&&!hole(s.layers[s.ball.z],s.ball.p))return false;
   if(q.z>=s.layers.length||!inside(s,q.p))return false;
   const l=s.layers[q.z],i=l.blocks.findIndex(b=>b.ice&&b.cells.some(c=>same(c,q.p)));
   if(i<0)return false;
   const [ice]=l.blocks.splice(i,1);
   // A different obstruction (e.g. water support) must not count as impact.
   if(!plan(s,p.kind).ball){l.blocks.splice(i,0,ice);return false;}
   events.push({kind:"ice-break",state:clone(s),ballMove:null,waterMoves:[],iceBreak:{z:q.z,p:q.p.slice()}});
   momentum=null;return true;
  }
  while(!s.clear){
   const k=phase+(s.iceMode?String(momentum):"")+key(s);if(seen.has(k)){let e=Error("automatic movement cycle");e.code="CYCLE";throw e;}seen.add(k);
   if(phase==="fall"){
    const p=plan(s,"fall");
    if(breakIce(p))continue;
    if(p.ball)momentum="fall";
    else if(momentum==="fall")momentum=null;
    if(p.ball||p.water.length){events.push(apply(s,p));continue;}
    phase="slide";continue;
   }
   if(phase==="slide"){
    const p=plan(s,"slide");
    if(breakIce(p)){phase="fall";continue;}
    momentum=p.ball?"slide":null;
    if(p.ball||p.water.length){events.push(apply(s,p));phase="fall";continue;}
    phase="rise";continue;
   }
   if(canRise(s)){momentum=null;let from=clone(s.ball);s.ball.z--;events.push({kind:"rise",state:clone(s),ballMove:{from,to:clone(s.ball)},waterMoves:[]});continue;}
   const p=plan(s,"slide");if(p.ball||p.water.length){momentum=p.ball?"slide":null;events.push(apply(s,p));phase="fall";continue;}break;
  }return events;
 }
 function legal(s,a){
  if(s.clear||!a||!Number.isInteger(a.z)||a.z<0||a.z>=s.layers.length||a.z>s.ball.z)return false;
  const l=s.layers[a.z];if(a.kind==="rotate")return a.d===1||a.d===-1;
  if(a.kind==="insert")return !!s.waterEnabled&&a.z===0&&inside(s,a.p)&&hole(l,a.p)&&!occupied(l,a.p)&&!waterAt(s,0,a.p);
  if(a.kind!=="move"||!Number.isInteger(a.i)||!Number.isInteger(a.d)||!dirs[a.d])return false;
  const b=l.blocks[a.i];if(!b||b.fixed)return false;const [dx,dy]=dirs[a.d];return b.cells.map(([x,y])=>[x+dx,y+dy]).every(p=>inside(s,p)&&!occupied(l,p,a.i)&&!at(s.ball,a.z,p)&&!waterAt(s,a.z,p));
 }
 function tryAct(s,a){if(!legal(s,a))return {status:"illegal"};let t=clone(s);t.waters??=[];const l=t.layers[a.z];
  if(a.kind==="rotate"){const rot=([x,y])=>a.d===1?[t.n-1-y,x]:[y,t.n-1-x];l.holes=l.holes.map(rot);l.blocks.forEach(b=>b.cells=b.cells.map(rot));if(t.ball.z===a.z)t.ball.p=rot(t.ball.p);for(const w of t.waters)if(w.z===a.z)w.p=rot(w.p);}
  else if(a.kind==="move"){const [dx,dy]=dirs[a.d];l.blocks[a.i].cells=l.blocks[a.i].cells.map(([x,y])=>[x+dx,y+dy]);}
  else t.waters.push({id:Math.max(0,...t.waters.map(w=>w.id))+1,z:0,p:a.p.slice()});
  t.moves++;const first={kind:a.kind,state:clone(t),ballMove:null,waterMoves:[]};
  try{return {status:"ok",state:t,frames:[first,...settle(t)]};}catch(e){if(e.code==="CYCLE")return {status:"cycle"};throw e;}
 }
 function act(s,a){const r=tryAct(s,a);return r.status==="ok"?r:null;}
 function actions(s){if(s.clear)return [];let a=[];for(let z=0;z<=s.ball.z;z++){for(const d of [-1,1])a.push({kind:"rotate",z,d});s.layers[z].blocks.forEach((b,i)=>{if(!b.fixed)for(let d=0;d<4;d++)a.push({kind:"move",z,i,d});});}if(s.waterEnabled)for(const p of s.layers[0].holes)a.push({kind:"insert",z:0,p:p.slice()});return a.filter(x=>legal(s,x));}
 function solve(start,cap=50000){if(!Number.isInteger(cap)||cap<1)throw Error("bad cap");let queue=[{s:clone(start),prev:-1,a:null}],seen=new Set([key(start)]),cycles=0,limited=false;for(let i=0;i<queue.length;i++){let e=queue[i];if(e.s.clear){let path=[];while(e.prev>=0){path.unshift(e.a);e=queue[e.prev];}return {status:"solved",path,visited:seen.size,cycles};}for(const a of actions(e.s)){let r=tryAct(e.s,a);if(r.status==="cycle"){cycles++;continue;}if(r.status!=="ok")continue;let k=key(r.state);if(seen.has(k))continue;if(seen.size>=cap){limited=true;continue;}seen.add(k);queue.push({s:r.state,prev:i,a});}if(limited)return {status:"limit",visited:seen.size,cycles};}return {status:"unsolvable",visited:seen.size,cycles};}
 return {initial,initialFormal,act,tryAct,legal,solve,actions,clone,key,occupied,hole,settle,plan,canRise,waterAt};
}
const stages=[
  {
    "name": "01｜回転",
    "n": 4,
    "start": [
      0,
      3
    ],
    "layers": [
      {
        "holes": [
          [
            3,
            0
          ]
        ],
        "blocks": []
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "02｜積み木と隠れた穴",
    "n": 4,
    "start": [
      1,
      3
    ],
    "layers": [
      {
        "holes": [
          [
            1,
            1
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                1,
                1
              ],
              [
                2,
                1
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                0,
                2
              ],
              [
                0,
                3
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "03｜階層連動",
    "n": 4,
    "start": [
      1,
      3
    ],
    "layers": [
      {
        "holes": [
          [
            1,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                2,
                1
              ],
              [
                2,
                2
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            1,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": true,
            "cells": [
              [
                3,
                1
              ],
              [
                3,
                2
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            3,
            3
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                3,
                3
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                0,
                2
              ],
              [
                0,
                3
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "04｜6×6表示検証",
    "n": 6,
    "start": [
      0,
      5
    ],
    "layers": [
      {
        "holes": [
          [
            5,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": true,
            "cells": [
              [
                1,
                1
              ],
              [
                2,
                1
              ],
              [
                2,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                4,
                4
              ],
              [
                5,
                4
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "05｜8×8表示検証",
    "n": 8,
    "start": [
      0,
      7
    ],
    "layers": [
      {
        "holes": [
          [
            7,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": true,
            "cells": [
              [
                1,
                1
              ],
              [
                2,
                1
              ],
              [
                2,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                6,
                6
              ],
              [
                7,
                6
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "06｜水球・浮上検証",
    "n": 3,
    "start": [
      2,
      2
    ],
    "layers": [
      {
        "holes": [
          [
            0,
            2
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                1,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                1
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            2,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                2,
                1
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                1,
                2
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": true
  },
  {
    "name": "07｜自動生成・積み木",
    "n": 3,
    "start": [
      2,
      2
    ],
    "layers": [
      {
        "holes": [
          [
            1,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                1,
                1
              ],
              [
                2,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                0
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "08｜自動生成・多層",
    "n": 3,
    "start": [
      1,
      2
    ],
    "layers": [
      {
        "holes": [
          [
            2,
            1
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                1,
                1
              ],
              [
                2,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                2
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            0,
            2
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                2,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                1,
                0
              ],
              [
                0,
                0
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            2,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": true,
            "cells": [
              [
                2,
                2
              ],
              [
                2,
                1
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "name": "09｜自動生成・水球",
    "n": 3,
    "start": [
      2,
      2
    ],
    "layers": [
      {
        "holes": [
          [
            2,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                0,
                2
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                1,
                1
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            2,
            2
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                0,
                1
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                1,
                2
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": true
  },
  {
    "name": "10｜自動生成・複数穴と浮上",
    "n": 3,
    "start": [
      2,
      2
    ],
    "layers": [
      {
        "holes": [
          [
            2,
            1
          ],
          [
            2,
            0
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                1,
                0
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                1,
                1
              ]
            ]
          }
        ]
      },
      {
        "holes": [
          [
            2,
            2
          ]
        ],
        "blocks": [
          {
            "fixed": true,
            "cells": [
              [
                1,
                1
              ]
            ]
          },
          {
            "fixed": true,
            "cells": [
              [
                1,
                2
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": true
  },
  {
    "name": "11｜5×5・高密度",
    "n": 5,
    "start": [
      4,
      4
    ],
    "layers": [
      {
        "holes": [
          [
            3,
            1
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                0,
                1
              ],
              [
                0,
                2
              ],
              [
                0,
                3
              ],
              [
                1,
                3
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                3
              ],
              [
                4,
                1
              ],
              [
                4,
                2
              ],
              [
                4,
                3
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                1,
                1
              ],
              [
                1,
                2
              ],
              [
                2,
                2
              ],
              [
                2,
                3
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                0
              ],
              [
                1,
                0
              ],
              [
                2,
                0
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                0
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                1
              ],
              [
                3,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                2,
                4
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                4
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  },
  {
    "layers": [
      {
        "blocks": [
          {
            "cells": [
              [
                1,
                0
              ],
              [
                1,
                1
              ],
              [
                2,
                0
              ],
              [
                2,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                2
              ],
              [
                2,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                2,
                4
              ],
              [
                3,
                3
              ],
              [
                3,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                1
              ],
              [
                4,
                0
              ],
              [
                4,
                1
              ],
              [
                5,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                5
              ],
              [
                2,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                2
              ],
              [
                4,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                0
              ],
              [
                0,
                1
              ],
              [
                0,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                2
              ],
              [
                5,
                3
              ],
              [
                5,
                4
              ],
              [
                5,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                3
              ],
              [
                0,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                3
              ],
              [
                4,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                3
              ]
            ],
            "fixed": false
          }
        ],
        "holes": [
          [
            1,
            5
          ]
        ]
      }
    ],
    "n": 6,
    "name": "12｜6×6・高密度 A",
    "start": [
      4,
      5
    ],
    "waterEnabled": false
  },
  {
    "layers": [
      {
        "blocks": [
          {
            "cells": [
              [
                2,
                2
              ],
              [
                3,
                2
              ],
              [
                3,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                0
              ],
              [
                3,
                1
              ],
              [
                4,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                4
              ],
              [
                2,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                2
              ],
              [
                4,
                3
              ],
              [
                5,
                3
              ],
              [
                5,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                5
              ],
              [
                1,
                5
              ],
              [
                2,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                0
              ],
              [
                0,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                2,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                2
              ],
              [
                0,
                3
              ],
              [
                0,
                4
              ],
              [
                1,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                0
              ],
              [
                5,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                4
              ],
              [
                4,
                4
              ],
              [
                4,
                5
              ]
            ],
            "fixed": false
          }
        ],
        "holes": [
          [
            0,
            0
          ]
        ]
      }
    ],
    "n": 6,
    "name": "13｜6×6・高密度 B",
    "start": [
      3,
      5
    ],
    "waterEnabled": false
  },
  {
    "layers": [
      {
        "blocks": [
          {
            "cells": [
              [
                3,
                4
              ],
              [
                3,
                5
              ],
              [
                4,
                3
              ],
              [
                4,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                3
              ],
              [
                5,
                4
              ],
              [
                5,
                5
              ],
              [
                6,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                2
              ],
              [
                5,
                2
              ],
              [
                6,
                1
              ],
              [
                6,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                6
              ],
              [
                4,
                6
              ],
              [
                4,
                7
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                2
              ],
              [
                1,
                1
              ],
              [
                1,
                2
              ],
              [
                2,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                6,
                5
              ],
              [
                7,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                5
              ],
              [
                2,
                5
              ],
              [
                2,
                6
              ],
              [
                2,
                7
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                7,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                0
              ],
              [
                5,
                0
              ],
              [
                6,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                3
              ],
              [
                0,
                4
              ],
              [
                1,
                3
              ],
              [
                2,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                6,
                6
              ],
              [
                7,
                6
              ],
              [
                7,
                7
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                7,
                3
              ],
              [
                7,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                0
              ],
              [
                2,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                6,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                1
              ],
              [
                3,
                2
              ],
              [
                4,
                1
              ],
              [
                5,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                7
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                7
              ],
              [
                1,
                7
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                6
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                6
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                7,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                7,
                0
              ]
            ],
            "fixed": false
          }
        ],
        "holes": [
          [
            7,
            7
          ]
        ]
      }
    ],
    "n": 8,
    "name": "14｜8×8・高密度",
    "start": [
      6,
      7
    ],
    "waterEnabled": false
  },
  {
    "name": "15｜6×6・2階層",
    "n": 6,
    "start": [
      3,
      5
    ],
    "layers": [
      {
        "blocks": [
          {
            "cells": [
              [
                2,
                2
              ],
              [
                3,
                2
              ],
              [
                3,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                0
              ],
              [
                3,
                1
              ],
              [
                4,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                4
              ],
              [
                2,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                4,
                2
              ],
              [
                4,
                3
              ],
              [
                5,
                3
              ],
              [
                5,
                4
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                1,
                3
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                5
              ],
              [
                1,
                5
              ],
              [
                2,
                5
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                0
              ],
              [
                0,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                2,
                0
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                0,
                2
              ],
              [
                0,
                3
              ],
              [
                0,
                4
              ],
              [
                1,
                2
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                5,
                0
              ],
              [
                5,
                1
              ]
            ],
            "fixed": false
          },
          {
            "cells": [
              [
                3,
                4
              ],
              [
                4,
                4
              ],
              [
                4,
                5
              ]
            ],
            "fixed": false
          }
        ],
        "holes": [
          [
            0,
            0
          ]
        ]
      },
      {
        "holes": [
          [
            2,
            3
          ]
        ],
        "blocks": [
          {
            "fixed": false,
            "cells": [
              [
                0,
                2
              ],
              [
                0,
                3
              ],
              [
                1,
                1
              ],
              [
                1,
                2
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                1,
                3
              ],
              [
                2,
                3
              ],
              [
                3,
                3
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                4,
                2
              ],
              [
                4,
                3
              ],
              [
                5,
                2
              ],
              [
                5,
                3
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                5,
                0
              ],
              [
                5,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                0
              ],
              [
                1,
                0
              ],
              [
                2,
                0
              ],
              [
                2,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                4
              ],
              [
                3,
                5
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                3,
                1
              ],
              [
                3,
                2
              ],
              [
                4,
                0
              ],
              [
                4,
                1
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                0,
                4
              ],
              [
                0,
                5
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                4,
                4
              ],
              [
                4,
                5
              ]
            ]
          },
          {
            "fixed": false,
            "cells": [
              [
                2,
                2
              ]
            ]
          }
        ]
      }
    ],
    "waterEnabled": false
  }
];
export {makeEngine,stages};
