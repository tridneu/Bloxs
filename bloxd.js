// BX Client v4.1 — Bloxd.io
// Anti-ban Proxy hooks, auto anchor/cart/mace, alt gen, robust injection
(function(){
'use strict';
if(window.__bx4) return;
window.__bx4 = true;

// ═══════════════════════════════════════
// ANTI-DETECTION: Proxy-based hooks
// All hooks stringify as [native code]
// ═══════════════════════════════════════
var _origCall = Function.prototype.call;
var _origApply = Function.prototype.apply;
var _origToString = Function.prototype.toString;

function makeNative(fn, original) {
  // Proxy wrapping a native fn returns native toString
  return new Proxy(fn, {
    apply: function(t, ctx, args) { return Reflect.apply(t, ctx, args); },
    get: function(t, prop) {
      if(prop === 'toString') return function(){ return _origToString.call(original || t); };
      return Reflect.get(t, prop);
    }
  });
}

// ═══════════════════════════════════════
// CORE STATE
// ═══════════════════════════════════════
var G = {
  noa: null,
  injected: false,
  method: '',
  pid: 1,
  wpRequire: null,
  attackCount: 0,
  attackResetTime: 0
};

function dist(a,b){
  if(!a||!b) return Infinity;
  var dx=a[0]-b[0], dy=a[1]-b[1], dz=a[2]-b[2];
  return Math.sqrt(dx*dx+dy*dy+dz*dz);
}

function rand(min,max){ return min + Math.random()*(max-min); }

// ═══════════════════════════════════════
// MODULE TOGGLES
// ═══════════════════════════════════════
var M = {
  // Combat
  killAura:   {on:false, label:'Kill Aura',    cat:'Combat', desc:'Auto-hit nearby'},
  aimbot:     {on:false, label:'Aimbot',        cat:'Combat', desc:'Snap to nearest'},
  triggerBot: {on:false, label:'Trigger Bot',   cat:'Combat', desc:'Auto-attack on look'},
  autoClickL: {on:false, label:'Auto Click',    cat:'Combat', desc:'Fast left click'},
  autoMace:   {on:false, label:'Auto Mace',     cat:'Combat', desc:'Mace on fall hit'},
  antiShake:  {on:false, label:'Anti Shake',    cat:'Combat', desc:'Less screen shake'},
  // Move
  speed:      {on:false, label:'Speed',         cat:'Move',   desc:'1.3x faster'},
  autoSprint: {on:false, label:'Auto Sprint',   cat:'Move',   desc:'Always run'},
  infJump:    {on:false, label:'Inf Jump',      cat:'Move',   desc:'Jump in air'},
  noFall:     {on:false, label:'No Fall',       cat:'Move',   desc:'Soft landing'},
  scaffold:   {on:false, label:'Scaffold',      cat:'Move',   desc:'Auto-place below'},
  autoAnchor: {on:false, label:'Auto Anchor',   cat:'Move',   desc:'Auto-place anchor'},
  autoCart:   {on:false, label:'Auto Cart',     cat:'Move',   desc:'Auto-use cart'},
  // Render
  esp:        {on:false, label:'ESP',           cat:'Render', desc:'See players'},
  tracers:    {on:false, label:'Tracers',       cat:'Render', desc:'Lines to players'},
  fullBright: {on:false, label:'Full Bright',   cat:'Render', desc:'No darkness'},
  // Safety
  antiBan:    {on:true,  label:'Anti Ban',      cat:'Safety', desc:'Bypass detection'},
  altGen:     {on:false, label:'Alt Gen',        cat:'Safety', desc:'Generate alt name', isBtn:true}
};

var S = {
  kaRange: 4.5,
  kaCPS: 8,
  aimSmooth: 0.12,
  speedMult: 1.3,
  aclickCPS: 10,
  espColor: '#00ff88',
  // Anti-ban settings (from Dr4am pattern)
  abDelayMin: 100,
  abDelayMax: 300,
  abRotSmooth: 0.1,
  abMaxAPS: 5
};

// ═══════════════════════════════════════
// ALT ACCOUNT GENERATOR
// ═══════════════════════════════════════
var altWords = ['Shadow','Dark','Ice','Fire','Storm','Nova','Blaze','Frost','Ghost','Void',
  'Neon','Flux','Bolt','Drift','Edge','Hex','Jinx','Kite','Lynx','Onyx','Pixel','Raze',
  'Sage','Vex','Warp','Xeno','Zap','Arc','Byte','Crux','Dusk','Echo','Fang','Grim'];

function genAltName() {
  var w1 = altWords[Math.floor(Math.random()*altWords.length)];
  var w2 = altWords[Math.floor(Math.random()*altWords.length)];
  var num = Math.floor(Math.random()*999);
  return w1 + w2 + num;
}

function applyAlt() {
  var name = genAltName();
  // Try to set the name in the game's name input
  var applied = false;

  // Method 1: Find the name input field on the main menu
  var inputs = document.querySelectorAll('input[type="text"], input[placeholder*="name" i], input[placeholder*="Name" i]');
  for(var i=0; i<inputs.length; i++) {
    var inp = inputs[i];
    if(inp.offsetParent !== null) { // visible
      var nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      nativeSetter.call(inp, name);
      inp.dispatchEvent(new Event('input', {bubbles:true}));
      inp.dispatchEvent(new Event('change', {bubbles:true}));
      applied = true;
      break;
    }
  }

  // Method 2: Try localStorage (bloxd stores name there)
  try {
    localStorage.setItem('playerName', name);
    localStorage.setItem('bloxd_playerName', name);
    localStorage.setItem('name', name);
  } catch(e){}

  // Show the generated name
  if(statusEl) {
    statusEl.textContent = '✓ Alt: ' + name;
    statusEl.style.color = '#ff0';
    setTimeout(function(){ updateStatus(); }, 3000);
  }
  console.log('[BX] Alt generated: ' + name + (applied ? ' (applied to input)' : ' (saved to localStorage - refresh to use)'));
}

// ═══════════════════════════════════════
// GAME API
// ═══════════════════════════════════════
var game = {
  _posIdx: null,
  _moveIdx: null,
  _heldIdx: null,

  // Discover correct entity function indices
  discoverIndices: function() {
    if(!G.noa || !G.noa.entities) return;
    var vals = Object.values(G.noa.entities);
    var pid = G.pid;
    // Find getPosition (returns obj with .position array of 3)
    for(var i=20; i<50; i++){
      if(typeof vals[i] !== 'function') continue;
      try {
        var r = vals[i](pid);
        if(r && r.position && r.position.length === 3) {
          game._posIdx = i;
          break;
        }
      } catch(e){}
    }
    // Find getMoveState (returns obj with .running or .maxSpeed)
    for(var i=20; i<50; i++){
      if(typeof vals[i] !== 'function' || i === game._posIdx) continue;
      try {
        var r2 = vals[i](pid);
        if(r2 && (r2.running !== undefined || r2.maxSpeed !== undefined)) {
          game._moveIdx = i;
          break;
        }
      } catch(e){}
    }
    // Find getHeldItem (returns obj with .attributes or null)
    for(var i=20; i<50; i++){
      if(typeof vals[i] !== 'function' || i === game._posIdx || i === game._moveIdx) continue;
      try {
        var r3 = vals[i](pid);
        if(r3 && (r3.attributes !== undefined || r3.id !== undefined)) {
          game._heldIdx = i;
          break;
        }
      } catch(e){}
    }
    // Defaults from Steroids indices
    if(!game._posIdx) game._posIdx = 28;
    if(!game._moveIdx) game._moveIdx = 36;
    if(!game._heldIdx) game._heldIdx = 39;
    console.log('[BX] Indices: pos='+game._posIdx+' move='+game._moveIdx+' held='+game._heldIdx);
  },

  getPos: function(id) {
    if(!G.noa) return null;
    try {
      var v = Object.values(G.noa.entities);
      var idx = game._posIdx || 28;
      if(typeof v[idx]==='function') {
        var r = v[idx](id);
        if(r && r.position) return r.position;
      }
    } catch(e){}
    try {
      var s = G.noa.entities.getState(id, 'position');
      if(s && s.position) return s.position;
    } catch(e){}
    return null;
  },

  getMove: function(id) {
    if(!G.noa) return null;
    try {
      var v = Object.values(G.noa.entities);
      var idx = game._moveIdx || 36;
      if(typeof v[idx]==='function') return v[idx](id);
    } catch(e){}
    try { return G.noa.entities.getState(id, 'movement'); } catch(e){}
    return null;
  },

  getHeldItem: function(id) {
    if(!G.noa) return null;
    try {
      var v = Object.values(G.noa.entities);
      var idx = game._heldIdx || 39;
      if(typeof v[idx]==='function') return v[idx](id);
    } catch(e){}
    return null;
  },

  getPhysics: function(id) {
    if(!G.noa) return null;
    try { return G.noa.entities.getState(id, 'physics'); } catch(e){}
    return null;
  },

  getItemName: function(id) {
    var item = game.getHeldItem(id);
    if(!item) return '';
    try {
      if(item.attributes && item.attributes.customDisplayName) return item.attributes.customDisplayName;
      if(item.displayName) return item.displayName;
      if(item.name) return item.name;
      if(item.id) return String(item.id);
    } catch(e){}
    return '';
  },

  getPlayers: function() {
    if(!G.noa) return [];
    var me = G.pid;
    var myPos = game.getPos(me);
    if(!myPos) return [];
    var out = [];
    for(var id=0; id<100; id++){
      if(id===me) continue;
      try {
        var pos = game.getPos(id);
        if(!pos) continue;
        var d = dist(myPos, pos);
        if(d > 0.1 && d < 80) out.push({id:id, pos:pos, dist:d});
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
    var cx = r.left + r.width/2 + rand(-2,2);
    var cy = r.top + r.height/2 + rand(-2,2);
    var base = {
      bubbles:true, cancelable:true,
      clientX:cx, clientY:cy,
      button:btn, buttons:btn===0?1:2
    };
    c.dispatchEvent(new PointerEvent('pointerdown', base));
    c.dispatchEvent(new MouseEvent('mousedown', base));
    var delay = M.antiBan.on ? rand(S.abDelayMin/4, S.abDelayMax/4) : rand(20,40);
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup', base));
      c.dispatchEvent(new MouseEvent('mouseup', base));
    }, delay);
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
    var smooth = M.antiBan.on ? S.abRotSmooth : S.aimSmooth;
    cam.heading = cy + dY * smooth;
    cam.pitch = cp + (pitch - cp) * smooth;
  }
};

// ═══════════════════════════════════════
// INJECTION — 4 methods with logging
// ═══════════════════════════════════════
function setNoa(noa, method) {
  if(G.injected) return false;
  if(!noa || !noa.entities) return false;
  G.noa = noa;
  G.injected = true;
  G.method = method;
  G.pid = noa.playerEntity !== undefined ? noa.playerEntity : 1;
  window.noa = noa;
  console.log('%c[BX] HOOKED via '+method+' pid='+G.pid, 'color:#0f0;font-size:14px;font-weight:bold');
  game.discoverIndices();
  updateStatus();
  startLoop();
  return true;
}

// 1. Descriptor scan — most reliable for bookmarklet (post-load)
function hookDescriptor() {
  try {
    var desc = Object.getOwnPropertyDescriptors(window);
    var keys = Object.keys(desc);
    var wpKey = null;
    for(var i=0; i<keys.length; i++) {
      try {
        var d = desc[keys[i]];
        if(!d || !d.set) continue;
        var str = d.set.toString();
        if(str.indexOf('++') !== -1 || str.indexOf('+ +') !== -1) {
          wpKey = keys[i];
          break;
        }
      } catch(e){}
    }
    if(!wpKey) {
      console.log('[BX] desc: no webpack property found');
      return false;
    }
    console.log('[BX] desc: found webpack at window.'+wpKey);
    // Self-assign to trigger setter
    var arr = window[wpKey];
    window[wpKey] = arr;
    arr = window[wpKey];
    // Push fake module to get require
    var wp = null;
    var fakeId = Math.floor(Math.random()*9999999)+1;
    arr.push([[fakeId], {}, function(r){ wp = r; }]);
    if(!wp) {
      console.log('[BX] desc: push did not yield require');
      return false;
    }
    console.log('[BX] desc: got webpack require');
    G.wpRequire = wp;
    return findNoa(wp, 'desc');
  } catch(e) {
    console.log('[BX] desc error:', e.message);
    return false;
  }
}

// 2. webpackChunkbloxd direct
function hookChunk() {
  try {
    if(!window.webpackChunkbloxd) {
      console.log('[BX] chunk: webpackChunkbloxd not found');
      return false;
    }
    var wp = null;
    var fakeId = Math.floor(Math.random()*90000)+10000;
    window.webpackChunkbloxd.push([[fakeId], {}, function(r){ wp = r; }]);
    if(!wp) {
      console.log('[BX] chunk: push did not yield require');
      return false;
    }
    console.log('[BX] chunk: got webpack require');
    G.wpRequire = wp;
    return findNoa(wp, 'chunk');
  } catch(e) {
    console.log('[BX] chunk error:', e.message);
    return false;
  }
}

// Search webpack modules for noa engine
function findNoa(wp, label) {
  // Search module cache (wp.c)
  var cacheKeys = [];
  try { if(wp.c) cacheKeys = Object.keys(wp.c); } catch(e){}
  console.log('[BX] '+label+': searching '+cacheKeys.length+' cached modules');

  for(var i=0; i<cacheKeys.length; i++) {
    try {
      var mod = wp.c[cacheKeys[i]];
      var exp = mod && mod.exports;
      if(!exp) continue;

      // Direct match
      if(exp.entities) { if(setNoa(exp, label+'.c.direct')) return true; }

      // Default export
      if(exp.default && exp.default.entities) { if(setNoa(exp.default, label+'.c.default')) return true; }

      // Sub-properties (bloxdProps pattern)
      if(typeof exp === 'object') {
        var sk = Object.keys(exp);
        for(var j=0; j<sk.length; j++) {
          try {
            var sub = exp[sk[j]];
            if(sub && typeof sub === 'object' && sub.entities) {
              if(setNoa(sub, label+'.c.sub')) return true;
            }
          } catch(e2){}
        }
      }
    } catch(e){}
  }

  // Try requiring uncached modules
  var modKeys = [];
  try { if(wp.m) modKeys = Object.keys(wp.m); } catch(e){}
  console.log('[BX] '+label+': trying '+modKeys.length+' module definitions');

  for(var i=0; i<modKeys.length; i++) {
    if(wp.c && wp.c[modKeys[i]]) continue; // skip cached
    try {
      var m = wp(modKeys[i]);
      if(!m) continue;
      if(m.entities) { if(setNoa(m, label+'.m.direct')) return true; }
      if(m.default && m.default.entities) { if(setNoa(m.default, label+'.m.default')) return true; }
      if(typeof m === 'object') {
        var sk2 = Object.keys(m);
        for(var j=0; j<sk2.length; j++) {
          try {
            var sub2 = m[sk2[j]];
            if(sub2 && typeof sub2 === 'object' && sub2.entities) {
              if(setNoa(sub2, label+'.m.sub')) return true;
            }
          } catch(e3){}
        }
      }
    } catch(e){}
  }
  console.log('[BX] '+label+': noa not found in modules');
  return false;
}

// 3. Function.prototype.call hook (Proxy-based, looks native)
function hookFnCall() {
  try {
    var captured = false;
    var hookedCall = function(thisArg) {
      if(!captured) {
        for(var i=0; i<Math.min(arguments.length, 5); i++) {
          try {
            var a = arguments[i];
            if(a && a.entities && (a.bloxd || a.camera || a.rendering)) {
              captured = true;
              setNoa(a, 'fn.call');
              break;
            }
          } catch(e){}
        }
      }
      return _origCall.apply(this, arguments);
    };
    // Use Proxy so toString returns native code
    Function.prototype.call = makeNative(hookedCall, _origCall);
    console.log('[BX] fn.call hook installed (native proxy)');
  } catch(e) {
    console.log('[BX] fn.call error:', e.message);
  }
}

// 4. Window scan
function scanWindow() {
  try { if(window.noa && window.noa.entities) return setNoa(window.noa, 'win.noa'); } catch(e){}
  try {
    var keys = Object.keys(window);
    for(var i=0; i<keys.length; i++) {
      try {
        var v = window[keys[i]];
        if(v && typeof v === 'object' && v.entities && !v.__bx4) {
          if(setNoa(v, 'win.scan')) return true;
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
var lastKA = 0, lastAC = 0, lastAnchor = 0, lastCart = 0, lastMace = 0;
var origSpeed = null;
var prevY = null; // track fall height for mace

function startLoop() {
  if(loopId) return;
  loopId = setInterval(tick, 50);
}

function canAttack() {
  if(!M.antiBan.on) return true;
  var now = Date.now();
  if(now - G.attackResetTime > 1000) {
    G.attackCount = 0;
    G.attackResetTime = now;
  }
  if(G.attackCount >= S.abMaxAPS) return false;
  G.attackCount++;
  return true;
}

function getAttackDelay() {
  if(M.antiBan.on) return rand(S.abDelayMin, S.abDelayMax);
  return 1000 / S.kaCPS;
}

function tick() {
  if(!G.noa || !G.injected) return;
  var now = Date.now();
  var myPos = game.getPos(G.pid);
  if(!myPos) return;

  // ── SPEED (capped with anti-ban) ──
  if(M.speed.on) {
    try {
      var mv = game.getMove(G.pid);
      if(mv) {
        if(origSpeed===null) origSpeed = mv.maxSpeed;
        var mult = M.antiBan.on ? Math.min(S.speedMult, 1.3) : S.speedMult;
        mv.maxSpeed = origSpeed * mult;
      }
    } catch(e){}
  } else if(origSpeed!==null) {
    try { var mv2 = game.getMove(G.pid); if(mv2) mv2.maxSpeed = origSpeed; } catch(e){}
    origSpeed = null;
  }

  // ── AUTO SPRINT ──
  if(M.autoSprint.on) {
    try { var mv3 = game.getMove(G.pid); if(mv3) mv3.running = true; } catch(e){}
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

  // ── AUTO ANCHOR ──
  if(M.autoAnchor.on && now - lastAnchor > 500) {
    try {
      var itemName = game.getItemName(G.pid).toLowerCase();
      if(itemName.indexOf('anchor') !== -1 || itemName.indexOf('crystal') !== -1) {
        game.click(2); // right click to place
        lastAnchor = now;
      }
    } catch(e){}
  }

  // ── AUTO CART ──
  if(M.autoCart.on && now - lastCart > 800) {
    try {
      var cartName = game.getItemName(G.pid).toLowerCase();
      if(cartName.indexOf('cart') !== -1 || cartName.indexOf('minecart') !== -1) {
        game.click(2); // right click to place
        lastCart = now;
      }
    } catch(e){}
  }

  // ── AUTO MACE (attack when falling for bonus damage) ──
  if(M.autoMace.on) {
    try {
      var maceName = game.getItemName(G.pid).toLowerCase();
      if(maceName.indexOf('mace') !== -1) {
        var ph3 = game.getPhysics(G.pid);
        var curY = myPos[1];
        if(prevY !== null && prevY - curY > 1.5) {
          // Falling — check for nearby players
          var players = game.getPlayers();
          if(players.length > 0 && players[0].dist < 5 && now - lastMace > 200) {
            game.lookAt(players[0].pos, myPos);
            game.click(0);
            lastMace = now;
          }
        }
        prevY = curY;
      } else {
        prevY = null;
      }
    } catch(e){}
  }

  // ── COMBAT (with anti-ban rate limiting) ──
  var players = [];
  if(M.killAura.on || M.aimbot.on || M.triggerBot.on) {
    players = game.getPlayers();
  }

  // Kill Aura
  if(M.killAura.on && players.length > 0) {
    var kaDelay = getAttackDelay();
    if(now - lastKA >= kaDelay && canAttack()) {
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
    try { if(G.noa._targetedEntity && canAttack()) game.click(0); } catch(e){}
  }

  // Auto Click
  if(M.autoClickL.on) {
    var aclDelay = M.antiBan.on ? rand(S.abDelayMin, S.abDelayMax) : 1000/S.aclickCPS;
    if(now - lastAC >= aclDelay && canAttack()) {
      game.click(0);
      lastAC = now;
    }
  }

  // Scaffold
  if(M.scaffold.on) {
    try {
      var ph4 = game.getPhysics(G.pid);
      if(ph4 && ph4.body && ph4.body.velocity && ph4.body.velocity[1] < -0.1) game.click(2);
    } catch(e){}
  }
}

// ═══════════════════════════════════════
// ESP OVERLAY
// ═══════════════════════════════════════
var espCvs=null, espCtx=null, espAnim=null;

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
  espCvs=null; espCtx=null; espAnim=null;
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
    var p = players[i], sp = w2s(p.pos, myPos);
    if(!sp) continue;
    if(M.esp.on) {
      var h=90/Math.max(p.dist,1), w=h*0.5;
      espCtx.strokeStyle=S.espColor; espCtx.lineWidth=2;
      espCtx.strokeRect(sp.x-w/2,sp.y-h,w,h);
      espCtx.fillStyle='#fff'; espCtx.font='11px monospace'; espCtx.textAlign='center';
      espCtx.fillText(Math.round(p.dist)+'m',sp.x,sp.y+12);
    }
    if(M.tracers.on) {
      espCtx.beginPath();
      espCtx.moveTo(espCvs.width/2,espCvs.height);
      espCtx.lineTo(sp.x,sp.y);
      espCtx.strokeStyle='rgba(0,255,136,0.4)'; espCtx.lineWidth=1;
      espCtx.stroke();
    }
  }
}
function w2s(wp,myPos) {
  if(!G.noa||!G.noa.camera) return null;
  var dx=wp[0]-myPos[0],dy=wp[1]-myPos[1],dz=wp[2]-myPos[2];
  var cam=G.noa.camera,yaw=cam.heading||0,pitch=cam.pitch||0;
  var rx=dx*Math.cos(-yaw)-dz*Math.sin(-yaw);
  var rz=dx*Math.sin(-yaw)+dz*Math.cos(-yaw);
  var ry=dy*Math.cos(-pitch)-rz*Math.sin(-pitch);
  var rz2=dy*Math.sin(-pitch)+rz*Math.cos(-pitch);
  if(rz2<=0.1) return null;
  var fov=70,aspect=window.innerWidth/window.innerHeight;
  var sc=1/Math.tan(fov/2*Math.PI/180);
  var sx=(rx*sc/rz2/aspect+1)*window.innerWidth/2;
  var sy=(-ry*sc/rz2+1)*window.innerHeight/2;
  if(sx<-50||sx>window.innerWidth+50||sy<-50||sy>window.innerHeight+50) return null;
  return {x:sx,y:sy};
}

// ═══════════════════════════════════════
// TOUCH UI
// ═══════════════════════════════════════
var panel, statusEl, curCat='Combat';

function createUI() {
  var old=document.getElementById('bx-p'); if(old) old.remove();
  var s=document.createElement('style');
  s.textContent='#bx-p{position:fixed!important;top:60px!important;right:8px!important;width:215px!important;'+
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
    'border-bottom:1px solid rgba(255,255,255,0.05)!important;flex-wrap:wrap!important}'+
    '.bxT{flex:1!important;padding:5px 0!important;text-align:center!important;font-size:10px!important;'+
    'border-radius:6px!important;cursor:pointer!important;color:#888!important;background:0 0!important;'+
    'border:0!important;min-width:48px!important}'+
    '.bxT.a{background:rgba(0,255,136,0.12)!important;color:#0f8!important}'+
    '#bx-ms{padding:4px 6px 8px!important;max-height:260px!important;overflow-y:auto!important}'+
    '.bxM{display:flex!important;align-items:center!important;justify-content:space-between!important;'+
    'padding:6px 8px!important;margin:2px 0!important;border-radius:8px!important;background:rgba(255,255,255,0.03)!important}'+
    '.bxMi{flex:1!important}.bxMn{font-size:12px!important;font-weight:600!important;color:#ddd!important}'+
    '.bxMd{font-size:10px!important;color:#666!important;margin-top:1px!important}'+
    '.bxG{width:38px!important;height:20px!important;border-radius:10px!important;'+
    'background:rgba(255,255,255,0.1)!important;cursor:pointer!important;position:relative!important;'+
    'transition:background .2s!important;flex-shrink:0!important;margin-left:6px!important;border:0!important}'+
    '.bxG.on{background:rgba(0,255,136,0.5)!important}'+
    '.bxG::after{content:""!important;position:absolute!important;top:2px!important;left:2px!important;'+
    'width:16px!important;height:16px!important;border-radius:50%!important;background:#fff!important;'+
    'transition:transform .2s!important}.bxG.on::after{transform:translateX(18px)!important}'+
    '.bxMin{background:0 0!important;border:0!important;color:#888!important;font-size:18px!important;'+
    'cursor:pointer!important;padding:0 4px!important}'+
    '#bx-ms::-webkit-scrollbar{width:3px!important}'+
    '#bx-ms::-webkit-scrollbar-thumb{background:rgba(0,255,136,0.3)!important;border-radius:2px!important}'+
    '.bxC #bx-tabs,.bxC #bx-ms,.bxC #bx-st{display:none!important}';
  document.head.appendChild(s);

  panel=document.createElement('div'); panel.id='bx-p';
  var hdr=document.createElement('div'); hdr.className='bxH';
  hdr.innerHTML='<span>BX v4.1</span>';
  var mb=document.createElement('button'); mb.className='bxMin'; mb.textContent='−';
  mb.onclick=function(e){ e.stopPropagation(); panel.classList.toggle('bxC');
    mb.textContent=panel.classList.contains('bxC')?'+':'−'; };
  hdr.appendChild(mb); panel.appendChild(hdr);

  statusEl=document.createElement('div'); statusEl.id='bx-st';
  statusEl.textContent='⏳ Injecting...'; panel.appendChild(statusEl);

  var tabs=document.createElement('div'); tabs.id='bx-tabs';
  ['Combat','Move','Render','Safety'].forEach(function(cat){
    var t=document.createElement('button');
    t.className='bxT'+(cat===curCat?' a':'');
    t.textContent=cat;
    t.onclick=function(){ curCat=cat;
      tabs.querySelectorAll('.bxT').forEach(function(b){b.classList.remove('a');});
      t.classList.add('a'); renderMods(); };
    tabs.appendChild(t);
  });
  panel.appendChild(tabs);

  var ms=document.createElement('div'); ms.id='bx-ms';
  panel.appendChild(ms);
  document.body.appendChild(panel);
  renderMods();
  makeDrag(panel,hdr);
}

function renderMods() {
  var el=document.getElementById('bx-ms'); if(!el) return;
  el.innerHTML='';
  var keys=Object.keys(M);
  for(var i=0;i<keys.length;i++){
    var k=keys[i],m=M[k]; if(m.cat!==curCat) continue;
    var row=document.createElement('div'); row.className='bxM';
    var info=document.createElement('div'); info.className='bxMi';
    info.innerHTML='<div class="bxMn">'+m.label+'</div><div class="bxMd">'+m.desc+'</div>';
    row.appendChild(info);

    if(m.isBtn) {
      // Action button (like Alt Gen)
      var ab=document.createElement('button');
      ab.style.cssText='background:rgba(0,255,136,0.2)!important;color:#0f8!important;border:1px solid rgba(0,255,136,0.3)!important;'+
        'border-radius:6px!important;padding:4px 10px!important;font-size:11px!important;cursor:pointer!important;flex-shrink:0!important';
      ab.textContent='GO';
      (function(key){
        ab.onclick=function(){
          if(key==='altGen') applyAlt();
        };
      })(k);
      row.appendChild(ab);
    } else {
      var btn=document.createElement('button');
      btn.className='bxG'+(m.on?' on':'');
      (function(key,b){
        b.onclick=function(){
          M[key].on=!M[key].on; b.classList.toggle('on',M[key].on);
          if(key==='esp'||key==='tracers'){ if(M.esp.on||M.tracers.on) startESP(); else stopESP(); }
        };
      })(k,btn);
      row.appendChild(btn);
    }
    el.appendChild(row);
  }
}

function updateStatus(msg) {
  if(!statusEl) return;
  if(msg){ statusEl.textContent=msg; return; }
  if(G.injected){
    statusEl.textContent='✓ '+G.method+' | #'+G.pid;
    statusEl.style.color='#0f8';
  }
}

function makeDrag(el,handle) {
  var sx,sy,ox,oy,dragging=false;
  function start(e){ dragging=true; var t=e.touches?e.touches[0]:e;
    sx=t.clientX;sy=t.clientY;ox=el.offsetLeft;oy=el.offsetTop;e.preventDefault(); }
  function move(e){ if(!dragging)return; var t=e.touches?e.touches[0]:e;
    el.style.left=(ox+t.clientX-sx)+'px';el.style.top=(oy+t.clientY-sy)+'px';el.style.right='auto'; }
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
  hookFnCall(); // passive hook for future noa refs

  var attempts = 0, maxAttempts = 60;
  function tryInject() {
    attempts++;
    if(G.injected) return;
    updateStatus('⏳ Injecting... ('+attempts+'/'+maxAttempts+')');

    // Try descriptor scan first (most reliable post-load)
    if(hookDescriptor()) return;
    // Then try named chunk array
    if(hookChunk()) return;
    // Then try window scan
    if(scanWindow()) return;

    if(attempts < maxAttempts) {
      setTimeout(tryInject, 500);
    } else {
      updateStatus('✗ Failed — rejoin & reload');
      statusEl.style.color = '#f44';
    }
  }
  // Small delay to let game finish loading
  setTimeout(tryInject, 300);
}

if(document.readyState==='loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
})();
