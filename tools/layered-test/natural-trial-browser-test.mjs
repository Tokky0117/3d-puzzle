import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createTrialEngine} from './natural-trial.mjs';
import {naturalTrialStages} from './natural-trial-stages.mjs';
import {learningTrialStages as archivedLearningStages,learningTrialReveal as archivedLearningReveal} from './learning-trial-b3.mjs';
import {learningTrialStages,learningTrialReveal} from './learning-trial-b11.mjs';
import {ordinarySelectedStages} from './ordinary-selected-stages.mjs';
import {createNaturalGame} from './natural-game.mjs';
import {makeView} from './gamefactory-graphics.mjs';
import {stages as legacyStages,makeEngine} from './engine.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE??'playwright');
const engine=createTrialEngine();
const catalogue=JSON.parse(readFileSync(new URL('./natural-generated-stages.json',import.meta.url),'utf8'));
let simulateUpdate=false;
const server=createServer((request,response)=>{
 const prefix='/tools/layered-test/';
 const pathname=new URL(request.url,'http://localhost').pathname;
 if(!pathname.startsWith(prefix)){response.writeHead(404).end();return;}
 const root=new URL('./',import.meta.url);
 const file=new URL(pathname.slice(prefix.length)||'index.html',root);
 if(!file.href.startsWith(root.href)){response.writeHead(404).end();return;}
 const mime=file.pathname.endsWith('.svg')?'image/svg+xml':
  /\.[m]?js$/.test(file.pathname)?'text/javascript':
  file.pathname.endsWith('.webmanifest')?'application/manifest+json':'text/html; charset=utf-8';
 response.setHeader('Content-Type',mime);
 try{let body=readFileSync(file);if(simulateUpdate&&file.pathname.endsWith('/sw.js'))body=body.toString().replace(/(const VERSION = '[^']+)'/,"$1-test'");if(simulateUpdate&&file.pathname.endsWith('/index.html'))body=body.toString().replace(/(data-pwa-cache="[^"]+)"/,'$1-test"').replace(/(試作 \d+)(<\/h1>)/,'$1 更新テスト$2');response.end(body);}catch{response.statusCode=404;response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/tools/layered-test/';
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE??await (await import('@sparticuz/chromium')).default.executablePath();
const browser=await chromium.launch({executablePath,headless:true,
 args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const touch=process.env.TRIAL_TOUCH==='1';
const context=await browser.newContext({
 viewport:touch?{width:390,height:844}:{width:430,height:800},
 isMobile:touch,hasTouch:touch,serviceWorkers:'allow',
});
const page=await context.newPage();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const input=touch?await context.newCDPSession(page):null;
async function drag([x,y],[endX,endY]){
 if(!input){
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(endX,endY,{steps:4});await page.mouse.up();
  return;
 }
 const send=(type,touchPoints)=>input.send('Input.dispatchTouchEvent',{type,touchPoints});
 await send('touchStart',[{x,y,id:1}]);
 for(let i=1;i<=6;i++)await send('touchMove',[{x:x+(endX-x)*i/6,y:y+(endY-y)*i/6,id:1}]);
 await send('touchEnd',[]);
}
await page.addInitScript(()=>{
 const frame=window.requestAnimationFrame.bind(window);
 window.requestAnimationFrame=callback=>frame(t=>callback(t*50));
});
const ready=()=>page.waitForFunction(()=>!document.querySelector('#reset').disabled&&document.querySelector('#stage').options.length>0);
function layer(){
 return page.locator('#wheeltrack button[aria-pressed="true"]').getAttribute('aria-label').then(label=>Number(label.match(/^\d+/)[0])-1);
}
async function selectLayer(state,z){
 if(state.layers.length===1)return;
 let current=await layer();
 while(current!==z){
  await page.locator('#wheeltrack button[aria-pressed="true"]').focus();
  await page.keyboard.press(current<z?'ArrowDown':'ArrowUp');
  current+=current<z?1:-1;
  assert.equal(await layer(),current);
 }
}
async function action(state,a){
 await ready();
 await selectLayer(state,a.z);
 const board=await page.locator('#board').boundingBox();
 let from,to;
 if(a.kind==='rotate'){
  const turn=await page.locator('#turn').boundingBox();
  const x=turn.x+turn.width/2,y=turn.y+turn.height/2;
  from=[x,y];to=[x-a.d*board.width*.34,y];
 }else{
  const camera=makeView(state.n,state.layers.length-1);
  const [x,y]=state.layers[a.z].blocks[a.i].cells[0];
  const delta=[[0,-1],[1,0],[0,1],[-1,0]][a.d];
  const screen=(x,y)=>camera.point(x,y,1).map((v,i)=>[board.x,board.y][i]+v*board.width/320);
  from=screen(x+.5,y+.5);to=screen(x+.5+.92*delta[0],y+.5+.92*delta[1]);
 }
 await drag(from,to);
 const next=engine.act(state,a).state;
 await page.waitForFunction(moves=>document.querySelector('#moves').textContent===moves+'手'&&!document.querySelector('#reset').disabled,next.moves,{timeout:6500});
 return next;
}
try{
 for(const stage of naturalTrialStages){
  await page.goto(url+'?stage='+stage.id);
  await ready();
  assert.ok(await page.locator('#water').isHidden());
  const proof=catalogue.find(batch=>batch.id===stage.source.batch).stages[stage.source.puzzle-1];
  let state=engine.initialFormal(stage);
  if(state.layers.length>1){
   const wheel=await page.locator('#wheel').boundingBox();
   const x=wheel.x+wheel.width/2,y=wheel.y+wheel.height/2;
   await drag([x,y],[x,y-(touch?40:30)]);
   assert.equal(await layer(),1);
   assert.ok(await page.locator('#turn').isDisabled());
  }
  for(const a of proof.path) state=await action(state,a);
  assert.match(await page.locator('#result').textContent(),/クリア.*★★★/);
  await page.reload();await ready();
  assert.match(await page.locator('#evaluation').textContent(),new RegExp('自己ベスト '+stage.shortest+'手'));
  console.log(stage.id,'cleared and persisted');
 }
 await page.goto(url+'?stage=natural-freeze-wind-1');await ready();
 let state=engine.initialFormal(naturalTrialStages.find(stage=>stage.id==='natural-freeze-wind-1'));
 state=await action(state,{kind:'rotate',z:0,d:1});
 await page.locator('#savepoint').click();
 state=await action(state,{kind:'rotate',z:0,d:1});
 assert.match(await page.locator('#status').textContent(),/詰み状態/);
 assert.ok(await page.locator('#turn').isDisabled());
 assert.equal(await page.locator('#undo').count(),0);
 await page.locator('#restorepoint').click();
 assert.equal(await page.locator('#moves').textContent(),'1手');
 assert.ok(await page.locator('#turn').isEnabled());
 await page.locator('#reset').click();
 assert.equal(await page.locator('#moves').textContent(),'0手');
 await page.waitForFunction(()=>navigator.serviceWorker.controller);
 await context.setOffline(true);
 await page.goto(url+'?stage=natural-ice-2');await ready();
 assert.match(await page.locator('#stage option:checked').textContent(),/氷の出口/);
 await context.setOffline(false);
 await page.locator('#stage').selectOption('0');await ready();
 const legacy=makeEngine();
 state=legacy.initialFormal(legacyStages[0]);
 for(const a of legacy.solve(state).path)state=await action(state,a);
 assert.match(await page.locator('#result').textContent(),/クリア/);
 await page.goto(url);await ready();
 assert.equal(await page.locator('#stage option').count(),ordinarySelectedStages.length);
 assert.match(await page.locator('#stage option:checked').textContent(),/Lv\.28/);
 assert.ok(await page.locator('#targetmoves').isHidden());
 assert.equal(await page.locator('#stage optgroup').getAttribute('label'),'採用ステージ');

 const current=learningTrialStages[0],shortest=learningTrialReveal[current.id].shortest;
 await page.goto(url+'?stage='+current.id);await ready();
 assert.equal(await page.locator('#stage optgroup[label="通常4×4〜6×6（第11回）"] option').count(),learningTrialStages.length);
 assert.equal(await page.locator('#targetmoves').textContent(),'／最短 '+shortest+'手');
 assert.ok(await page.locator('#showsolution').isHidden());
 const game=createNaturalGame(),proof=game.solve(game.initial(current),20000);
 assert.equal(proof.status,'solved');
 assert.equal(proof.path.length,shortest);
 state=engine.initialFormal(current);
 for(const a of proof.path)state=await action(state,a);
 assert.match(await page.locator('#result').textContent(),/最短達成/);
 const rate=async fun=>{
  await page.locator('#trialfeedback').click();
  await page.locator('#funrating').selectOption(fun);
  await page.locator('#clearrating').selectOption('3');
  await page.locator('#optimalrating').selectOption('4');
  await page.locator('#feedbackform button[type=submit]').click();
 };
 await rate('4');
 await page.reload();await ready();
 await rate('5');
 await page.locator('#trialexport').click();
 const currentExport=JSON.parse(await page.locator('#exporttext').inputValue());
 assert.deepEqual(currentExport,{
  version:2,protocol:{shortestVisible:true,solutionVisible:false},batch:11,
  records:{[current.id]:{
   firstClear:{moves:shortest,path:proof.path,optimal:true},
   rating:{fun:5,clearDifficulty:3,optimalDifficulty:4,note:'',ratingSchema:2},
  }},
 });
 await page.locator('#closeexport').click();
 await page.locator('#cataloguetoggle').click();await ready();
 assert.equal(await page.locator('#stage option').count(),ordinarySelectedStages.length);
 assert.ok(await page.locator('#targetmoves').isHidden());
 await page.locator('#cataloguetoggle').click();await ready();
 assert.equal(await page.locator('#targetmoves').textContent(),'／最短 '+shortest+'手');
 const trial=archivedLearningStages[0],target=archivedLearningReveal[trial.id].shortest;
 await page.goto(url+'?stage='+trial.id);await ready();
 await page.locator('#showsolution').click();
 assert.ok(await page.locator('#solutiondialog').isVisible());
 assert.equal(await page.locator('#solutionsteps li').count(),target);
 assert.equal(await page.locator('#moves').textContent(),'0手');
 assert.match(await page.locator('#solutiontitle').textContent(),new RegExp('最短解：'+target+'手'));
 await page.locator('#solutionclose').click();
 state=engine.initialFormal(trial);
 for(const a of archivedLearningReveal[trial.id].path)state=await action(state,a);
 assert.match(await page.locator('#result').textContent(),/最短達成/);
 await page.locator('#trialfeedback').click();
 assert.ok(await page.locator('#feedbackdetails').isHidden());

 await page.locator('#feedbackclose').click();
 await rate('4');
 await page.locator('#trialfeedback').click();
 assert.ok(await page.locator('#feedbackdetails').isVisible());
 assert.match(await page.locator('#revealsummary').textContent(),/最短/);
 await page.locator('#feedbackclose').click();
 await page.locator('#trialexport').click();
 assert.ok(await page.locator('#exportdialog').isVisible());
 const exported=JSON.parse(await page.locator('#exporttext').inputValue());
 assert.equal(exported.records[trial.id].rating.optimal,true);
 assert.equal(exported.records[trial.id].rating.solutionViewedBeforeRating,true);
 assert.ok(exported.records[trial.id].visits.some(v=>v.events.some(e=>e.type==='solution-revealed'&&e.payload.beforeRating)));
 assert.equal(exported.records[trial.id].rating.trialProtocol,3);
 assert.equal(exported.batch,3);assert.equal(exported.records[trial.id].rating.batch,3);
 await page.locator('#copyfeedback').click();
 await page.waitForFunction(()=>document.querySelector('#exportstatus').textContent.length>0);
 await page.locator('#closeexport').click();
 assert.equal(await page.evaluate(()=>{const e=new Event('gesturestart',{cancelable:true});document.dispatchEvent(e);return e.defaultPrevented;}),true);
 assert.equal(await page.evaluate(()=>{const e=new Event('touchmove',{cancelable:true,bubbles:true});Object.defineProperty(e,'touches',{value:[{},{}]});document.querySelector('#board').dispatchEvent(e);return e.defaultPrevented;}),true);
 await page.waitForFunction(()=>navigator.serviceWorker.controller);
 await page.locator('#reset').click();
 await page.locator('#savepoint').click();
 const originalHeading=await page.locator('h1').textContent();
 simulateUpdate=true;
 await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
 await page.locator('#pwa-update').waitFor({state:'visible',timeout:30000});
 assert.equal(await page.locator('h1').textContent(),originalHeading);
 await page.locator('#pwa-update').click();await ready();
 assert.equal(await page.locator('h1').textContent(),originalHeading+' 更新テスト');
 assert.ok(await page.locator('#restorepoint').isEnabled());
 await context.setOffline(true);await page.reload();await ready();
 assert.equal(await page.locator('h1').textContent(),originalHeading+' 更新テスト');
 await context.setOffline(false);
 assert.deepEqual(errors,[]);
 console.log('Existing path: drag, stack wheel, clear, persisted rating, checkpoint restore, reset, offline, legacy and learning catalogue verified ('+(touch?'touch':'mouse')+')');
}finally{await browser.close();server.close();}
