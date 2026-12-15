// Bloxd.io Client v3.0 — Rebuilt Dec 2026
// Dual injection: webpack array + Function.prototype.call
// Anti-detection: all hooks use Proxy (stringifies as native code)
(function(){
'use strict';
if(window.__bxClient3) return;
window.__bxClient3 = true;

// ══════════════════════════════════════════════════════
// CORE STATE
// ══════════════════════════════════════════════════════
var G = {
  noa: null,
  injected: false,
  hookMethod: '',
  playerId: 1,
  canvas: null,
  scene: null,
  engine: null
};

// Module toggles
var M = {
  killAura:    { on: false, label: 'Kill Aura',    cat: 'Combat',   desc: 'Auto-hit nearby players' },
  aimbot:      { on: false, label: 'Aimbot',        cat: 'Combat',   desc: 'Snap aim to nearest' },
  triggerBot:  { on: false, label: 'Trigger Bot',   cat: 'Combat',   desc: 'Auto-attack on crosshair' },
  autoClickL:  { on: false, label: 'Auto Click L',  cat: 'Combat',   desc: 'Auto left click' },
  autoClickR:  { on: false, label: 'Auto Click R',  cat: 'Combat',   desc: 'Auto right click' },
  antiShake:   { on: false, label: 'Anti Shake',    cat: 'Combat',   desc: 'Reduce screen shake' },
  speed:       { on: false, label: 'Speed',         cat: 'Movement', desc: 'Move faster (subtle)' },
  autoSprint:  { on: false, label: 'Auto Sprint',   cat: 'Movement', desc: 'Always sprint' },
  infJump:     { on: false, label: 'Inf Jump',      cat: 'Movement', desc: 'Jump in air' },
  scaffold:    { on: false, label: 'Scaffold',      cat: 'Movement', desc: 'Auto-place blocks below' },
  noFall:      { on: false, label: 'No Fall',       cat: 'Movement', desc: 'No fall damage' },
  fastCrouch:  { on: false, label: 'Fast Crouch',   cat: 'Movement', desc: 'Crouch without slowdown' },
  esp:         { on: false, label: 'ESP',           cat: 'Render',   desc: 'See players thru walls' },
  tracers:     { on: false, label: 'Tracers',       cat: 'Render',   desc: 'Lines to players' },
  chams:       { on: false, label: 'Chams',         cat: 'Render',   desc: 'Highlight player meshes' },
  fullBright:  { on: false, label: 'Full Bright',   cat: 'Render',   desc: 'No darkness' }
};

// Settings
var S = {
  killAuraRange: 4.5,
  killAuraCPS: 10,
  aimbotSmooth: 0.3,
  speedMultiplier: 1.35,
  autoClickCPS: 12,
  espColor: '#00ff88'
};

// ══════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ══════════════════════════════════════════════════════
var objectUtils = {
  keys: function(o) {
    var r = [];
    for (var k in o) if (o != null) r.push(k);
    return r;
  },
  values: function(o) {
    var keys = objectUtils.keys(o), r = [];
    for (var i = 0; i < keys.length; i++) {
      r.push(o[keys[i]]);
    }
    return r;
  }
};

function dist3d(a, b) {
  if (!a || !b) return Infinity;
  var dx = a[0]-b[0], dy = a[1]-b[1], dz = a[2]-b[2];
  return Math.sqrt(dx*dx + dy*dy + dz*dz);
}

function normalize(v) {
  var len = Math.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]);
  if (len === 0) return [0,0,0];
  return [v[0]/len, v[1]/len, v[2]/len];
}

// ══════════════════════════════════════════════════════
// NOA API WRAPPER
// Dynamic method discovery — works across obfuscation
// ══════════════════════════════════════════════════════
var noaAPI = {
  getPosition: function(eid) {
    if (!G.noa) return null;
    try {
      // Method 1: getState
      var s = G.noa.entities.getState(eid, 'position');
      if (s && s.position) return s.position;
    } catch(e) {}
    try {
      // Method 2: indexed access
      var vals = objectUtils.values(G.noa.entities);
      for (var i = 0; i < vals.length; i++) {
        if (typeof vals[i] === 'function' && vals[i].length === 1) {
          try {
            var r = vals[i](eid);
            if (r && r.position && Array.isArray(r.position)) return r.position;
          } catch(e2) {}
        }
      }
    } catch(e) {}
    return null;
  },

  getMovement: function(eid) {
    if (!G.noa) return null;
    try {
      return G.noa.entities.getState(eid, 'movement');
    } catch(e) {}
    return null;
  },

  getMoveState: function(eid) {
    if (!G.noa) return null;
    try {
      var vals = objectUtils.values(G.noa.entities);
      // getMoveState is typically at index 36
      if (typeof vals[36] === 'function') {
        try { return vals[36](eid); } catch(e) {}
      }
      // fallback: search
      for (var i = 20; i < 50; i++) {
        if (typeof vals[i] === 'function' && vals[i].length === 1) {
          try {
            var r = vals[i](eid);
            if (r && (r.jumping !== undefined || r.running !== undefined)) return r;
          } catch(e) {}
        }
      }
    } catch(e) {}
    return null;
  },

  getHeldItem: function(eid) {
    if (!G.noa) return null;
    try {
      var vals = objectUtils.values(G.noa.entities);
      var fn = vals.find(function(e) {
        return e && e.length === 1 && typeof e === 'function' &&
               e.toString().length < 13 && e.toString().includes(').');
      });
      if (fn) return fn(eid);
    } catch(e) {}
    return null;
  },

  getPhysicsBody: function(eid) {
    if (!G.noa) return null;
    try {
      var s = G.noa.entities.getState(eid, 'physics');
      if (s && s.body) return s.body;
    } catch(e) {}
    return null;
  },

  getAllEntityIds: function() {
    if (!G.noa) return [];
    try {
      // noa stores entities — get all IDs
      var ids = [];
      var ents = G.noa.entities;
      // Try the standard way
      if (ents && ents.getStatesList) {
        var list = ents.getStatesList('position');
        if (list) {
          for (var i = 0; i < list.length; i++) {
            if (list[i] && list[i].__id !== undefined) ids.push(list[i].__id);
          }
          if (ids.length > 0) return ids;
        }
      }
      // Fallback: iterate known entity IDs (1-100)
      for (var id = 0; id < 100; id++) {
        try {
          var pos = noaAPI.getPosition(id);
          if (pos && (pos[0] !== 0 || pos[1] !== 0 || pos[2] !== 0)) {
            ids.push(id);
          }
        } catch(e) {}
      }
      return ids;
    } catch(e) {}
    return [];
  },

  getOtherPlayers: function() {
    var all = noaAPI.getAllEntityIds();
    var me = G.playerId;
    var myPos = noaAPI.getPosition(me);
    var players = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i] === me) continue;
      var pos = noaAPI.getPosition(all[i]);
      if (!pos) continue;
      var d = dist3d(myPos, pos);
      // Filter: only entities within 100 blocks, likely players
      if (d < 100 && d > 0.1) {
        players.push({ id: all[i], pos: pos, dist: d });
      }
    }
    players.sort(function(a,b) { return a.dist - b.dist; });
    return players;
  },

  fireClickEvent: function(button) {
    var c = G.canvas || document.querySelector('#noa-canvas') || document.querySelector('canvas');
    if (!c) return;
    var rect = c.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    var opts = {
      bubbles: true, cancelable: true,
      clientX: cx, clientY: cy,
      button: button, buttons: button === 0 ? 1 : 2,
      isTrusted: false
    };
    c.dispatchEvent(new PointerEvent('pointerdown', opts));
    setTimeout(function() {
      c.dispatchEvent(new PointerEvent('pointerup', opts));
    }, 30 + Math.random() * 20);
  }
};

// ══════════════════════════════════════════════════════
// INJECTION — Dual method with Proxy anti-detection
// ══════════════════════════════════════════════════════

function attemptSetNoa(noa, method) {
  if (G.injected) return;
  if (!noa || !noa.entities) return;
  // Verify it's a real noa object
  if (typeof noa.entities.getState !== 'function') return;
  G.noa = noa;
  G.injected = true;
  G.hookMethod = method;
  G.canvas = document.querySelector('#noa-canvas') || document.querySelector('canvas');
  G.playerId = noa.playerEntity || 1;
  window.noa = noa;
  try {
    if (noa.rendering && noa.rendering._scene) G.scene = noa.rendering._scene;
    if (noa.rendering && noa.rendering._engine) G.engine = noa.rendering._engine;
    if (window.BABYLON) G.engine = window.BABYLON.Engine?.LastCreatedEngine;
  } catch(e) {}
  updateStatusUI();
  startModuleLoop();
  console.log('%c[BX] Hooked via ' + method, 'color:#0f0;font-weight:bold');
}

// METHOD 1: Webpack array hook
// Find the webpack push array on window, inject a fake module to get wpRequire
function hookWebpack() {
  try {
    var descriptors = Object.getOwnPropertyDescriptors(window);
    var wpName = Object.keys(descriptors).find(function(key) {
      try {
        return descriptors[key] && descriptors[key].set &&
               descriptors[key].set.toString().includes('+ +');
      } catch(e) { return false; }
    });
    if (!wpName || !window[wpName]) return false;

    var wpInstance = window[wpName];
    var fakeId = Math.floor(Math.random() * 9999999 + 1);
    var wpRequire = null;

    wpInstance.push([
      [fakeId],
      {},
      function(req) { wpRequire = req; }
    ]);

    if (!wpRequire || !wpRequire.m) return false;

    // Search webpack modules for noa
    var moduleKeys = Object.keys(wpRequire.m);
    for (var i = 0; i < moduleKeys.length; i++) {
      try {
        var mod = wpRequire(moduleKeys[i]);
        if (mod && mod.entities && typeof mod.entities.getState === 'function') {
          attemptSetNoa(mod, 'webpack');
          return true;
        }
        // Check default export
        if (mod && mod.default && mod.default.entities) {
          attemptSetNoa(mod.default, 'webpack-default');
          return true;
        }
        // Check nested
        if (mod && typeof mod === 'object') {
          var subKeys = Object.keys(mod);
          for (var j = 0; j < subKeys.length; j++) {
            var sub = mod[subKeys[j]];
            if (sub && sub.entities && typeof sub.entities.getState === 'function') {
              attemptSetNoa(sub, 'webpack-nested');
              return true;
            }
          }
        }
      } catch(e) {}
    }
  } catch(e) {}
  return false;
}

// METHOD 2: Function.prototype.call hook (Proxy-based for stealth)
function hookFunctionCall() {
  try {
    var _origCall = Function.prototype.call;
    var captured = false;

    Object.defineProperty(Function.prototype, 'call', {
      enumerable: false,
      configurable: true,
      writable: true,
      value: new Proxy(_origCall, {
        apply: function(target, thisArg, argsList) {
          if (!captured && argsList.length > 0) {
            try {
              var c = argsList[0]; // first argument is `this` for the original call
              // Look for noa being passed as an argument
              if (c && c.entities && c.bloxd) {
                captured = true;
                attemptSetNoa(c, 'fn.call');
              }
              // Also check subsequent args
              for (var i = 1; i < argsList.length && i < 5; i++) {
                var a = argsList[i];
                if (a && a.entities && typeof a.entities.getState === 'function') {
                  captured = true;
                  attemptSetNoa(a, 'fn.call-arg' + i);
                  break;
                }
              }
            } catch(e) {}
          }
          return target.apply(thisArg, argsList);
        }
      })
    });
    return true;
  } catch(e) {
    return false;
  }
}

// METHOD 3: Window polling (last resort)
function pollForNoa() {
  var attempts = 0;
  var maxAttempts = 120; // 60 seconds
  var pollInterval = setInterval(function() {
    attempts++;
    if (G.injected || attempts > maxAttempts) {
      clearInterval(pollInterval);
      if (!G.injected && attempts > maxAttempts) {
        updateStatusUI('Failed — reload & rejoin');
      }
      return;
    }
    // Check window.noa
    try {
      if (window.noa && window.noa.entities) {
        attemptSetNoa(window.noa, 'window.noa');
        clearInterval(pollInterval);
        return;
      }
    } catch(e) {}
    // Check bloxd global
    try {
      if (window.bloxd && window.bloxd.noa) {
        attemptSetNoa(window.bloxd.noa, 'bloxd.noa');
        clearInterval(pollInterval);
        return;
      }
    } catch(e) {}
    // Deep scan window keys for noa-like objects
    if (attempts % 5 === 0) {
      try {
        var keys = Object.keys(window);
        for (var i = 0; i < keys.length; i++) {
          try {
            var v = window[keys[i]];
            if (v && typeof v === 'object' && v.entities &&
                typeof v.entities.getState === 'function' && v.camera) {
              attemptSetNoa(v, 'window-scan');
              clearInterval(pollInterval);
              return;
            }
          } catch(e) {}
        }
      } catch(e) {}
      // Also try webpack on each pass
      hookWebpack();
    }
  }, 500);
}

// ══════════════════════════════════════════════════════
// MODULE ENGINE — runs active modules each tick
// ══════════════════════════════════════════════════════
var moduleLoopId = null;
var lastKillAura = 0;
var lastAutoClick = 0;
var originalMoveSpeed = null;

function startModuleLoop() {
  if (moduleLoopId) return;
  moduleLoopId = setInterval(runModules, 50); // 20 ticks/sec
}

function runModules() {
  if (!G.noa || !G.injected) return;

  var now = Date.now();
  var myPos = noaAPI.getPosition(G.playerId);
  if (!myPos) return;

  // ── SPEED ──
  if (M.speed.on) {
    try {
      var moveComp = noaAPI.getMovement(G.playerId);
      if (moveComp) {
        if (originalMoveSpeed === null) originalMoveSpeed = moveComp.maxSpeed;
        // Subtle: only 1.35x, ramp slowly to avoid detection
        var target = originalMoveSpeed * S.speedMultiplier;
        var current = moveComp.maxSpeed;
        if (current < target) {
          moveComp.maxSpeed = current + (target - current) * 0.1;
        }
      }
    } catch(e) {}
  } else if (originalMoveSpeed !== null) {
    try {
      var mc = noaAPI.getMovement(G.playerId);
      if (mc) mc.maxSpeed = originalMoveSpeed;
      originalMoveSpeed = null;
    } catch(e) {}
  }

  // ── AUTO SPRINT ──
  if (M.autoSprint.on) {
    try {
      var ms = noaAPI.getMoveState(G.playerId);
      if (ms) ms.running = true;
    } catch(e) {}
  }

  // ── INF JUMP ──
  if (M.infJump.on) {
    try {
      var body = noaAPI.getPhysicsBody(G.playerId);
      if (body) body.airborne = false;
    } catch(e) {}
  }

  // ── NO FALL ──
  if (M.noFall.on) {
    try {
      var pb = noaAPI.getPhysicsBody(G.playerId);
      if (pb && pb.velocity && pb.velocity[1] < -0.5) {
        pb.velocity[1] = Math.max(pb.velocity[1], -0.5);
      }
    } catch(e) {}
  }

  // ── FAST CROUCH ──
  if (M.fastCrouch.on) {
    try {
      var mv = noaAPI.getMovement(G.playerId);
      if (mv && mv.crouch) {
        mv.maxSpeed = originalMoveSpeed || mv.maxSpeed;
      }
    } catch(e) {}
  }

  // ── ANTI SHAKE ──
  if (M.antiShake.on) {
    try {
      if (G.noa.camera) {
        G.noa.camera.currentZoom = G.noa.camera.zoomDistance || 0;
      }
    } catch(e) {}
  }

  // ── FULL BRIGHT ──
  if (M.fullBright.on) {
    try {
      if (G.scene) G.scene.ambientColor = new BABYLON.Color3(1,1,1);
    } catch(e) {}
  }

  // ── Get nearby players for combat modules ──
  var players = [];
  if (M.killAura.on || M.aimbot.on || M.triggerBot.on) {
    players = noaAPI.getOtherPlayers();
  }

  // ── KILL AURA ──
  if (M.killAura.on && players.length > 0) {
    var interval = 1000 / S.killAuraCPS;
    if (now - lastKillAura >= interval) {
      var target = null;
      for (var i = 0; i < players.length; i++) {
        if (players[i].dist <= S.killAuraRange) {
          target = players[i];
          break;
        }
      }
      if (target) {
        // Look at target then click
        try {
          lookAtEntity(target.pos, myPos);
        } catch(e) {}
        noaAPI.fireClickEvent(0); // left click = attack
        lastKillAura = now;
      }
    }
  }

  // ── AIMBOT ──
  if (M.aimbot.on && players.length > 0) {
    var nearest = players[0];
    if (nearest && nearest.dist < 20) {
      try {
        lookAtEntity(nearest.pos, myPos);
      } catch(e) {}
    }
  }

  // ── TRIGGER BOT ──
  if (M.triggerBot.on) {
    try {
      var targeted = G.noa.targetedBlock;
      // If looking at entity, attack
      if (G.noa._targetedEntity || (targeted && targeted.entityId)) {
        noaAPI.fireClickEvent(0);
      }
    } catch(e) {}
  }

  // ── AUTO CLICK LEFT ──
  if (M.autoClickL.on) {
    var aclInterval = 1000 / S.autoClickCPS;
    if (now - lastAutoClick >= aclInterval) {
      noaAPI.fireClickEvent(0);
      lastAutoClick = now;
    }
  }

  // ── AUTO CLICK RIGHT ──
  if (M.autoClickR.on) {
    noaAPI.fireClickEvent(2);
  }

  // ── SCAFFOLD ──
  if (M.scaffold.on) {
    try {
      var body2 = noaAPI.getPhysicsBody(G.playerId);
      if (body2 && body2.velocity && body2.velocity[1] < -0.1) {
        // Place block below when falling
        noaAPI.fireClickEvent(2); // right click = place
      }
    } catch(e) {}
  }
}

function lookAtEntity(targetPos, myPos) {
  if (!G.noa || !G.noa.camera) return;
  var dx = targetPos[0] - myPos[0];
  var dy = (targetPos[1] + 1.6) - (myPos[1] + 1.6); // eye height
  var dz = targetPos[2] - myPos[2];
  var distH = Math.sqrt(dx*dx + dz*dz);

  var yaw = Math.atan2(dx, dz);
  var pitch = -Math.atan2(dy, distH);

  // Smooth interpolation
  var smooth = S.aimbotSmooth;
  var cam = G.noa.camera;
  var curYaw = cam.heading !== undefined ? cam.heading : 0;
  var curPitch = cam.pitch !== undefined ? cam.pitch : 0;

  // Normalize angle difference
  var dYaw = yaw - curYaw;
  while (dYaw > Math.PI) dYaw -= 2*Math.PI;
  while (dYaw < -Math.PI) dYaw += 2*Math.PI;

  cam.heading = curYaw + dYaw * smooth;
  cam.pitch = curPitch + (pitch - curPitch) * smooth;
}

// ══════════════════════════════════════════════════════
// ESP RENDERING
// ══════════════════════════════════════════════════════
var espCanvas = null;
var espCtx = null;
var espAnimId = null;

function startESP() {
  if (espCanvas) return;
  espCanvas = document.createElement('canvas');
  espCanvas.id = 'bx-esp-canvas';
  espCanvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:999998';
  document.body.appendChild(espCanvas);
  espCtx = espCanvas.getContext('2d');
  espLoop();
}

function stopESP() {
  if (espAnimId) cancelAnimationFrame(espAnimId);
  if (espCanvas) espCanvas.remove();
  espCanvas = null;
  espCtx = null;
  espAnimId = null;
}

function espLoop() {
  if (!M.esp.on && !M.tracers.on) { stopESP(); return; }
  espAnimId = requestAnimationFrame(espLoop);

  espCanvas.width = window.innerWidth;
  espCanvas.height = window.innerHeight;
  espCtx.clearRect(0, 0, espCanvas.width, espCanvas.height);

  if (!G.noa || !G.injected) return;

  var players = noaAPI.getOtherPlayers();
  var myPos = noaAPI.getPosition(G.playerId);
  if (!myPos) return;

  for (var i = 0; i < players.length; i++) {
    var p = players[i];
    var screenPos = worldToScreen(p.pos);
    if (!screenPos) continue;

    if (M.esp.on) {
      // Draw box
      var boxH = 100 / Math.max(p.dist, 1);
      var boxW = boxH * 0.5;
      espCtx.strokeStyle = S.espColor;
      espCtx.lineWidth = 2;
      espCtx.strokeRect(screenPos.x - boxW/2, screenPos.y - boxH, boxW, boxH);

      // Distance text
      espCtx.fillStyle = '#fff';
      espCtx.font = '11px monospace';
      espCtx.textAlign = 'center';
      espCtx.fillText(Math.round(p.dist) + 'm', screenPos.x, screenPos.y + 12);
    }

    if (M.tracers.on) {
      espCtx.beginPath();
      espCtx.moveTo(espCanvas.width / 2, espCanvas.height);
      espCtx.lineTo(screenPos.x, screenPos.y);
      espCtx.strokeStyle = 'rgba(0,255,136,0.5)';
      espCtx.lineWidth = 1;
      espCtx.stroke();
    }
  }
}

function worldToScreen(worldPos) {
  if (!G.scene || !G.scene.activeCamera) {
    // Fallback: simple projection
    if (!G.noa || !G.noa.camera) return null;
    var myPos = noaAPI.getPosition(G.playerId);
    if (!myPos) return null;

    var dx = worldPos[0] - myPos[0];
    var dy = worldPos[1] - myPos[1];
    var dz = worldPos[2] - myPos[2];

    var cam = G.noa.camera;
    var yaw = cam.heading || 0;
    var pitch = cam.pitch || 0;

    // Rotate by camera yaw
    var rx = dx * Math.cos(-yaw) - dz * Math.sin(-yaw);
    var rz = dx * Math.sin(-yaw) + dz * Math.cos(-yaw);

    // Rotate by pitch
    var ry = dy * Math.cos(-pitch) - rz * Math.sin(-pitch);
    var rz2 = dy * Math.sin(-pitch) + rz * Math.cos(-pitch);

    if (rz2 <= 0.1) return null; // behind camera

    var fov = 70;
    var aspect = window.innerWidth / window.innerHeight;
    var scale = 1 / Math.tan((fov / 2) * Math.PI / 180);

    var sx = (rx * scale / rz2 / aspect + 1) * window.innerWidth / 2;
    var sy = (-ry * scale / rz2 + 1) * window.innerHeight / 2;

    if (sx < -100 || sx > window.innerWidth + 100) return null;
    if (sy < -100 || sy > window.innerHeight + 100) return null;

    return { x: sx, y: sy };
  }

  // Use Babylon.js projection
  try {
    var vec = new BABYLON.Vector3(worldPos[0], worldPos[1] + 1, worldPos[2]);
    var projected = BABYLON.Vector3.Project(
      vec,
      BABYLON.Matrix.Identity(),
      G.scene.getTransformMatrix(),
      G.scene.activeCamera.viewport.toGlobal(G.engine.getRenderWidth(), G.engine.getRenderHeight())
    );
    if (projected.z < 0 || projected.z > 1) return null;
    return { x: projected.x, y: projected.y };
  } catch(e) {
    return null;
  }
}

// ══════════════════════════════════════════════════════
// MOBILE TOUCH UI
// ══════════════════════════════════════════════════════
var panel = null;
var statusEl = null;
var currentCat = 'Combat';

function createUI() {
  // Remove old UI if exists
  var old = document.getElementById('bx-panel');
  if (old) old.remove();

  panel = document.createElement('div');
  panel.id = 'bx-panel';

  var css = document.createElement('style');
  css.textContent = [
    '#bx-panel{position:fixed!important;top:60px!important;right:10px!important;width:220px!important;',
    'background:rgba(15,15,25,0.92)!important;border:1px solid rgba(0,255,136,0.3)!important;',
    'border-radius:12px!important;z-index:2147483647!important;font-family:system-ui,sans-serif!important;',
    'color:#e0e0e0!important;font-size:13px!important;overflow:hidden!important;touch-action:none!important;',
    'backdrop-filter:blur(8px)!important;box-shadow:0 4px 20px rgba(0,0,0,0.5)!important;user-select:none!important}',
    '#bx-panel *{box-sizing:border-box!important;margin:0!important;padding:0!important}',
    '#bx-header{display:flex!important;align-items:center!important;justify-content:space-between!important;',
    'padding:10px 12px!important;background:rgba(0,255,136,0.1)!important;border-bottom:1px solid rgba(0,255,136,0.2)!important;cursor:move!important}',
    '#bx-header span{font-weight:700!important;font-size:14px!important;color:#0f8!important}',
    '#bx-status{padding:6px 12px!important;font-size:11px!important;color:#888!important;border-bottom:1px solid rgba(255,255,255,0.05)!important}',
    '#bx-tabs{display:flex!important;padding:4px!important;gap:3px!important;border-bottom:1px solid rgba(255,255,255,0.05)!important}',
    '.bx-tab{flex:1!important;padding:6px 0!important;text-align:center!important;font-size:11px!important;',
    'border-radius:6px!important;cursor:pointer!important;color:#888!important;background:transparent!important;border:none!important}',
    '.bx-tab.active{background:rgba(0,255,136,0.15)!important;color:#0f8!important}',
    '#bx-mods{padding:4px 8px 8px!important;max-height:300px!important;overflow-y:auto!important}',
    '.bx-mod{display:flex!important;align-items:center!important;justify-content:space-between!important;',
    'padding:8px!important;margin:3px 0!important;border-radius:8px!important;background:rgba(255,255,255,0.03)!important}',
    '.bx-mod-info{flex:1!important}',
    '.bx-mod-name{font-size:12px!important;font-weight:600!important;color:#ddd!important}',
    '.bx-mod-desc{font-size:10px!important;color:#666!important;margin-top:2px!important}',
    '.bx-toggle{width:40px!important;height:22px!important;border-radius:11px!important;',
    'background:rgba(255,255,255,0.1)!important;cursor:pointer!important;position:relative!important;',
    'transition:background .2s!important;flex-shrink:0!important;margin-left:8px!important;border:none!important}',
    '.bx-toggle.on{background:rgba(0,255,136,0.5)!important}',
    '.bx-toggle::after{content:""!important;position:absolute!important;top:3px!important;left:3px!important;',
    'width:16px!important;height:16px!important;border-radius:50%!important;background:#fff!important;',
    'transition:transform .2s!important}',
    '.bx-toggle.on::after{transform:translateX(18px)!important}',
    '#bx-min{background:none!important;border:none!important;color:#888!important;font-size:18px!important;cursor:pointer!important;padding:0 4px!important}',
    '#bx-mods::-webkit-scrollbar{width:4px!important}',
    '#bx-mods::-webkit-scrollbar-thumb{background:rgba(0,255,136,0.3)!important;border-radius:2px!important}',
    '.bx-collapsed #bx-tabs,.bx-collapsed #bx-mods,.bx-collapsed #bx-status{display:none!important}'
  ].join('\n');
  document.head.appendChild(css);

  // Header
  var header = document.createElement('div');
  header.id = 'bx-header';
  header.innerHTML = '<span>BX v3</span>';
  var minBtn = document.createElement('button');
  minBtn.id = 'bx-min';
  minBtn.textContent = '−';
  minBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    panel.classList.toggle('bx-collapsed');
    minBtn.textContent = panel.classList.contains('bx-collapsed') ? '+' : '−';
  });
  header.appendChild(minBtn);
  panel.appendChild(header);

  // Status
  statusEl = document.createElement('div');
  statusEl.id = 'bx-status';
  statusEl.textContent = 'Injecting...';
  panel.appendChild(statusEl);

  // Tabs
  var tabsEl = document.createElement('div');
  tabsEl.id = 'bx-tabs';
  var cats = ['Combat', 'Movement', 'Render'];
  cats.forEach(function(cat) {
    var t = document.createElement('button');
    t.className = 'bx-tab' + (cat === currentCat ? ' active' : '');
    t.textContent = cat;
    t.addEventListener('click', function() {
      currentCat = cat;
      tabsEl.querySelectorAll('.bx-tab').forEach(function(b) { b.classList.remove('active'); });
      t.classList.add('active');
      renderMods();
    });
    tabsEl.appendChild(t);
  });
  panel.appendChild(tabsEl);

  // Modules container
  var modsEl = document.createElement('div');
  modsEl.id = 'bx-mods';
  panel.appendChild(modsEl);

  document.body.appendChild(panel);
  renderMods();
  makeDraggable(panel, header);
}

function renderMods() {
  var modsEl = document.getElementById('bx-mods');
  if (!modsEl) return;
  modsEl.innerHTML = '';

  var keys = Object.keys(M);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var m = M[k];
    if (m.cat !== currentCat) continue;

    var row = document.createElement('div');
    row.className = 'bx-mod';

    var info = document.createElement('div');
    info.className = 'bx-mod-info';
    info.innerHTML = '<div class="bx-mod-name">' + m.label + '</div>' +
                     '<div class="bx-mod-desc">' + m.desc + '</div>';
    row.appendChild(info);

    var toggle = document.createElement('button');
    toggle.className = 'bx-toggle' + (m.on ? ' on' : '');
    toggle.setAttribute('data-key', k);
    toggle.addEventListener('click', (function(key, btn) {
      return function() {
        M[key].on = !M[key].on;
        btn.classList.toggle('on', M[key].on);
        // Start/stop ESP canvas
        if (key === 'esp' || key === 'tracers') {
          if (M.esp.on || M.tracers.on) startESP();
          else stopESP();
        }
      };
    })(k, toggle));
    row.appendChild(toggle);

    modsEl.appendChild(row);
  }
}

function updateStatusUI(msg) {
  if (!statusEl) return;
  if (msg) {
    statusEl.textContent = msg;
    return;
  }
  if (G.injected) {
    statusEl.textContent = '✓ Hooked via ' + G.hookMethod + ' | Player #' + G.playerId;
    statusEl.style.color = '#0f8';
  }
}

function makeDraggable(el, handle) {
  var startX, startY, origX, origY, dragging = false;

  function onStart(e) {
    dragging = true;
    var touch = e.touches ? e.touches[0] : e;
    startX = touch.clientX;
    startY = touch.clientY;
    origX = el.offsetLeft;
    origY = el.offsetTop;
    e.preventDefault();
  }

  function onMove(e) {
    if (!dragging) return;
    var touch = e.touches ? e.touches[0] : e;
    var dx = touch.clientX - startX;
    var dy = touch.clientY - startY;
    el.style.left = (origX + dx) + 'px';
    el.style.top = (origY + dy) + 'px';
    el.style.right = 'auto';
  }

  function onEnd() { dragging = false; }

  handle.addEventListener('touchstart', onStart, { passive: false });
  handle.addEventListener('mousedown', onStart);
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('mousemove', onMove);
  document.addEventListener('touchend', onEnd);
  document.addEventListener('mouseup', onEnd);
}

// ══════════════════════════════════════════════════════
// BOOTSTRAP
// ══════════════════════════════════════════════════════
function init() {
  createUI();

  // Start injection chain
  hookFunctionCall(); // passive listener, stays active
  updateStatusUI('Injecting... join a game');

  // Try webpack immediately and on interval
  if (!hookWebpack()) {
    var wpRetry = setInterval(function() {
      if (G.injected) { clearInterval(wpRetry); return; }
      hookWebpack();
    }, 2000);
    // Stop retrying after 60s
    setTimeout(function() { clearInterval(wpRetry); }, 60000);
  }

  // Polling as last resort
  pollForNoa();
}

// Wait for page to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

})();
