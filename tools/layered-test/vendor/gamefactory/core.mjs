// GameFactory reusable pure primitives, v0.1.0 (experimental).
// No game data, network, DOM or GameFactory runtime dependency.
export function clamp(value,min=0,max=1){return Math.max(min,Math.min(max,value));}

export function smoothstep(t){t=clamp(t);return t*t*(3-2*t);}

export function lerpVector(a,b,t){if(a.length!==b.length)throw RangeError("vector length mismatch");return a.map((v,i)=>v+(b[i]-v)*t);}

export function rotate2D(point,center,angle){const x=point[0]-center[0],y=point[1]-center[1],c=Math.cos(angle),s=Math.sin(angle);return [center[0]+x*c-y*s,center[1]+x*s+y*c];}

export function rollProgress(t,stop=true,ramp=.2){if(!(ramp>0&&ramp<=.5))throw RangeError("invalid ramp");t=clamp(t);const area=1-ramp/2-(stop?ramp/2:0);if(t<ramp)return t*t/(2*ramp*area);if(stop&&t>1-ramp)return 1-(1-t)*(1-t)/(2*ramp*area);return (t-ramp/2)/area;}

export function cardinalDrag(start,end,allowed,maxDistance=1){if(!(maxDistance>0&&Number.isFinite(maxDistance)))throw RangeError("invalid maxDistance");const dirs=[[0,-1],[1,0],[0,1],[-1,0]],x=end[0]-start[0],y=end[1]-start[1],d=Math.abs(x)>Math.abs(y)?(x>0?1:3):(y>0?2:0),progress=allowed[d]?clamp(x*dirs[d][0]+y*dirs[d][1],0,maxDistance):0;return {d,progress,dx:dirs[d][0]*progress,dy:dirs[d][1]*progress};}

export function createJsonStorage(storage,key){return {read(){if(!storage)return {status:"unavailable"};let raw;try{raw=storage.getItem(key);}catch{return {status:"unavailable"};}if(raw===null)return {status:"missing"};try{return {status:"ok",value:JSON.parse(raw)};}catch{return {status:"invalid"};}},write(value){let raw;try{raw=JSON.stringify(value);if(typeof raw!=="string")return {status:"invalid"};}catch{return {status:"invalid"};}if(!storage)return {status:"unavailable"};try{storage.setItem(key,raw);return {status:"ok"};}catch{return {status:"unavailable"};}}};}

export function orderedMoveEligibility(leadingFirst,{idOf,successorOf,canMove}){const eligible=new Map(),ids=new Set(leadingFirst.map(idOf));if(ids.size!==leadingFirst.length)throw Error("duplicate move id");for(const item of leadingFirst){const id=idOf(item),next=successorOf(item);if(next!==null&&next!==undefined&&(!ids.has(next)||!eligible.has(next)))throw Error("successor must precede follower");eligible.set(id,Boolean(canMove(item)&&(next===null||next===undefined||eligible.get(next))));}return eligible;}

export function directionalImpact({previousDirection,direction,blocked,breakable,allowedDirections}){return Boolean(blocked&&breakable&&previousDirection!==null&&previousDirection!==undefined&&previousDirection===direction&&allowedDirections.includes(direction));}

export function canRiseWithSupport({supported,opening,spaceFree}){return Boolean(supported&&opening&&spaceFree);}
