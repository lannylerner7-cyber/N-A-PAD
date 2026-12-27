import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once, EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import net from 'node:net';
import {WebSocket} from './vendor/ws/wrapper.mjs';

const {chromium}=await import(process.env.PAD_PLAYWRIGHT ? pathToFileURL(process.env.PAD_PLAYWRIGHT).href : 'playwright');
const cwd=fileURLToPath(new URL('.',import.meta.url));
async function wait(test,name,ms=9000){
 const end=Date.now()+ms;
 while(Date.now()<end){if(await test())return;await delay(20);}
 throw Error('Timed out: '+name);
}
async function port(){
 const s=net.createServer().listen(0,'127.0.0.1');await once(s,'listening');
 const number=s.address().port;await new Promise(resolve=>s.close(resolve));return number;
}
const service=await port(),diagnostics=await port(),root='http://127.0.0.1:'+service;
let host,browser,peer,beat,report;
let verifier='',code='',seq=0,paired=false,epoch=1,mode='attack',tackles=0,goals=0,pace=0,sprint=false;
const frames=[],events=[];
async function start(){
 host=spawn(process.execPath,['host.mjs'],{cwd,windowsHide:true,env:{...process.env,PAD_GAME_TOKEN:'',PAD_MODE:'hosted',PAD_PUBLIC_URL:root,PORT:String(service),HEALTH_PORT:String(diagnostics)},stdio:'ignore'});
 await wait(async()=>{try{return (await fetch(root+'/health')).ok}catch{return false}},'relay');
}
async function game(){
 peer=new WebSocket(root.replace('http:','ws:')+'/game',{headers:{'X-NA-Pad-Origin':root}});
 const send=v=>peer.send(JSON.stringify(v)+'\n');
 report=()=>send({type:'status',mode,epoch,paired,player:mode==='support'?'NAB-10':'NAB-07',helper:mode==='support'?'NAB-07':'',ack:seq,impact:tackles,goals,sprint,pace,paused:false});
 peer.on('message',raw=>{
   for(const line of raw.toString().trim().split('\n')){
     const p=JSON.parse(line);
     if(p.type==='host')code=p.code;
     if(p.type==='begin'){seq=0;paired=false;}
     if(p.type==='remember'){verifier=p.verifier;send({type:'padSaved',verifier});}
     if(p.type==='input'){paired=true;seq=p.seq;frames.push(p);events.push(...p.edges);report();}
     if(p.type==='end'){paired=false;seq=0;}
   }
 });
 // The first host frame can arrive in the same tick as the handshake.
 await once(peer,'open');
 send({type:'padIdentity',verifier});
 beat=setInterval(()=>{if(peer.readyState===1){send({type:'clock',stamp:Date.now()});report();}},30);
 await wait(()=>code,'pairing code');
}
async function stop(){
 clearInterval(beat);peer?.terminate();
 const finished=once(host,'exit');host.kill();await finished;code='';
}
try{
 await start();await game();
 browser=await chromium.launch({headless:true,executablePath:process.env.PAD_BROWSER || undefined,args:['--disable-gpu','--disable-background-timer-throttling']});
 const ctx=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await ctx.addInitScript(()=>{window.pulses=[];Object.defineProperty(navigator,'vibrate',{value:pattern=>{window.pulses.push(pattern);return true;}});});
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.goto(root,{waitUntil:'domcontentloaded',timeout:90000});
 await page.locator('#code').fill(code);await page.getByRole('button',{name:'Connect',exact:true}).tap();
 const online=()=>page.locator('body.online').waitFor({timeout:12000});
 await online();
 const token=await page.evaluate(()=>JSON.parse(localStorage.naPadEnrollment).token);
 assert.equal(createHash('sha256').update(token).digest('hex'),verifier);
 async function tapEdge(id,key){
   const start=events.length;await page.locator('#'+id).tap();
   await wait(()=>events.slice(start).some(e=>e.key===key && e.down),id+' down');
   if(key!=='pause')await wait(()=>events.slice(start).some(e=>e.key===key && !e.down),id+' up');
   assert.equal(events.slice(start).filter(e=>e.key===key && e.down).length,1);
 }
 if(process.env.PAD_PREVIEW)await page.screenshot({path:process.env.PAD_PREVIEW});
 for(const id of ['run','call','cross','pass','through','shoot','skill','pause'])await tapEdge(id,id);
 assert(events.some(e=>e.key==='skill' && e.move==='body'));
 mode='support';epoch++;report();await page.getByText('Receive',{exact:true}).waitFor();
 for(const id of ['call','pass','cross','through'])await tapEdge(id,id);
 await tapEdge('run','jump');
 assert(await page.locator('#shoot').isDisabled());
 mode='defense';epoch++;report();await page.getByText('Tackle',{exact:true}).waitFor();
 for(const [id,key] of [['pass','pass'],['shoot','shoot'],['through','through'],['skill','switch']])await tapEdge(id,key);
 assert(await page.locator('#cross').isDisabled());
 await tapEdge('run','jump');assert(await page.locator('#call').isDisabled());
 mode='loose';epoch++;report();await page.getByText('Pass',{exact:true}).waitFor();
 await tapEdge('run','jump');
 const cdp=await ctx.newCDPSession(page);
 const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
 const circle=(id,x,y)=>({id,x,y,radiusX:3,radiusY:3});
 const origin=circle(1,120,230);
 await touch('touchStart',[origin]);
 // Two simultaneous touches exercise the held sprint and circular movement.
 const sprintRect=await page.locator('#sprint').boundingBox();
 const shoulder=circle(2,sprintRect.x+sprintRect.width/2,sprintRect.y+sprintRect.height/2);
 await touch('touchStart',[origin,shoulder]);
 for(let n=0;n<16;n++){
   const theta=n*Math.PI/8;
   const start=frames.length;await touch('touchMove',[circle(1,120+70*Math.cos(theta),230-70*Math.sin(theta)),shoulder]);
   await wait(()=>frames.slice(start).some(f=>f.sprint && Math.abs(f.x-Math.cos(theta))<.04 && Math.abs(f.y-Math.sin(theta))<.04),'stick angle '+n);
 }
 // No new touchMove when the receiver takes possession. Both axes
 // and sprint must survive on the ordinary heartbeat alone.
 for(const nextMode of ['support','attack']){
   epoch++;mode=nextMode;report();
   const id=mode==='support'?'NAB-10':'NAB-07';
   await page.waitForFunction(id=>document.getElementById('roles').textContent===id,id);
   const start=frames.length;
   await wait(()=>frames.length>=start+3,'three fresh held-stick reports');
   for(const f of frames.slice(start,start+3)){
     assert(f.sprint && Math.abs(f.x-Math.cos(Math.PI/8))<.04 && Math.abs(f.y+Math.sin(Math.PI/8))<.04);
   }
   if(mode==='support')assert.equal((await page.locator('#roles').getAttribute('data-support')).trim(),'NAB-07');
 }
 for(const [distance,lo,hi] of [[2,0,.001],[22,.2,.5]]){
   const start=frames.length;await touch('touchMove',[circle(1,120+distance,230),shoulder]);
   await wait(()=>frames.slice(start).some(f=>f.sprint && f.x>=lo && f.x<=hi && f.y===0),'partial stick');
 }
 await touch('touchEnd',[]);await wait(()=>frames.at(-1).x===0&&!frames.at(-1).sprint,'neutral release');
 tackles++;report();await page.waitForFunction(()=>window.pulses.some(p=>JSON.stringify(p)==='[38,24,65]'));
 goals++;report();await page.waitForFunction(()=>window.pulses.some(p=>JSON.stringify(p)==='[45,45,95,45,140]'));
 sprint=true;pace=4.4;report();await page.waitForFunction(()=>window.pulses.includes(14));
 // Capture count after a few repeated status frames, ensuring one feedback pattern per event.
 await delay(180);assert.equal(await page.evaluate(()=>window.pulses.filter(p=>Array.isArray(p)).length),2);
 await page.reload();await online();
 clearInterval(beat);peer.terminate();code='';
 await wait(async()=>(await (await fetch(root+'/health')).json()).matchesConnected===0,'unregister closed match');
 await game();await online();await wait(()=>paired,'reconnected match ack');
 await stop();await start();await game();await online();await wait(()=>paired,'restarted match ack');
 await page.locator('#settings').tap();await page.locator('#forget').tap();
 assert.equal(await page.evaluate(()=>localStorage.getItem('naPadEnrollment')),null);
 await page.reload();await delay(900);assert.equal(await page.locator('body.online').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: manual enrollment, persisted token, auto-resume after reload and relay/game restart, forget, attack/support/defense/loose edges, call, runner, jump, 16 stick angles, dead zone, partial throw, sprint multitouch, held direction through handoff, release, tackle/goal/acceleration feedback.');
}finally{
 clearInterval(beat);peer?.terminate();
 if(browser)await browser.close();
 if(host?.exitCode===null)host.kill();
}
