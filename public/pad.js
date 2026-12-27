const $=id=>document.getElementById(id);
const base={sprint:[13.5,20,1],through:[81,30,1],pass:[70,52,1],shoot:[91,52,1],skill:[81,74,1],cross:[59,28,1],run:[54,51,1],call:[61,74,1]};
const groups={'Turns':{spin:'Roulette (near a marker)'},'Feints':{body:'Body feint',fakepass:'Pass feint'},'Close-control touches':{cushion:'Directional cushion'},'Advanced moves':{fakeshot:'Fake shot and exit'}};
const defaults={mirror:false,dead:.12,sensitivity:1,sprintMode:'hold',outer:false,click:false,layout:base,slots:{tap:'body',up:'spin',left:'fakepass',right:'fakeshot',down:'cushion'}};
let lastAcceleration=-Infinity;
let cfg=JSON.parse(JSON.stringify(defaults));
try{const saved=JSON.parse(localStorage.naPad||'{}');cfg={...cfg,...saved,layout:{...cfg.layout,...saved.layout},slots:{...cfg.slots,...saved.slots}}}catch{}
const touches=new Map();let connectedAt=0, acknowledged=false;let stick=null,x=0,y=0,sprint=false,outer=false,edges=[],socket=null,paired=false,seq=0,epoch=-1,mode='loose',impact=null,lastSkill='',audio,notifyTimer;
function note(t){$('message').textContent=t;clearTimeout(notifyTimer);notifyTimer=setTimeout(()=>$('message').textContent='',1700)}
function save(){try{localStorage.naPad=JSON.stringify(cfg)}catch{}layout()}
function layout(){document.body.classList.toggle('mirrored',cfg.mirror);$('stick').style.setProperty('--sx',cfg.mirror?'73%':'27%');
 for(const id of Object.keys(base)){const a=cfg.layout[id],b=$(id),size=Number(a[2]);const width=id==='sprint'?43:({run:17,call:17,cross:17,through:22,skill:22,shoot:24.5,pass:24.5}[id]);const unit=Math.min(innerWidth,innerHeight)/100;
 const margin=Math.min(49,50*width*size*unit/innerWidth+1);const h=Math.min(49,50*(id==='sprint'?11.3:width)*size*unit/innerHeight+1);
 const X=cfg.mirror?100-a[0]:a[0];b.style.setProperty('--x',Math.max(margin,Math.min(100-margin,X))+'%');b.style.setProperty('--y',Math.max(h,Math.min(100-h,a[1]))+'%');b.style.setProperty('--size',size);b.style.setProperty('--diam',width+'vmin');}}
function edge(key,down,move=''){if(paired && epoch>=0){if(edges.length>=24){leave();return;}edges.push({key,down,move,epoch});}}
function pulse(ms,force=false){const ok=navigator.vibrate?.(ms);if(force || !ok){$('pad').classList.add('hit');setTimeout(()=>$('pad').classList.remove('hit'),130)}
 if(cfg.click && audio?.state==='running'){const o=audio.createOscillator(),g=audio.createGain();g.gain.value=.025;o.frequency.value=190;o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.025)}}
function sprintUI(){$('sprint').classList.toggle('on',sprint||outer);$('sprint').setAttribute('aria-pressed',String(sprint||outer))}
function centre(){x=y=0;stick=null;outer=false;$('stick').style.cssText='';$('stick').firstElementChild.style.cssText='';if(cfg.sprintMode==='toggle')sprint=false;sprintUI();layout()}
function reset(){edges=[];touches.clear();sprint=false;centre();document.querySelectorAll('.control.on').forEach(b=>b.classList.remove('on'));edge('clear',true)}
function leave(){
 $('roles').textContent='';delete $('roles').dataset.support;
 const old=socket;
 socket=null;paired=false;acknowledged=false;epoch=-1;impact=null;reset();
 document.body.classList.remove('online');
 if(old && old.readyState===WebSocket.OPEN)old.send(JSON.stringify({type:'leave'}));
 if(old && old.readyState<2)old.close(1000,'Controller left');
}
let resumeTimer, suspended=false, retryDelay=700, savedToken='';
try { savedToken=JSON.parse(localStorage.getItem('naPadEnrollment') || '{}').token || ''; } catch {}
function remember(token) {
 savedToken=token;
 try {
   if(token)localStorage.setItem('naPadEnrollment',JSON.stringify({version:1,token}));
   else localStorage.removeItem('naPadEnrollment');
 } catch {note('Pairing lasts for this visit');}
}
function scheduleResume() {
 clearTimeout(resumeTimer);
 if(!savedToken || socket || suspended || document.hidden || !$('pair').open || $('code').value)return;
 resumeTimer=setTimeout(()=>{
   if(!socket && !document.hidden && !suspended && !$('code').value)connect('',savedToken);
 },retryDelay);
 retryDelay=Math.min(8000,retryDelay*2);
}
function lost(msg){
 leave();$('pairStatus').textContent=msg;
 if(!$('pair').open&&!document.hidden&&!$('prefs').open)$('pair').showModal();
 scheduleResume();
}
function transmit(){
 if(!paired || socket?.readyState!==WebSocket.OPEN)return;
 if(socket.bufferedAmount>8192){lost('Connection delayed. Pair again.');return}
 socket.send(JSON.stringify({type:'input',seq:++seq,x,y,sprint:sprint||outer,edges:edges.splice(0)}));
}
function connect(code,token=''){
 clearTimeout(resumeTimer);
 leave();const endpoint=new URL('/control',location.href);
 endpoint.protocol=location.protocol==='https:'?'wss:':'ws:';
 const ws=new WebSocket(endpoint);socket=ws;
 $('pairStatus').textContent='Connecting to Windows…';
 ws.onopen=()=>{
   if(socket!==ws)return;
   seq=0;
   ws.send(JSON.stringify(token?{type:'pair',token}:{type:'pair',code,remember:true}));
   // WebSocket preserves order. Send a neutral first frame without waiting for the reply.
   ws.send(JSON.stringify({type:'input',seq:++seq,x:0,y:0,sprint:false,edges:[]}));
 };
 ws.onclose=e=>{if(socket===ws)lost(e.reason||'Connection closed. Pair again.')};
 ws.onerror=()=>{if(socket===ws)$('pairStatus').textContent='Could not reach the Windows controller.'};
 ws.onmessage=event=>{
   if(socket!==ws)return;
   let state;try{state=JSON.parse(event.data)}catch{lost('Invalid response from Windows.');return}
   if(state.type==='remembered' && paired && /^[a-f0-9]{64}$/.test(state.token)){remember(state.token);return}
   if(state.type==='paired'){if(!token && savedToken)remember('');$('code').value='';retryDelay=700;paired=true;connectedAt=performance.now();acknowledged=false;transmit();return}
   if(state.type!=='status'||!paired)return;
   if(!state.paired){if(acknowledged || performance.now()-connectedAt>8000)lost('Windows cleared the controls. Pair again.');return}
   if(!acknowledged && !(state.ack>0))return;
   if(!acknowledged){acknowledged=true;$('pair').close();document.body.classList.add('online')}
   epoch=state.epoch;mode=state.mode;
   const next={tackles:state.impact || 0, goals:state.goals || 0, sprint:!!state.sprint, pace:state.pace || 0};
   if(impact && next.goals>impact.goals)pulse([45,45,95,45,140],true);
   else if(impact && next.tackles>impact.tackles)pulse([38,24,65],true);
   else if(impact && next.sprint && next.pace>=4 && impact.pace<4 && performance.now()-lastAcceleration>1200){
     pulse(14);lastAcceleration=performance.now();
   }
   impact=next;
   $('shoot').textContent=mode==='defense'?'Tackle':'Shoot';
   $('pass').textContent=mode==='defense'?'Press':'Pass';
   $('through').textContent=mode==='defense'?'Help':'Through';
   const support=mode==='support',attacking=mode==='attack';
   $('cross').disabled=!(attacking || support);
   $('call').disabled=!(attacking || support);
   $('run').textContent=attacking?'Run':'Jump';
   $('run').setAttribute('aria-label',attacking?'Send runner':'Jump for header');
   $('call').textContent=support?'Back':'Call';
   $('call').setAttribute('aria-label',support?'Return to ball carrier':'Select runner');
   $('pass').textContent=support?'Receive':mode==='defense'?'Press':'Pass';
   $('shoot').disabled=support || mode==='loose';
   $('through').disabled=mode==='loose';
   $('skill').disabled=support;
   const roles=$('roles');
   roles.textContent=state.player||'';
   if(state.helper && state.helper!==state.player)roles.dataset.support='   '+state.helper;
   else delete roles.dataset.support;
   if(state.skill && state.skill!==lastSkill){lastSkill=state.skill;note(Object.assign({},...Object.values(groups))[lastSkill]||lastSkill)}
   $('skill').textContent=mode==='defense'||mode==='loose'?'Switch':'Skill';
   $('pause').textContent=state.paused?'▶':'Ⅱ';
   $('pause').setAttribute('aria-label',state.paused?'Resume match':'Pause match');
   $('pass').setAttribute('aria-label',support?'Call for pass':mode==='defense'?'Hold to press':'Pass');
   $('through').setAttribute('aria-label',mode==='defense'?'Hold for teammate press':'Through ball');
 };
}
setInterval(transmit,40);
let stickFrame=0;
function queueStickFrame(){
 if(stickFrame)return;
 stickFrame=requestAnimationFrame(()=>{stickFrame=0;transmit()});
}
const zone=$('zone');
zone.onpointerdown=e=>{if(stick)return;zone.setPointerCapture(e.pointerId);const r=zone.getBoundingClientRect();stick={id:e.pointerId,cx:e.clientX,cy:e.clientY};$('stick').style.left=e.clientX-r.left+'px';$('stick').style.top=e.clientY-r.top+'px';};
zone.onpointermove=e=>{
 if(e.pointerId!==stick?.id)return;
 const dx=e.clientX-stick.cx,dy=e.clientY-stick.cy;
 const distance=Math.hypot(dx,dy);
 const ring=$('stick'), knob=ring.firstElementChild;
 const ratio=Math.min(1,distance/Math.max(1,ring.offsetWidth*.35));
 const magnitude=Math.min(1,Math.max(0,(ratio-cfg.dead)/(1-cfg.dead))*cfg.sensitivity);
 const directionX=distance?dx/distance:0, directionY=distance?dy/distance:0;
 x=directionX*magnitude;y=-directionY*magnitude;
 const travel=(ring.offsetWidth-knob.offsetWidth)*.5*ratio;
 knob.style.setProperty('--dx',directionX*travel+'px');knob.style.setProperty('--dy',directionY*travel+'px');
 outer=cfg.outer && ratio>(outer ? .88 : .94);
 if(!magnitude && cfg.sprintMode==='toggle')sprint=false;
 sprintUI();queueStickFrame();
};
zone.onpointerup=zone.onlostpointercapture=zone.onpointercancel=e=>{if(e.pointerId===stick?.id){centre();transmit()}};
for(const id of Object.keys(base)){const b=$(id);
 b.onpointerdown=e=>{
   if(b.disabled || [...touches.values()].some(t=>t.id===id))return;
   b.setPointerCapture(e.pointerId);
   const key=id==='run' && mode!=='attack'?'jump':id;
   touches.set(e.pointerId,{id,key,startX:e.clientX,startY:e.clientY,mode,epoch});b.classList.add('on');
   if(id==='sprint'){sprint=cfg.sprintMode==='toggle'?!sprint:true;sprintUI();if(sprint)navigator.vibrate?.(12)}
   else if(id==='skill'){if(mode!=='attack'){edge('switch',true);edge('switch',false)}}
   else edge(key,true,id==='through'?mode:'');
   transmit();
 };
 const finish=(e,cancelled)=>{
   const t=touches.get(e.pointerId);if(!t || t.id!==id)return;
   touches.delete(e.pointerId);b.classList.remove('on');
   if(id==='sprint'){if(cancelled || cfg.sprintMode==='hold')sprint=false;sprintUI()}
   else if(t.epoch===epoch && t.mode===mode){
     if(id==='skill'){
       if(!cancelled && t.mode==='attack'){
         const dx=e.clientX-t.startX,dy=e.clientY-t.startY;
         const slot=Math.hypot(dx,dy)<Math.max(12,b.offsetWidth*.18)?'tap':Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up');
         if(cfg.slots[slot]){edge('skill',true,cfg.slots[slot]);edge('skill',false)}
       }
     }else if(cancelled && id==='shoot')edge('clear',true,'shoot');
     else edge(t.key,false);
   }
   transmit();
 };
 b.onpointerup=e=>finish(e,false);
 b.onlostpointercapture=b.onpointercancel=e=>finish(e,true);
}
$('pause').onclick=()=>{edge('pause',true);transmit()};
$('connection').onclick=()=>{if(paired){note('Paired with Windows');return}suspended=false;$('pair').showModal();scheduleResume()};
$('preview').onclick=()=>{suspended=true;clearTimeout(resumeTimer);leave();$('pair').close()};$('pairForm').onsubmit=async e=>{e.preventDefault();try{if(cfg.click && window.AudioContext){audio??=new AudioContext();await audio.resume()}
 suspended=false;connect($('code').value.trim());
 }catch(err){$('pairStatus').textContent=err.message}};
function field(parent,name,el){const l=document.createElement('label');l.append(name,el);parent.append(l);return el}
function options(){
 const p=$('options');p.replaceChildren();
 for(const [key,label] of [['mirror','Left-handed layout'],['outer','Outer-ring sprint'],['click','Soft feedback click']]){const e=document.createElement('input');e.type='checkbox';e.checked=cfg[key];e.onchange=()=>{cfg[key]=e.checked;save()};field(p,label,e)}
 const m=document.createElement('select');for(const [v,label] of [['hold','Hold shoulder'],['toggle','Tap to latch']])m.add(new Option(label,v));m.value=cfg.sprintMode;m.onchange=()=>{cfg.sprintMode=m.value;save()};field(p,'Sprint',m);
 function range(p,label,min,max,step,val,fn){const e=document.createElement('input');e.type='range';Object.assign(e,{min,max,step,value:val});e.oninput=()=>{fn(+e.value);save()};field(p,label,e)}
 range(p,'Stick sensitivity',.5,1.6,.05,cfg.sensitivity,v=>cfg.sensitivity=v);range(p,'Dead zone',0,.35,.01,cfg.dead,v=>cfg.dead=v);
 const a=$('loadout');a.replaceChildren();for(const slot of Object.keys(defaults.slots)){const e=document.createElement('select');if(slot!=='tap')e.add(new Option('Unequipped',''));for(const [name,skills] of Object.entries(groups)){const g=document.createElement('optgroup');g.label=name;for(const [id,label] of Object.entries(skills))g.append(new Option(label,id));e.append(g)}e.value=cfg.slots[slot];e.onchange=()=>{cfg.slots[slot]=e.value;save()};field(a,slot==='tap'?'Tap':'Swipe '+slot,e)}
 const which=$('which');if(!which.length)for(const id of Object.keys(base))which.add(new Option(id,id));function place(){const id=which.value,p=$('placement');p.replaceChildren();for(const [i,label,lo,hi,step] of [[0,'Horizontal',3,97,1],[1,'Vertical',8,92,1],[2,'Size',.65,1.3,.05]])range(p,label,lo,hi,step,cfg.layout[id][i],v=>cfg.layout[id][i]=v)}which.onchange=place;place();
}
$('settings').onclick=()=>{reset();transmit();options();$('prefs').showModal()};$('closePrefs').onclick=()=>$('prefs').close();$('disconnect').onclick=()=>{suspended=true;$('prefs').close();lost('Disconnected.')};
$('forget').onclick=()=>{remember('');suspended=true;$('prefs').close();lost('Enter the code to enroll again.')};
$('reset').onclick=()=>{cfg.layout=JSON.parse(JSON.stringify(base));cfg.mirror=false;save();options()};
function foreground(){
 if(!document.hidden && !socket && !suspended && !$('prefs').open){
   if(!$('pair').open)$('pair').showModal();
   scheduleResume();
 }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(resumeTimer);leave()}else foreground()});
addEventListener('pagehide',()=>{clearTimeout(resumeTimer);leave()});
addEventListener('pageshow',foreground);
addEventListener('blur',()=>{clearTimeout(resumeTimer);leave()});
addEventListener('focus',foreground);
$('code').addEventListener('input',()=>{clearTimeout(resumeTimer);if(!paired && socket)leave();if(!$('code').value)scheduleResume()});
addEventListener('resize',layout);document.addEventListener('contextmenu',e=>e.preventDefault());
if(isSecureContext&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
let checkingMatch=false;
async function checkMatch(){
 if(checkingMatch || document.hidden || !$('pair').open)return;
 checkingMatch=true;
 const abort=new AbortController();
 const deadline=setTimeout(()=>abort.abort(),3000);
 try{
   const response=await fetch('/health',{cache:'no-store',signal:abort.signal});
   if(!response.ok)throw Error();
   const state=await response.json();
   $('availability').textContent=state.matchesReady>1?state.matchesReady+' matches online · Use your match code':state.game?'Windows match ready':'Pad online · Waiting for a Windows match';
 }catch{$('availability').textContent='Pad host unreachable'}
 finally{clearTimeout(deadline);checkingMatch=false}
}
layout();$('pair').showModal();checkMatch();scheduleResume();setInterval(checkMatch,3000);
