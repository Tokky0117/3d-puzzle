import {createLayeredGridPhysics,sameCell as same,insideGrid as inside,occupiedCell as occupied,holeAt as hole,atCell as at,supportingBodyAt as waterAt,positionKey as poskey} from './vendor/gamefactory/grid-physics.mjs';
function makeEngine(){
 const clone=s=>JSON.parse(JSON.stringify(s)),dirs=[[0,-1],[1,0],[0,1],[-1,0]];
 const waterKey=s=>(s.waters||[]).map(w=>poskey(w.z,w.p)).sort(),key=s=>JSON.stringify([s.ball,s.clear,!!s.waterEnabled,waterKey(s),s.layers.map(l=>[l.holes.map(String).sort(),l.blocks.map(b=>s.iceMode?[!!b.fixed,!!b.ice,b.cells.map(String).sort()]:b.cells.map(String).sort())])]);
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
 function initial(stage){let s={n:stage.n,layers:clone(stage.layers),ball:{z:0,p:clone(stage.start)},waters:[],waterEnabled:!!stage.waterEnabled,reached:0,moves:0,clear:false};validate(s);
  if(Object.hasOwn(stage,'initialWaters')){
   if(s.waterEnabled||!Array.isArray(stage.initialWaters))throw Error('invalid initial water mode');
   const used=new Set();
   for(const [i,w] of stage.initialWaters.entries()){
    if(!w||!Number.isInteger(w.z)||w.z<0||w.z>=s.layers.length||!inside(s,w.p)||occupied(s.layers[w.z],w.p))throw Error('invalid initial water');
    const k=poskey(w.z,w.p);if(used.has(k))throw Error('duplicate initial water');used.add(k);
    s.waters.push({id:i+1,z:w.z,p:w.p.slice()});
   }
  }
  if(s.layers.some(l=>l.blocks.some(b=>b.ice)))s.iceMode=true;if(settle(clone(s)).length)throw Error("unstable start");return s;}
 // Game rules select the reusable layered-grid physics preset.
 const {plan,canRise,settle}=createLayeredGridPhysics({
  clone,key,slideDelta:[0,1],allowsFall:(s,o)=>hole(s.layers[o.z],o.p),
  allowsExit:()=>true,allowsRise:(s,b)=>hole(s.layers[b.z-1],b.p),
  impactEnabled:s=>!!s.iceMode,isBreakable:b=>!!b.ice,impactDirections:['fall','slide'],
  breakEvent:(s,q,copy)=>({kind:"ice-break",state:copy(s),ballMove:null,waterMoves:[],iceBreak:{z:q.z,p:q.p.slice()}})
 });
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
