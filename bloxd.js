// BX Client v3.1 — Bloxd.io
// Webpack + fallback injection, proven entity API
(function(){
'use strict';
if(window.__bx31) return;
window.__bx31 = true;

// ═══════════════════════════════════════
// CORE
// ═══════════════════════════════════════
var G = {
  noa: null,
  injected: false,
  method: '',
  pid: 1,
  wpRequire: null
};

function dist(a,b){
  if(!a||!b) return Infinity;
  var dx=a[0]-b[0], dy=a[1]-b[1], dz=a[2]-b[2];
  return Math.sqrt(dx*dx+dy*dy+dz*dz);
}

// ═══════════════════════════════════════
// MODULE TOGGLES
// ═══════════════════════════════════════
var M = {
  killAura:   {on:false, label:'Kill Aura',   cat:'Combat',   desc:'Auto-hit nearby'},
  aimbot:     {on:false, label:'Aimbot',       cat:'Combat',   desc:'Snap to nearest'},
  triggerBot: {on:false, label:'Trigger Bot',  cat:'Combat',   desc:'Auto-attack on look'},
  autoClickL: {on:false, label:'Auto Click',   cat:'Combat',   desc:'Fast left click'},
  antiShake:  {on:false, label:'Anti Shake',   cat:'Combat',   desc:'Less screen shake'},
  speed:      {on:false, label:'Speed',        cat:'Move',     desc:'Move 1.3x faster'},
  autoSprint: {on:false, label:'Auto Sprint',  cat:'Move',     desc:'Always run'},
  infJump:    {on:false, label:'Inf Jump',     cat:'Move',     desc:'Jump in air'},
  noFall:     {on:false, label:'No Fall',      cat:'Move',     desc:'Soft landing'},
  scaffold:   {on:false, label:'Scaffold',     cat:'Move',     desc:'Auto-place below'},
  esp:        {on:false, label:'ESP',          cat:'Render',   desc:'See players'},
  tracers:    {on:false, label:'Tracers',      cat:'Render',   desc:'Lines to players'},
  fullBright: {on:false, label:'Full Bright',  cat:'Render',   desc:'No darkness'}
};

var S = {
  kaRange: 4.5,
  kaCPS: 10,
  aimSmooth: 0.25,
  speedMult: 1.3,
  aclickCPS: 12,
  espColor: '#00ff88'
};

// ═══════════════════════════════════════
// GAME API — uses indexed entity methods
// ═══════════════════════════════════════
var game = {
  getPos: function(id) {
    if(!G.noa) return null;
    // Method 1: indexed (Steroids pattern — index 28)
    try {
      var v = Object.values(G.noa.entities);
      if(typeof v[28]==='function') {
        var r = v[28](id);
        if(r && r.position) return r.position;
      }
    } catch(e){}
    // Method 2: getState
    try {
      var s = G.noa.entities.getState(id, 'position');
      if(s && s.position) return s.position;
    } catch(e){}
    // Method 3: scan for position-returning functions
    try {
      var v2 = Object.values(G.noa.entities);
      for(var i=20; i<40; i++){
        if(typeof v2[i]==='function'){
          try {
            var r2 = v2[i](id);
            if(r2 && r2.position && Array.isArray(r2.position) && r2.position.length===3) return r2.position;
          } catch(e2){}
        }
      }
    } catch(e){}
    return null;
  },

  getMove: function(id) {
    if(!G.noa) return null;
    try {
      var v = Object.values(G.noa.entities);
      if(typeof v[36]==='function') return v[36](id);
    } catch(e){}
    try { return G.noa.entities.getState(id, 'movement'); } catch(e){}
    return null;
  },

  getPhysics: function(id) {
    if(!G.noa) return null;
    try { return G.noa.entities.getState(id, 'physics'); } catch(e){}
    return null;
  },

  getPlayers: function() {
    if(!G.noa) return [];
    var me = G.pid;
    var myPos = game.getPos(me);
    if(!myPos) return [];
    var out = [];
    // Scan entity IDs 0-99
    for(var id=0; id<100; id++){
      if(id===me) continue;
      try {
        var pos = game.getPos(id);
        if(!pos) continue;
        var d = dist(myPos, pos);
        if(d > 0.1 && d < 80){
          out.push({id:id, pos:pos, dist:d});
        }
      } catch(e){}
    }
    out.sort(function(a,b){ return a.dist - b.dist; });
    return out;
  },

  click: function(btn) {
    var c = document.querySelector('#noa-container') ||
            document.querySelector('#noa-canvas') ||
            document.querySelector('canvas');
    if(!c) return;
    var r = c.getBoundingClientRect();
    var cx = r.left + r.width/2;
    var cy = r.top + r.height/2;
    var base = {
      bubbles:true, cancelable:true,
      clientX:cx, clientY:cy,
      button:btn, buttons:btn===0?1:2
    };
    c.dispatchEvent(new PointerEvent('pointerdown', base));
    c.dispatchEvent(new MouseEvent('mousedown', base));
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup', base));
      c.dispatchEvent(new MouseEvent('mouseup', base));
    }, 25 + Math.random()*20);
  },

  lookAt: function(tpos, mypos) {
    if(!G.noa || !G.noa.camera) return;
    var dx = tpos[0] - mypos[0];
    var dy = (tpos[1]+1.6) - (mypos[1]+1.6);
    var dz = tpos[2] - mypos[2];
    var dh = Math.sqrt(dx*dx + dz*dz);
    var yaw = Math.atan2(dx, dz);
    var pitch = -Math.atan2(dy, dh);
    var cam = G.noa.camera;
    var cy = cam.heading||0, cp = cam.pitch||0;
    var dY = yaw - cy;
    while(dY > Math.PI) dY -= 2*Math.PI;
    while(dY < -Math.PI) dY += 2*Math.PI;
    cam.heading = cy + dY * S.aimSmooth;
    cam.pitch = cp + (pitch - cp) * S.aimSmooth;
  }
};

// ═══════════════════════════════════════
// INJECTION — 4 methods
// ═══════════════════════════════════════
function setNoa(noa, method) {
  if(G.injected) return false;
  if(!noa || !noa.entities) return false;
  // Verify: must have camera or rendering or playerEntity
  if(!noa.camera && !noa.rendering && noa.playerEntity===undefined) return false;
  G.noa = noa;
  G.injected = true;
  G.method = method;
  G.pid = noa.playerEntity || 1;
  window.noa = noa;
  console.log('%c[BX] Hooked via ' + method + ' | pid=' + G.pid, 'color:#0f0;font-weight:bold');
  updateStatus();
  startLoop();
  return true;
}

// METHOD 1: webpackChunkbloxd (primary — from Bloxd Steroids)
function hookWebpackChunk() {
  try {
    window.webpackChunkbloxd = window.webpackChunkbloxd || [];
    var arr = window.webpackChunkbloxd;

    var fakeId = Math.floor(Math.random()*90000)+10000;
    arr.push([
      [fakeId],
      {},
      function(require) {
        G.wpRequire = require;
      }
    ]);

    if(G.wpRequire) {
      return findNoaInWebpack(G.wpRequire, 'wpChunk');
    }
  } catch(e) {
    console.log('[BX] wpChunk error:', e.message);
  }
  return false;
}

// METHOD 2: Property descriptor scan (from funnySCRIPT / Simple Client)
function hookWebpackDescriptor() {
  try {
    var desc = Object.getOwnPropertyDescriptors(window);
    var wpKey = Object.keys(desc).find(function(k) {
      try {
        var s = desc[k] && desc[k].set;
        if(!s) return false;
        var str = s.toString();
        return str.indexOf('++') !== -1 || str.indexOf('+ +') !== -1;
      } catch(e) { return false; }
    });

    if(!wpKey || !window[wpKey]) return false;

    var wpArr = window[wpKey];
    // Trigger self-assignment to initialize
    window[wpKey] = wpArr;

    var fakeId = Math.floor(Math.random()*9999999)+1;
    wpArr.push([
      [fakeId],
      {},
      function(require) { G.wpRequire = require; }
    ]);

    if(G.wpRequire) {
      return findNoaInWebpack(G.wpRequire, 'wpDesc');
    }
  } catch(e) {
    console.log('[BX] wpDesc error:', e.message);
  }
  return false;
}

function findNoaInWebpack(wp, label) {
  // Search module cache first (wp.c)
  if(wp.c) {
    var cached = Object.values(wp.c);
    for(var i=0; i<cached.length; i++) {
      try {
        var mod = cached[i];
        // Module cache entries are {exports: ...}
        var exp = mod && mod.exports;
        if(!exp) continue;
        if(exp.entities && (exp.camera || exp.rendering || exp.playerEntity !== undefined)) {
          if(setNoa(exp, label+'-cache')) return true;
        }
        // Check default export
        if(exp.default && exp.default.entities) {
          if(setNoa(exp.default, label+'-default')) return true;
        }
        // Check sub-properties (bloxdProps pattern from Steroids)
        if(typeof exp === 'object') {
          var subKeys = Object.keys(exp);
          for(var j=0; j<subKeys.length; j++) {
            try {
              var sub = exp[subKeys[j]];
              if(sub && sub.entities && (sub.camera || sub.rendering)) {
                if(setNoa(sub, label+'-sub')) return true;
              }
            } catch(e2){}
          }
        }
      } catch(e){}
    }
  }

  // Also try searching all module exports for objects with .entities
  if(wp.m) {
    var mKeys = Object.keys(wp.m);
    for(var i=0; i<mKeys.length; i++) {
      try {
        // Check if already in cache to avoid re-executing
        if(wp.c && wp.c[mKeys[i]]) continue;
        var mod2 = wp(mKeys[i]);
        if(!mod2) continue;
        if(mod2.entities && (mod2.camera || mod2.rendering)) {
          if(setNoa(mod2, label+'-req')) return true;
        }
        if(mod2.default && mod2.default.entities) {
          if(setNoa(mod2.default, label+'-reqDef')) return true;
        }
        if(typeof mod2 === 'object') {
          var sk = Object.keys(mod2);
          for(var j=0; j<sk.length; j++) {
            try {
              var s = mod2[sk[j]];
              if(s && s.entities && (s.camera || s.rendering)) {
                if(setNoa(s, label+'-reqSub')) return true;
              }
            } catch(e3){}
          }
        }
      } catch(e){}
    }
  }
  return false;
}

// METHOD 3: Function.prototype.call hook (catches noa if game reinits)
function hookFnCall() {
  try {
    var origCall = Function.prototype.call;
    var captured = false;
    Object.defineProperty(Function.prototype, 'call', {
      enumerable: false, configurable: true, writable: true,
      value: function(thisArg) {
        if(!captured) {
          for(var i=0; i<Math.min(arguments.length, 5); i++) {
            try {
              var a = arguments[i];
              if(a && a.entities && a.bloxd) {
                captured = true;
                setNoa(a, 'fn.call');
                break;
              }
              if(a && a.entities && a.camera) {
                captured = true;
                setNoa(a, 'fn.call2');
                break;
              }
            } catch(e){}
          }
        }
        return origCall.apply(this, arguments);
      }
    });
  } catch(e) {
    console.log('[BX] fn.call hook error:', e.message);
  }
}

// METHOD 4: Window scan (brute force)
function scanWindow() {
  // Check common globals
  try { if(window.noa && window.noa.entities) { return setNoa(window.noa, 'window.noa'); } } catch(e){}
  try { if(window.bloxd && window.bloxd.noa && window.bloxd.noa.entities) { return setNoa(window.bloxd.noa, 'bloxd.noa'); } } catch(e){}

  // Scan all window properties
  try {
    var keys = Object.keys(window);
    for(var i=0; i<keys.length; i++) {
      try {
        var v = window[keys[i]];
        if(v && typeof v === 'object' && v.entities && v.camera &&
           typeof v.entities.getState === 'function') {
          if(setNoa(v, 'window-scan')) return true;
        }
      } catch(e){}
    }
  } catch(e){}
  return false;
}

// ═══════════════════════════════════════
// MODULE LOOP
// ═══════════════════════════════════════
var loopId = null;
var lastKA = 0;
var lastAC = 0;
var origSpeed = null;

function startLoop() {
  if(loopId) return;
  loopId = setInterval(tick, 50);
}

function tick() {
  if(!G.noa || !G.injected) return;
  var now = Date.now();
  var myPos = game.getPos(G.pid);
  if(!myPos) return;

  // ── SPEED ──
  if(M.speed.on) {
    try {
      var mv = game.getMove(G.pid);
      if(mv) {
        if(origSpeed===null) origSpeed = mv.maxSpeed;
        mv.maxSpeed = origSpeed * S.speedMult;
      }
    } catch(e){}
  } else if(origSpeed!==null) {
    try { var mv2 = game.getMove(G.pid); if(mv2) mv2.maxSpeed = origSpeed; } catch(e){}
    origSpeed = null;
  }

  // ── AUTO SPRINT ──
  if(M.autoSprint.on) {
    try {
      var mv3 = game.getMove(G.pid);
      if(mv3) mv3.running = true;
    } catch(e){}
  }

  // ── INF JUMP ──
  if(M.infJump.on) {
    try {
      var ph = game.getPhysics(G.pid);
      if(ph && ph.body) ph.body.airborne = false;
    } catch(e){}
  }

  // ── NO FALL ──
  if(M.noFall.on) {
    try {
      var ph2 = game.getPhysics(G.pid);
      if(ph2 && ph2.body && ph2.body.velocity) {
        if(ph2.body.velocity[1] < -0.5) ph2.body.velocity[1] = -0.5;
      }
    } catch(e){}
  }

  // ── ANTI SHAKE ──
  if(M.antiShake.on) {
    try { if(G.noa.camera) G.noa.camera.currentZoom = G.noa.camera.zoomDistance||0; } catch(e){}
  }

  // ── FULL BRIGHT ──
  if(M.fullBright.on) {
    try {
      var sc = G.noa.rendering && G.noa.rendering._scene;
      if(sc && window.BABYLON) sc.ambientColor = new BABYLON.Color3(1,1,1);
    } catch(e){}
  }

  // ── COMBAT ──
  var players = [];
  if(M.killAura.on || M.aimbot.on || M.triggerBot.on) {
    players = game.getPlayers();
  }

  // Kill Aura
  if(M.killAura.on && players.length > 0) {
    var interval = 1000 / S.kaCPS;
    if(now - lastKA >= interval) {
      for(var i=0; i<players.length; i++) {
        if(players[i].dist <= S.kaRange) {
          game.lookAt(players[i].pos, myPos);
          game.click(0);
          lastKA = now;
          break;
        }
      }
    }
  }

  // Aimbot
  if(M.aimbot.on && players.length > 0 && players[0].dist < 20) {
    game.lookAt(players[0].pos, myPos);
  }

  // Trigger Bot
  if(M.triggerBot.on) {
    try {
      if(G.noa._targetedEntity) game.click(0);
    } catch(e){}
  }

  // Auto Click
  if(M.autoClickL.on) {
    var aclInt = 1000 / S.aclickCPS;
    if(now - lastAC >= aclInt) {
      game.click(0);
      lastAC = now;
    }
  }

  // Scaffold
  if(M.scaffold.on) {
    try {
      var ph3 = game.getPhysics(G.pid);
      if(ph3 && ph3.body && ph3.body.velocity && ph3.body.velocity[1] < -0.1) {
        game.click(2);
      }
    } catch(e){}
  }
}

// ═══════════════════════════════════════
// ESP OVERLAY
// ═══════════════════════════════════════
var espCvs = null, espCtx = null, espAnim = null;

function startESP() {
  if(espCvs) return;
  espCvs = document.createElement('canvas');
  espCvs.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:999998';
  document.body.appendChild(espCvs);
  espCtx = espCvs.getContext('2d');
  espDraw();
}

function stopESP() {
  if(espAnim) cancelAnimationFrame(espAnim);
  if(espCvs) espCvs.remove();
  espCvs = null; espCtx = null; espAnim = null;
}

function espDraw() {
  if(!M.esp.on && !M.tracers.on) { stopESP(); return; }
  espAnim = requestAnimationFrame(espDraw);
  espCvs.width = window.innerWidth;
  espCvs.height = window.innerHeight;
  espCtx.clearRect(0,0,espCvs.width,espCvs.height);
  if(!G.injected) return;

  var players = game.getPlayers();
  var myPos = game.getPos(G.pid);
  if(!myPos) return;

  for(var i=0; i<players.length; i++) {
    var p = players[i];
    var sp = w2s(p.pos, myPos);
    if(!sp) continue;

    if(M.esp.on) {
      var h = 90 / Math.max(p.dist,1);
      var w = h * 0.5;
      espCtx.strokeStyle = S.espColor;
      espCtx.lineWidth = 2;
      espCtx.strokeRect(sp.x-w/2, sp.y-h, w, h);
      espCtx.fillStyle = '#fff';
      espCtx.font = '11px monospace';
      espCtx.textAlign = 'center';
      espCtx.fillText(Math.round(p.dist)+'m', sp.x, sp.y+12);
    }
    if(M.tracers.on) {
      espCtx.beginPath();
      espCtx.moveTo(espCvs.width/2, espCvs.height);
      espCtx.lineTo(sp.x, sp.y);
      espCtx.strokeStyle = 'rgba(0,255,136,0.4)';
      espCtx.lineWidth = 1;
      espCtx.stroke();
    }
  }
}

function w2s(wp, myPos) {
  if(!G.noa || !G.noa.camera) return null;
  var dx=wp[0]-myPos[0], dy=wp[1]-myPos[1], dz=wp[2]-myPos[2];
  var cam = G.noa.camera;
  var yaw = cam.heading||0, pitch = cam.pitch||0;
  var rx = dx*Math.cos(-yaw) - dz*Math.sin(-yaw);
  var rz = dx*Math.sin(-yaw) + dz*Math.cos(-yaw);
  var ry = dy*Math.cos(-pitch) - rz*Math.sin(-pitch);
  var rz2= dy*Math.sin(-pitch) + rz*Math.cos(-pitch);
  if(rz2 <= 0.1) return null;
  var fov = 70, aspect = window.innerWidth/window.innerHeight;
  var sc = 1/Math.tan(fov/2*Math.PI/180);
  var sx = (rx*sc/rz2/aspect+1)*window.innerWidth/2;
  var sy = (-ry*sc/rz2+1)*window.innerHeight/2;
  if(sx<-50||sx>window.innerWidth+50||sy<-50||sy>window.innerHeight+50) return null;
  return {x:sx, y:sy};
}

// ═══════════════════════════════════════
// TOUCH UI
// ═══════════════════════════════════════
var panel, statusEl, curCat='Combat';

function createUI() {
  var old = document.getElementById('bx-p');
  if(old) old.remove();

  var s = document.createElement('style');
  s.textContent = '#bx-p{position:fixed!important;top:60px!important;right:8px!important;width:210px!important;'+
    'background:rgba(12,12,22,0.93)!important;border:1px solid rgba(0,255,136,0.25)!important;'+
    'border-radius:12px!important;z-index:2147483647!important;font-family:system-ui,sans-serif!important;'+
    'color:#ddd!important;font-size:13px!important;overflow:hidden!important;touch-action:none!important;'+
    'backdrop-filter:blur(8px)!important;box-shadow:0 4px 20px rgba(0,0,0,0.6)!important;user-select:none!important}'+
    '#bx-p *{box-sizing:border-box!important;margin:0!important;padding:0!important}'+
    '.bxH{display:flex!important;align-items:center!important;justify-content:space-between!important;'+
    'padding:10px 12px!important;background:rgba(0,255,136,0.08)!important;cursor:move!important}'+
    '.bxH span{font-weight:700!important;font-size:14px!important;color:#0f8!important}'+
    '#bx-st{padding:5px 12px!important;font-size:11px!important;color:#888!important;'+
    'border-bottom:1px solid rgba(255,255,255,0.05)!important}'+
    '#bx-tabs{display:flex!important;padding:3px!important;gap:2px!important;'+
    'border-bottom:1px solid rgba(255,255,255,0.05)!important}'+
    '.bxT{flex:1!important;padding:6px 0!important;text-align:center!important;font-size:11px!important;'+
    'border-radius:6px!important;cursor:pointer!important;color:#888!important;background:0 0!important;border:0!important}'+
    '.bxT.a{background:rgba(0,255,136,0.12)!important;color:#0f8!important}'+
    '#bx-ms{padding:4px 6px 8px!important;max-height:280px!important;overflow-y:auto!important}'+
    '.bxM{display:flex!important;align-items:center!important;justify-content:space-between!important;'+
    'padding:7px 8px!important;margin:2px 0!important;border-radius:8px!important;background:rgba(255,255,255,0.03)!important}'+
    '.bxMi{flex:1!important}.bxMn{font-size:12px!important;font-weight:600!important;color:#ddd!important}'+
    '.bxMd{font-size:10px!important;color:#666!important;margin-top:1px!important}'+
    '.bxG{width:38px!important;height:20px!important;border-radius:10px!important;'+
    'background:rgba(255,255,255,0.1)!important;cursor:pointer!important;position:relative!important;'+
    'transition:background .2s!important;flex-shrink:0!important;margin-left:6px!important;border:0!important}'+
    '.bxG.on{background:rgba(0,255,136,0.5)!important}'+
    '.bxG::after{content:""!important;position:absolute!important;top:2px!important;left:2px!important;'+
    'width:16px!important;height:16px!important;border-radius:50%!important;background:#fff!important;'+
    'transition:transform .2s!important}.bxG.on::after{transform:translateX(18px)!important}'+
    '.bxMin{background:0 0!important;border:0!important;color:#888!important;font-size:18px!important;cursor:pointer!important}'+
    '#bx-ms::-webkit-scrollbar{width:3px!important}'+
    '#bx-ms::-webkit-scrollbar-thumb{background:rgba(0,255,136,0.3)!important;border-radius:2px!important}'+
    '.bxC #bx-tabs,.bxC #bx-ms,.bxC #bx-st{display:none!important}';
  document.head.appendChild(s);

  panel = document.createElement('div');
  panel.id = 'bx-p';

  // Header
  var hdr = document.createElement('div');
  hdr.className = 'bxH';
  hdr.innerHTML = '<span>BX v3.1</span>';
  var mb = document.createElement('button');
  mb.className = 'bxMin';
  mb.textContent = '−';
  mb.onclick = function(e){
    e.stopPropagation();
    panel.classList.toggle('bxC');
    mb.textContent = panel.classList.contains('bxC') ? '+' : '−';
  };
  hdr.appendChild(mb);
  panel.appendChild(hdr);

  // Status
  statusEl = document.createElement('div');
  statusEl.id = 'bx-st';
  statusEl.textContent = '⏳ Injecting...';
  panel.appendChild(statusEl);

  // Tabs
  var tabs = document.createElement('div');
  tabs.id = 'bx-tabs';
  ['Combat','Move','Render'].forEach(function(cat){
    var t = document.createElement('button');
    t.className = 'bxT' + (cat===curCat?' a':'');
    t.textContent = cat;
    t.onclick = function(){
      curCat = cat;
      tabs.querySelectorAll('.bxT').forEach(function(b){b.classList.remove('a');});
      t.classList.add('a');
      renderMods();
    };
    tabs.appendChild(t);
  });
  panel.appendChild(tabs);

  var ms = document.createElement('div');
  ms.id = 'bx-ms';
  panel.appendChild(ms);

  document.body.appendChild(panel);
  renderMods();
  makeDrag(panel, hdr);
}

function renderMods() {
  var el = document.getElementById('bx-ms');
  if(!el) return;
  el.innerHTML = '';
  var keys = Object.keys(M);
  for(var i=0; i<keys.length; i++){
    var k=keys[i], m=M[k];
    if(m.cat!==curCat) continue;
    var row = document.createElement('div');
    row.className = 'bxM';
    var info = document.createElement('div');
    info.className = 'bxMi';
    info.innerHTML = '<div class="bxMn">'+m.label+'</div><div class="bxMd">'+m.desc+'</div>';
    row.appendChild(info);
    var btn = document.createElement('button');
    btn.className = 'bxG'+(m.on?' on':'');
    (function(key, b){
      b.onclick = function(){
        M[key].on = !M[key].on;
        b.classList.toggle('on', M[key].on);
        if(key==='esp'||key==='tracers'){
          if(M.esp.on||M.tracers.on) startESP(); else stopESP();
        }
      };
    })(k, btn);
    row.appendChild(btn);
    el.appendChild(row);
  }
}

function updateStatus(msg) {
  if(!statusEl) return;
  if(msg) { statusEl.textContent = msg; return; }
  if(G.injected) {
    statusEl.textContent = '✓ ' + G.method + ' | #' + G.pid;
    statusEl.style.color = '#0f8';
  }
}

function makeDrag(el, handle) {
  var sx,sy,ox,oy,dragging=false;
  function start(e){
    dragging=true;
    var t=e.touches?e.touches[0]:e;
    sx=t.clientX; sy=t.clientY;
    ox=el.offsetLeft; oy=el.offsetTop;
    e.preventDefault();
  }
  function move(e){
    if(!dragging) return;
    var t=e.touches?e.touches[0]:e;
    el.style.left=(ox+t.clientX-sx)+'px';
    el.style.top=(oy+t.clientY-sy)+'px';
    el.style.right='auto';
  }
  function end(){ dragging=false; }
  handle.addEventListener('touchstart',start,{passive:false});
  handle.addEventListener('mousedown',start);
  document.addEventListener('touchmove',move,{passive:false});
  document.addEventListener('mousemove',move);
  document.addEventListener('touchend',end);
  document.addEventListener('mouseup',end);
}

// ═══════════════════════════════════════
// BOOTSTRAP
// ═══════════════════════════════════════
function boot() {
  createUI();

  // Start fn.call hook immediately (passive, catches future noa refs)
  hookFnCall();

  // Try injection methods with retry
  var attempts = 0;
  var maxAttempts = 60; // 30 seconds

  function tryInject() {
    attempts++;
    if(G.injected) return;

    updateStatus('⏳ Injecting... (' + attempts + ')');

    // Try all methods each pass
    if(hookWebpackChunk()) return;
    if(hookWebpackDescriptor()) return;
    if(scanWindow()) return;

    if(attempts < maxAttempts) {
      setTimeout(tryInject, 500);
    } else {
      updateStatus('✗ Failed — rejoin game & reload');
    }
  }

  // Start trying immediately
  tryInject();
}

if(document.readyState==='loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}

})();
