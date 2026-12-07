function makeEngine(){
 const clone=s=>JSON.parse(JSON.stringify(s)), same=(a,b)=>a[0]===b[0]&&a[1]===b[1], dirs=[[0,-1],[1,0],[0,1],[-1,0]], inside=(s,p)=>p.every(v=>Number.isInteger(v)&&v>=0&&v<s.n), occupied=(layer,p,except=-1)=>layer.blocks.some((b,i)=>i!==except&&b.cells.some(c=>same(c,p))), hole=(l,p)=>l.holes.some(c=>same(c,p));
 function validate(s){if(!Number.isInteger(s.n)||s.n<2||!s.layers.length||s.ball.z!==0)throw Error("bad stage");for(const [z,l] of s.layers.entries()){if(!l.holes.length||(z===s.layers.length-1&&l.holes.length!==1)||l.holes.some(p=>!inside(s,p))||new Set(l.holes.map(String)).size!==l.holes.length)throw Error("bad holes");const all=l.blocks.flatMap(b=>b.cells);if(all.some(p=>!inside(s,p))||new Set(all.map(String)).size!==all.length)throw Error("bad blocks");for(const b of l.blocks){if(!b.cells.length)throw Error("empty block");let seen=[b.cells[0]];for(let i=0;i<seen.length;i++)for(const p of b.cells)if(!seen.some(q=>same(p,q))&&Math.abs(p[0]-seen[i][0])+Math.abs(p[1]-seen[i][1])===1)seen.push(p);if(seen.length!==b.cells.length)throw Error("disconnected block")}}if(!inside(s,s.ball.p)||occupied(s.layers[0],s.ball.p))throw Error("bad start");}
 function initial(stage){let s={n:stage.n,layers:clone(stage.layers),ball:{z:0,p:clone(stage.start)},reached:0,moves:0,clear:false};validate(s);if(settle(clone(s)).length)throw Error("unstable start");return s;}
 function settle(s){let events=[];while(!s.clear){const {z,p}=s.ball,l=s.layers[z];if(hole(l,p)){if(z===s.layers.length-1){s.clear=true;events.push({kind:"goal",state:clone(s)});break;}if(!occupied(s.layers[z+1],p)){s.ball.z++;s.reached=Math.max(s.reached,s.ball.z);events.push({kind:"fall",state:clone(s)});continue;}}let q=[p[0],p[1]+1];if(!inside(s,q)||occupied(l,q))break;s.ball.p=q;events.push({kind:"slide",state:clone(s)});}return events;}
 function act(s,a){if(s.clear||!Number.isInteger(a.z)||a.z<0||a.z>s.reached||a.z>=s.layers.length)return null;let t=clone(s),l=t.layers[a.z];if(a.kind==="rotate"&&(a.d===1||a.d===-1)){const rot=([x,y])=>a.d===1?[t.n-1-y,x]:[y,t.n-1-x];l.holes=l.holes.map(rot);l.blocks.forEach(b=>b.cells=b.cells.map(rot));if(t.ball.z===a.z)t.ball.p=rot(t.ball.p);}else if(a.kind==="move"&&Number.isInteger(a.i)&&Number.isInteger(a.d)&&dirs[a.d]){let b=l.blocks[a.i];if(!b||b.fixed)return null;let [dx,dy]=dirs[a.d],next=b.cells.map(([x,y])=>[x+dx,y+dy]);if(next.some(p=>!inside(t,p)||occupied(l,p,a.i)||(t.ball.z===a.z&&same(t.ball.p,p))))return null;b.cells=next;}else return null;t.moves++;const frames=[{kind:a.kind,state:clone(t)},...settle(t)];return {state:t,frames};}
 function actions(s){let a=[];for(let z=0;z<=s.reached;z++){for(const d of [-1,1])a.push({kind:"rotate",z,d});s.layers[z].blocks.forEach((b,i)=>{if(!b.fixed)for(let d=0;d<4;d++)a.push({kind:"move",z,i,d});});}return a;}
 function key(s){return JSON.stringify([s.ball,s.reached,s.clear,s.layers.map(l=>[l.holes.map(String).sort(),l.blocks.map(b=>b.cells.map(String).sort())])]);}
 function solve(start,cap=50000){let queue=[{s:clone(start),prev:-1,a:null}],seen=new Set([key(start)]);for(let i=0;i<queue.length;i++){let e=queue[i];if(e.s.clear){let path=[];while(e.prev>=0){path.unshift(e.a);e=queue[e.prev];}return {status:"solved",path,visited:seen.size};}for(const a of actions(e.s)){let r=act(e.s,a);if(!r)continue;let k=key(r.state);if(seen.has(k))continue;if(seen.size>=cap)return {status:"limit",visited:seen.size};seen.add(k);queue.push({s:r.state,prev:i,a});}}return {status:"unsolvable",visited:seen.size};}
 return {initial,act,solve,actions,clone,key,occupied,hole,settle};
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
    ]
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
    ]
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
    ]
  }
];
export {makeEngine,stages};
