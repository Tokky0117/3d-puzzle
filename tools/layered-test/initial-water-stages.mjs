// Fixed-water experiments. Not part of the certified catalogue.
// No insertion action; every starting water body is specified explicitly.
import {iceStages} from './ice-stages.mjs';
export const initialWaterStages=[
 {id:'fixed-water-flow-a',name:'初期水球 A｜流出',n:3,start:[0,2],waterEnabled:false,initialWaters:[{z:0,p:[1,2]}],layers:[{holes:[[2,2]],blocks:[]}]},
 {id:'fixed-water-rise-b',name:'初期水球 B｜落下と浮上',n:3,start:[0,2],waterEnabled:false,initialWaters:[{z:1,p:[0,2]}],layers:[{holes:[[1,2],[2,2]],blocks:[]},{holes:[[2,0]],blocks:[]}]},
 {...iceStages[0],id:'fixed-water-ice-c',name:'初期水球 C｜氷との共存',waterEnabled:false,initialWaters:[{z:0,p:[0,3]}]}
];
