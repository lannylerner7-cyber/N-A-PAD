const prefix='na-pad-shell-';
const cacheName=prefix+'enrollment-v6';
const shell=['/','/pad.css','/pad.js','/manifest.webmanifest','/192.png','/512.png'];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key))
  )).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method==='GET' && url.origin===location.origin && shell.includes(url.pathname)){
    event.respondWith(fetch(event.request).catch(()=>caches.open(cacheName).then(cache=>cache.match(url.pathname))));
  }
});