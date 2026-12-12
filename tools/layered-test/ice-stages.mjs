// Ice experiments, intentionally separate from the certified PC catalogue.
// A fixed corridor keeps the ball from reaching the goal without breaking ice.
const corridor=Array.from({length:3},(_,y)=>Array.from({length:4},(_,x)=>[x,y])).flat();
const stage=(name,start)=>({name,n:4,start,waterEnabled:false,layers:[{holes:[[3,3]],blocks:[
 {fixed:true,cells:corridor.map(p=>p.slice())},{fixed:true,ice:true,cells:[[2,3]]}
]}]});
export const iceStages=[
 stage('氷試遊 A｜助走して破壊',[0,3]),
 stage('氷試遊 B｜一度離れて助走',[1,3])
];
