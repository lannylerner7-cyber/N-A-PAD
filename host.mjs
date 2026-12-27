import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {createHash, randomBytes, randomInt, timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createWebSocketStream, WebSocket, WebSocketServer} from './vendor/ws/wrapper.mjs';
import {readPort, siteOrigin, gameToken} from './config.mjs';

const dir=path.dirname(fileURLToPath(import.meta.url));
const hosted=process.env.PAD_MODE==='hosted';
const port=readPort('PORT',8787);
const healthPort=readPort('HEALTH_PORT',8789);
if(port===healthPort) throw Error('PORT and HEALTH_PORT must differ.');
const publicOrigin=process.env.PAD_PUBLIC_URL ? siteOrigin(process.env.PAD_PUBLIC_URL) : null;
const secret=hosted && gameToken();
const digest=value=>createHash('sha256').update(value).digest();
const expectedAuth=secret ? digest('Bearer '+secret) : null;
const stateDir=path.resolve(dir,'../../Temp/NA-Pad');
if(!hosted) fs.mkdirSync(stateDir,{recursive:true});
const cards=Object.entries(os.networkInterfaces()).flatMap(([name,entries])=>
  entries.filter(a=>a.family==='IPv4'&&!a.internal).map(a=>({name,address:a.address})));
const addr=process.env.NA_PAD_IP || (cards.find(a=>/wi-?fi|wireless/i.test(a.name))||cards[0])?.address || '127.0.0.1';
const localUrl='http://'+addr+':'+port+'/';
const cert=path.join(stateDir,'lan.pfx');
const secureUrl=!hosted && fs.existsSync(cert) ? 'https://'+addr+':8788/' : null;
const files={'/':'index.html','/pad.js':'pad.js','/pad.css':'pad.css','/manifest.webmanifest':'manifest.webmanifest','/sw.js':'sw.js','/192.png':'192.png','/512.png':'512.png',
  '/downloads/NA-Pad-Connector-Windows.zip':'downloads/NA-Pad-Connector-Windows.zip'};
const mime={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',webmanifest:'application/manifest+json',png:'image/png',zip:'application/zip'};

const games=new Set();
const codes=new Map();
const attempts=new Map();
let failures=[];
const phones=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
const gameSockets=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
// A phone may need a full WAN round trip before its first heartbeat.
// Movement freshness is independent of ownership of the paired socket.
const clockFreshMs = 350;
const controllerIdleMs = 8000;
function ready(game) {
  return !game.stream.destroyed && Date.now()-game.lastStatus<3500 &&
    (!game.remote || Date.now()-game.clockReceived<clockFreshMs);
}
function toGame(game,type,fields={}) {
  const stream=game.stream;
  if(stream.destroyed) return;
  if(stream.writableLength>16384){stream.destroy();return;}
  // Remote inputs carry a round-trip sample of this PC's clock, never the hosting machine's clock.
  const sent=game.remote && type==='input' ? game.clockStamp : Date.now();
  stream.write(JSON.stringify({type,sent,...fields})+'\n');
}
function assignCode(game) {
  let code;
  do {code=String(randomInt(100000,1000000));} while(codes.has(code));
  codes.delete(game.code);
  game.code=code;
  game.codeAt=Date.now();
  codes.set(code,game);
  toGame(game,'host',{code,url:game.url});
}
function release(game,reason) {
  const session=game.session;
  if(!session) return;
  game.session=null;
  if(games.has(game)){toGame(game,'end');assignCode(game);}
  if(!hosted) {
    const stats={lastInputAt:session.last,releasedAt:Date.now(),lastSequence:session.seq,reason};
    fs.writeFile(path.join(stateDir,'last-session.json'),JSON.stringify(stats),()=>{});
  }
  if(session.ws.readyState===WebSocket.OPEN) session.ws.close(1000,reason);
}
function attachGame(stream,url,remote=null) {
  const game={stream,url,remote,code:null,codeAt:0,lastStatus:0,clockStamp:0,clockReceived:0,opened:Date.now(),session:null};
  games.add(game);
  stream.setNoDelay?.();
  stream.setEncoding('utf8');
  assignCode(game);
  if(remote) remote.on('ping',data=>{
    const stamp=Number(data.toString());
    if(Number.isSafeInteger(stamp)&&stamp>0){game.clockStamp=stamp;game.clockReceived=Date.now();}
  });
  let tail='';
  stream.on('data',chunk=>{
    tail+=chunk;
    if(tail.length>65536){stream.destroy();return;}
    let index;
    while((index=tail.indexOf('\n'))>=0){
      const line=tail.slice(0,index);tail=tail.slice(index+1);
      let state;
      try {state=JSON.parse(line);} catch {stream.destroy();return;}
      if(remote && state?.type==='clock' && Number.isSafeInteger(state.stamp) && state.stamp>0){
        game.clockStamp=state.stamp;game.clockReceived=Date.now();
        if(stream.writableLength<16384)stream.write('{"type":"clockAck"}\n');
        continue;
      }
      if (state?.type === 'padIdentity' && remote && !game.identitySet) {
        game.identitySet = true;
        game.verifier = /^[a-f0-9]{64}$/.test(state.verifier) ? state.verifier : '';
        continue;
      }
      if (state?.type === 'padSaved' && game.session?.pending) {
        const pending = game.session.pending;
        if (digest(pending).toString('hex') === state.verifier) {
          game.verifier = state.verifier;
          game.session.pending = null;
          if (game.session.ws.readyState === WebSocket.OPEN)
            game.session.ws.send(JSON.stringify({type:'remembered', token:pending}));
        }
        continue;
      }
      if(state?.type!=='status') continue;
      game.lastStatus=Date.now();
      const session=game.session;
      if(session && session.ws.readyState===WebSocket.OPEN && session.ws.bufferedAmount<16384){
        session.acknowledged=state.paired===true && state.ack>0 && state.ack<=session.seq;
        session.ws.send(JSON.stringify(state));
      }
    }
  });
  // WebSocket streams can reach readable EOF while their writable half stays open.
  // Drop the registration when the underlying peer leaves, including a Windows restart.
  if(remote)remote.once('close',()=>stream.destroy());
  stream.once('end',()=>stream.destroy());
  stream.on('error',()=>stream.destroy());
  stream.once('close',()=>{
    games.delete(game);codes.delete(game.code);
    release(game,'Windows match disconnected.');
  });
}
function validInput(v) {
  const keys=['pass','through','shoot','skill','switch','cross','run','call','jump','pause','clear'];
  return Number.isSafeInteger(v.seq) && v.seq>0 && [v.x,v.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1) &&
    typeof v.sprint==='boolean' && Array.isArray(v.edges) && v.edges.length<=24 &&
    v.edges.every(e=>e && keys.includes(e.key) && typeof e.down==='boolean' && Number.isInteger(e.epoch) &&
      typeof (e.move??'')==='string' && (e.move??'').length<=24);
}
const recent=stamps=>stamps.filter(t=>Date.now()-t<60000);
phones.on('connection',(ws,req)=>{
  let game=null;
  const ip=req.socket.remoteAddress;
  const deadline=setTimeout(()=>ws.close(1008,'Pairing timed out.'),5000);
  ws.on('error',()=>ws.terminate());
  ws.once('close',()=>{clearTimeout(deadline);if(game?.session?.ws===ws)release(game,'Disconnected.');});
  ws.on('message',(raw,binary)=>{
    if(ws.readyState!==WebSocket.OPEN)return;
    let v;
    try {if(binary)throw Error();v=JSON.parse(raw);if(!v || typeof v!=='object')throw Error();}
    catch {ws.close(1007,'Invalid input.');return;}
    if(!game){
      if(v.type!=='pair'){ws.close(1008,'Pair first.');return;}
      const tries=recent(attempts.get(ip)||[]);
      failures=recent(failures);
      if(tries.length>=8||failures.length>=40){ws.close(1008,'Try again in one minute.');return;}
      if(!games.size){ws.close(1013,'Open the Windows match first.');return;}
      const resume = typeof v.token === 'string';
      const verifier = resume && /^[a-f0-9]{64}$/.test(v.token) ? digest(v.token).toString('hex') : null;
      const matches = resume && verifier ? [...games].filter(g => g.verifier === verifier) : [];
      if (matches.length > 1) { ws.close(1008,'Several matches use this profile. Enter the match code.'); return; }
      const target = resume ? matches[0] : codes.get(v.code);
      if(!target){
        // A remembered phone can be opening while its PC is offline.
        // Only the short, human-entered codes consume the guessing budget.
        if (resume) { ws.close(1013,'Saved match unavailable. Wait or enter a new code.'); return; }
        const now=Date.now();attempts.set(ip,[...tries,now]);failures.push(now);
        ws.close(1008,'Check the code on your Windows match.');return;
      }
      if(!ready(target)){ws.close(1013,'Your Windows match is loading.');return;}
      if(target.session){ws.close(1008,'This match already has a controller.');return;}
      clearTimeout(deadline);
      game=target;
      game.session={ws,seq:0,last:Date.now(),acknowledged:false};
      toGame(game,'begin');
      ws.send(JSON.stringify({type:'paired'}));
      if (!resume && game.identitySet && v.remember === true) {
        game.session.pending = randomBytes(32).toString('hex');
        toGame(game,'remember',{verifier:digest(game.session.pending).toString('hex')});
      }
      return;
    }
    const session=game.session;
    if(session?.ws!==ws)return;
    if(v.type==='leave'){release(game,'Disconnected.');return;}
    if(v.type!=='input'||!validInput(v)||v.seq<=session.seq){release(game,'Invalid input sequence.');return;}
    if(Date.now()-session.last>=controllerIdleMs){release(game,'Input timed out. Pair again.');return;}
    session.seq=v.seq;session.last=Date.now();
    // Discard this frame until the PC supplies a fresh clock and match status.
    // A closed game socket already releases its session in the close handler.
    if(!ready(game))return;
    toGame(game,'input',{seq:v.seq,x:v.x,y:v.y,sprint:v.sprint,edges:v.edges});
  });
});
setInterval(()=>{
  const now=Date.now();
  for(const game of games){
    if(game.remote && now-(game.clockReceived||game.opened)>5000){game.remote.terminate();continue;}
    if(game.session && now-game.session.last>=controllerIdleMs)release(game,'Input timed out. Pair again.');
    if(!game.session && now-game.codeAt>300000)assignCode(game);
  }
},10).unref();
setInterval(()=>{
  for(const [ip,stamps] of attempts)if(!recent(stamps).length)attempts.delete(ip);
},60000).unref();
function health(req,res) {
  const route=(req.url||'/').split('?')[0];
  if(!['GET','HEAD'].includes(req.method)||!['/health','/ready'].includes(route))return false;
  const matches=[...games];
  const matchesReady=matches.filter(ready).length;
  const controllersPaired=matches.filter(g=>g.session).length;
  const controllersAcknowledged=matches.filter(g=>g.session?.acknowledged).length;
  const ok=route==='/health'||matchesReady>0;
  const result={ok,game:matchesReady>0,controller:controllersPaired>0,transport:'websocket',
    matchesConnected:games.size,matchesReady,controllersPaired,controllersAcknowledged};
  if(secureUrl)result.secureUrl=secureUrl;
  res.writeHead(ok?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?'':JSON.stringify(result));return true;
}
function handle(req,res) {
  if(health(req,res))return;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const route=(req.url||'/').split('?')[0];
  if(req.method!=='GET'||!Object.hasOwn(files,route)){res.writeHead(404);res.end();return;}
  const file=files[route];
  if(file.endsWith('.zip'))res.setHeader('Content-Disposition','attachment; filename="NA-Pad-Connector-Windows.zip"');
  res.setHeader('Content-Type',mime[file.split('.').pop()]);
  fs.createReadStream(path.join(dir,'public',file)).on('error',()=>res.destroy()).pipe(res);
}
function reject(socket,status){socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\n\r\n');}
function upgrades(server) {
  server.maxHeadersCount=0;
  server.on('upgrade',(req,socket,head)=>{
    const origin=req.headers.origin;
    if(hosted && req.url==='/game'){
      if(origin){reject(socket,'403 Forbidden');return;}
      if(expectedAuth && !timingSafeEqual(expectedAuth,digest(req.headers.authorization||''))){reject(socket,'401 Unauthorized');return;}
      if(games.size>=64){reject(socket,'503 Service Unavailable');return;}
      let gameOrigin;
      try{gameOrigin=publicOrigin || siteOrigin(req.headers['x-na-pad-origin']);}
      catch{reject(socket,'400 Bad Request');return;}
      gameSockets.handleUpgrade(req,socket,head,ws=>attachGame(createWebSocketStream(ws),gameOrigin+'/',ws));
      return;
    }
    const host=req.headers.host;
    const direct=(req.socket.encrypted?'https://':'http://')+host;
    const forwarded=req.headers['x-forwarded-host'];
    const legacyTunnel=!hosted && socket.remoteAddress==='127.0.0.1' && typeof forwarded==='string' &&
      /^[a-z0-9-]+\.(?:[a-z0-9-]+\.)*devtunnels\.ms$/i.test(forwarded) && origin==='https://'+forwarded;
    const sameOrigin=!origin || origin===direct || (hosted && (origin===publicOrigin || origin==='https://'+host)) || legacyTunnel;
    if(req.url!=='/control'||!sameOrigin||phones.clients.size>=96){reject(socket,'403 Forbidden');return;}
    phones.handleUpgrade(req,socket,head,ws=>phones.emit('connection',ws,req));
  });
  return server;
}
const opts={maxHeaderSize:8192,requestTimeout:3000,headersTimeout:3000};
http.createServer(opts,(req,res)=>{
  if(!health(req,res)){res.writeHead(404);res.end();}
}).listen(healthPort,hosted?'0.0.0.0':'127.0.0.1');
if(hosted){
  upgrades(http.createServer(opts,handle)).listen(port,'0.0.0.0');
  console.log('N.A. Pad on '+port+', health on '+healthPort+'. Waiting for matches.');
}else{
  net.createServer(sock=>{if(games.size)sock.destroy();else attachGame(sock,localUrl);}).listen(8790,'127.0.0.1');
  for(const host of new Set([addr,'127.0.0.1']))upgrades(http.createServer(opts,handle)).listen(port,host);
  const standard=upgrades(http.createServer(opts,handle));
  standard.on('error',e=>console.log('Standard HTTP port unavailable: '+e.code));standard.listen(80,addr);
  if(secureUrl)upgrades(https.createServer({...opts,pfx:fs.readFileSync(cert),passphrase:''},handle)).listen(8788,addr);
  console.log('N.A. Pad '+localUrl+' | WebSocket /control');
}
