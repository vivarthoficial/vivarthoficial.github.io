/* LiveLoja — service worker: abre rápido e funciona com internet fraca.
   Rede primeiro para a página (sempre a versão nova), cache de reserva. */
const CACHE='liveloja-v1';
const BASE=['./','./index.html','./manifest.json','./icon.svg','./catimg.js'];
self.addEventListener('install',e=>{
 e.waitUntil(caches.open(CACHE).then(c=>c.addAll(BASE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
 e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);
 if(url.origin!==self.location.origin)return;
 e.respondWith(
  fetch(req).then(res=>{
   if(res.ok){const copia=res.clone();caches.open(CACHE).then(c=>c.put(req,copia));}
   return res;
  }).catch(()=>caches.match(req).then(r=>r||caches.match('./index.html')))
 );
});
