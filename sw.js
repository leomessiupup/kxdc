/* K线道场 — 离线缓存
 * 策略: 先用缓存里的 (秒开、断网可用), 同时在后台取一份新的存起来, 下次打开就是新版。
 * 行情数据文件在第一次用到时才缓存。 */
var CACHE = 'kxdc-v3';
var CORE = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png',
  'js/util.js', 'js/ta.js', 'js/gen.js', 'js/fig.js', 'js/sim.js', 'js/market.js', 'js/pos.js', 'js/data/market/index.js',
  'js/course/00-core.js', 'js/course/10-s1.js', 'js/course/20-s2.js', 'js/course/30-s3.js', 'js/course/40-s4.js',
  'js/course/50-s5.js', 'js/course/60-s6.js', 'js/course/70-s7.js', 'js/course/80-s8.js',
  'js/course/90-smc1.js', 'js/course/91-smc2.js', 'js/course/92-smc3.js', 'js/course/93-smc4.js',
  'js/course/94-wy1.js', 'js/course/95-wy2.js', 'js/course/96-wy3.js', 'js/course/97-sys1.js', 'js/course/98-sys2.js',
  'js/store.js', 'js/chart.js', 'js/ui-core.js', 'js/ui-learn.js', 'js/ui-drills.js', 'js/ui-sim.js', 'js/ui-pos.js', 'js/ui-journal.js', 'js/ui-review.js', 'js/ui-me.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      var fresh = fetch(req).then(function (res) {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      });
      if (hit) { fresh.catch(function () { /* 离线: 用缓存就好 */ }); return hit; }
      return fresh;
    });
  }));
});
