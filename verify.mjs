import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import readline from 'node:readline';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {WebSocket} from './vendor/ws/wrapper.mjs';

const cwd=fileURLToPath(new URL('.',import.meta.url));
const children=[],sockets=[],timers=[];
const agent=new http.Agent({keepAlive:true,proxyEnv:{}});
async function waitFor(check,label,ms=12000){
  const end=Date.now()+ms;
  while(Date.now()<end){if(await check())return;await delay(20);}
  throw Error('Timed out waiting for '+label);
}
async function allocatePorts(count){
  const reservations=[];
  try{
    for(let i=0;i<count;i++){
      const socket=net.createServer().listen(0,'127.0.0.1');reservations.push(socket);await once(socket,'listening');
    }
    return reservations.map(s=>s.address().port);
  }finally{await Promise.all(reservations.map(s=>new Promise(resolve=>s.close(resolve))));}
}
function run(file,env,args=[]){
  const exe=process.env.PAD_TEST_CONNECTOR_EXE;
  const native=Boolean(exe && file==='connect-game.mjs');
  const child=spawn(native?exe:process.execPath,native?args:[file,...args],{cwd,env:{...process.env,...env},windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.output='';
  for(const stream of [child.stdout,child.stderr])stream.on('data',d=>{child.output=(child.output+d).slice(-2000);});
  children.push(child);return child;
}
function get(port,path){
  return new Promise((resolve,reject)=>{
    const request=http.get({hostname:'127.0.0.1',port,path,agent},res=>{
      let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;});res.on('end',()=>resolve({status:res.statusCode,body}));
    });
    request.setTimeout(1500,()=>request.destroy());request.on('error',reject);
  });
}
function fixture(port){
  const socket=net.connect(port,'127.0.0.1');sockets.push(socket);
  const match={code:null,begins:0,ends:0,inputs:[],ack:0,paired:false};
  const status=()=>{if(!socket.destroyed)socket.write(JSON.stringify({type:'status',mode:'attack',epoch:1,ack:match.ack,paired:match.paired})+'\n');};
  socket.on('error',()=>{});
  readline.createInterface({input:socket}).on('line',line=>{
    const msg=JSON.parse(line);
    if(msg.type==='host')match.code=msg.code;
    if(msg.type==='begin'){match.begins++;match.ack=0;}
    if(msg.type==='input'){match.paired=true;match.inputs.push(msg);match.ack=msg.seq;status();}
    if(msg.type==='end'){match.ends++;match.paired=false;match.ack=0;status();}
  });
  timers.push(setInterval(status,70));
  return match;
}
async function controller(port,code,x,origin,firstDelay=0){
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/control',{origin,agent});sockets.push(ws);
  const client={ws,frames:0,active:true};
  ws.on('error',()=>{});
  const response=new Promise(resolve=>{
    ws.on('message',raw=>{
      const msg=JSON.parse(raw);
      if(msg.type==='paired'){
        const beat=()=>{if(client.active && ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'input',seq:++client.frames,x,y:0,sprint:false,edges:[]}));};
        timers.push(setTimeout(()=>{beat();timers.push(setInterval(beat,35));},firstDelay));
        resolve('paired');
      }
    });
    ws.on('close',(_c,why)=>resolve(why.toString()));
  });
  await once(ws,'open');ws.send(JSON.stringify({type:'pair',code}));
  client.result=await response;return client;
}
const [port,healthPort,portA,portB]=await allocatePorts(4);
const origin='https://pad-test.example';
const token=randomBytes(32).toString('hex');
try{
  const host=run('host.mjs',{PAD_MODE:'hosted',PORT:String(port),HEALTH_PORT:String(healthPort),PAD_PUBLIC_URL:origin,PAD_GAME_TOKEN:token});
  await waitFor(async()=>{if(host.exitCode!==null)throw Error(host.output);try{return (await get(port,'/health')).status===200;}catch{return false;}},'host');
  assert.equal((await get(healthPort,'/ready')).status,503);
  assert.equal((await get(healthPort,'/')).status,404);
  assert.match((await get(port,'/')).body,/Pair with Windows/);
  const download=await get(port,'/downloads/NA-Pad-Connector-Windows.zip');
  assert.equal(download.status,200);assert.equal(download.body.slice(0,2),'PK');
  const probe=run('healthcheck.mjs',{PORT:String(port)});await once(probe,'exit');assert.equal(probe.exitCode,0);
  const bad=new WebSocket('ws://127.0.0.1:'+port+'/game',{agent});
  await new Promise((resolve,reject)=>{bad.once('error',e=>e.message.includes('401')?resolve():reject(e));bad.once('open',()=>{bad.terminate();reject(Error('Unexpected game authorization'));});});
  for(const p of [portA,portB]){
    const connector=run('connect-game.mjs',{PAD_UNITY_PORT:String(p),PAD_GAME_TOKEN:token},['http://127.0.0.1:'+port]);
    await waitFor(()=>{if(connector.exitCode!==null)throw Error(connector.output);return connector.output.includes('Waiting for Unity');},'connector');
  }
  const a=fixture(portA),b=fixture(portB);
  const health=async()=>JSON.parse((await get(healthPort,'/health')).body);
  await waitFor(async()=>a.code&&b.code&&(await health()).matchesReady===2,'both matches ready');
  assert.notEqual(a.code,b.code);
  assert.equal((await get(port,'/ready')).status,200);
  assert.match((await controller(port,'000000',0,origin)).result,/code/);
  const first=await controller(port,a.code,.25,origin,850), second=await controller(port,b.code,-.8,origin);
  assert.equal(first.result,'paired');assert.equal(second.result,'paired');
  await waitFor(async()=>(await health()).controllersAcknowledged===2,'delayed first input and two independent acknowledgements',4500);
  assert.match((await controller(port,a.code,0,origin)).result,/already/);
  const original=a.code,other=b.code;
  first.active=false;
  const priorSequence=first.frames;
  await delay(950);
  assert.equal(a.ends,0,'a short input gap must preserve the controller session');
  assert.equal(a.code,original);
  first.active=true;
  await waitFor(()=>a.ack>priorSequence,'input resumes on same connection');
  first.active=false;
  await waitFor(()=>a.ends===1&&a.code!==original,'first controller timeout');
  const after=b.inputs.length;
  await waitFor(()=>b.inputs.length>after+2,'second match continues');
  assert.equal(b.ends,0);assert.equal(b.code,other);
  assert.match((await controller(port,original,0,origin)).result,/code/);
  assert(a.inputs.length>0 && a.inputs.every(input=>input.x===.25));
  assert(b.inputs.length>0 && b.inputs.every(input=>input.x===-.8));
  assert.equal((await health()).controllersPaired,1);
  const next=await controller(port,a.code,.25,origin);assert.equal(next.result,'paired');
  console.log('PASS: idle liveness, match readiness, private game auth, two sets of inputs, exclusive pairing, timeout, independent match and re-pair.');
}finally{
  for(const timer of timers)clearInterval(timer);
  for(const s of sockets){if(s instanceof WebSocket)s.terminate();else s.destroy();}
  for(const child of children)if(child.exitCode===null&&!child.killed)child.kill();
  agent.destroy();
}
