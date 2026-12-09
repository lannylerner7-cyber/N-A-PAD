import net from 'node:net';
import {createInterface} from 'node:readline/promises';
import {createWebSocketStream, WebSocket} from './vendor/ws/wrapper.mjs';
import {gameToken, readPort, siteOrigin} from './config.mjs';

let address=process.argv[2] || process.env.PAD_PUBLIC_URL;
if (!address && process.stdin.isTTY) {
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try {address=(await prompt.question('Hosted N.A. Pad URL: ')).trim();}
  finally {prompt.close();}
}
if (!address) throw Error('Enter the hosted pad URL, for example node connect-game.mjs https://your-pad-domain');
const origin=siteOrigin(address);
const url = new URL('/game',origin);
const loopback = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
if (url.protocol === 'http:' && !loopback) throw Error('Use HTTPS for a remote game connection.');
url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
const token = gameToken();
const port = readPort('PAD_UNITY_PORT',8790);
let current=null, retryAt=0, backoff=1000;

const server=net.createServer({pauseOnConnect:true}, local=>{
  if (current || Date.now()<retryAt) { local.destroy(); return; }
  local.setNoDelay();
  const remote=new WebSocket(url,{
    headers:{'X-NA-Pad-Origin':origin,...(token?{Authorization:'Bearer '+token}:{})},
    followRedirects:false, handshakeTimeout:6000, maxPayload:16384, perMessageDeflate:false
  });
  current=remote;
  let timer, lastPong=Date.now(), opened=false;
  function close() {
    if (current!==remote) return;
    current=null;
    clearInterval(timer);
    retryAt=Date.now()+backoff;
    backoff=opened?1000:Math.min(15000,backoff*2);
    local.destroy();
    if (remote.readyState!==WebSocket.CLOSED) remote.terminate();
  }
  remote.on('error',e=>{console.error('Game connection: '+e.message);close();});
  remote.once('close',close);
  local.on('error',close);
  local.once('close',close);
  remote.once('open',()=>{
    opened=true;
    backoff=1000;
    console.log('Unity connected to '+origin);
    remote.on('pong',()=>{lastPong=Date.now();});
    function clock() {
      if (Date.now()-lastPong>5000) {close();return;}
      if (remote.readyState===WebSocket.OPEN) remote.ping(String(Date.now()));
    }
    lastPong=Date.now();
    clock();
    timer=setInterval(clock,50);
    const stream=createWebSocketStream(remote);
    stream.on('error',close);
    local.pipe(stream).pipe(local);
  });
});
server.on('error',e=>{
  console.error(e.code==='EADDRINUSE' ? 'Unity port '+port+' is already in use. Stop the previous N.A. Pad host or connector.' : e.message);
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>console.log('Waiting for Unity on 127.0.0.1:'+port+'; pad at '+origin));
