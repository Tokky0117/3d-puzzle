// Ice experiments, intentionally separate from the certified PC catalogue.
const corridor=Array.from({length:3},(_,y)=>Array.from({length:4},(_,x)=>[x,y])).flat();
const stage=(name,start)=>({name,n:4,start,waterEnabled:false,layers:[{holes:[[3,3]],blocks:[
 {fixed:true,cells:corridor.map(p=>p.slice())},{fixed:false,ice:true,cells:[[2,3]]}
]}]});
export const iceStages=[
 stage('氷試遊 A｜助走して破壊',[0,3]),
 stage('氷試遊 B｜隣接・移動と助走',[1,3]),
 {name:'氷試遊 C｜連続落下で破壊',n:4,start:[0,3],waterEnabled:false,layers:[
  {holes:[[1,3]],blocks:[]},{holes:[[0,1]],blocks:[]},{holes:[[0,1]],blocks:[{fixed:false,ice:true,cells:[[0,1]]}]}
 ]}
];
