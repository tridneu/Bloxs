// BX Client v5.1 — Bloxd.io
// UI-first approach: panel shows instantly, scanning is lazy & safe
(function(){
'use strict';
if(window.__bx5) return;
window.__bx5 = true;

// ═══════════════════════════════════════════
//  CONFIG
// ═══════════════════════════════════════════
var CFG = {
  CLICK_MIN:100, CLICK_MAX:300, MAX_CPS:5,
  ROT_SMOOTH:0.1, AURA_RANGE:4.5,
  ANCHOR_SPEED:200, // ms between anchor phases (lower=faster)
  ANCHOR_SLOT:'2', GLOW_SLOT:'3', // hotbar slots
  CART_BOW_SLOT:'1', CART_RAIL_SLOT:'4', CART_CART_SLOT:'5', // hotbar slots
  CART_SPEED:60, // ms between slot switch+place steps
  CART_FLIGHT:80, // ms delay after shot before placing (arrow travel)
  CART_MIN_HOLD:150, // ms minimum hold to count as bow shot (not attack)
  CART_MAX_PITCH:1.2, // max downward pitch in radians (~69°) — skip if steeper
  CART_AIM_PITCH:1.0 // silent aim: how far down to look for placement (~57°)
};

// ═══════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════
var noa=null, bEngine=null, bScene=null, canvas=null;
var injLvl=0; // 0=base,1=babylon,2=noa

var F={
  autoClick:0, killAura:0, triggerBot:0, aimbot:0, autoMace:0,
  speed:0, autoSprint:0, infJump:0, noFall:0, scaffold:0,
  autoAnchor:0, autoCart:0,
  esp:0, tracers:0, fullBright:0, antiShake:0,
  antiBan:1
};

var FEATS={
  autoClick: ['Combat','Auto Click',0,'Rapid left-click attack'],
  killAura:  ['Combat','Kill Aura',0,'Auto-attack nearby players'],
  triggerBot:['Combat','Trigger Bot',0,'Auto swing when aimed at player'],
  aimbot:    ['Combat','Aimbot',2,'Lock aim to nearest player'],
  autoMace:  ['Combat','Auto Mace',0,'Timed mace slam attacks'],
  speed:     ['Move','Speed',2,'Move speed increase'],
  autoSprint:['Move','Auto Sprint',0,'Hold sprint always'],
  infJump:   ['Move','Inf Jump',0,'Rapid jump spam'],
  noFall:    ['Move','No Fall',2,'No fall damage'],
  scaffold:  ['Move','Scaffold',2,'Auto bridge building'],
  autoAnchor:['Move','Auto Anchor',0,'Place anchor + charge glowstone'],
  autoCart:  ['Move','Auto Cart',0,'You shoot → auto rail+TNT cart'],
  esp:       ['Render','ESP',1,'Highlight players'],
  tracers:   ['Render','Tracers',1,'Lines to players'],
  fullBright:['Render','Full Bright',0,'Max brightness'],
  antiShake: ['Render','Anti Shake',0,'Reduce screen shake'],
  antiBan:   ['Util','Anti Ban',0,'CPS limit & randomization']
};
var CATS=['Combat','Move','Render','Util'];
var T={}, clickTimers={};
var clickCount=0, cpsReset=Date.now();
var tracerMeshes=[], espHL=null;

// ═══════════════════════════════════════════
//  SAFE SCANNING (never touches prototypes)
// ═══════════════════════════════════════════

function findCanvas(){
  canvas = document.getElementById('noa-container');
  canvas = (canvas && canvas.querySelector('canvas')) || document.querySelector('canvas');
}

function isNoa(o){
  if(!o||typeof o!=='object') return false;
  try{
    if(!o.entities||typeof o.entities!=='object') return false;
    if(!o.rendering||typeof o.rendering!=='object') return false;
    var s=0;
    if(o.world) s++;
    if(o.inputs) s++;
    if(o.camera) s++;
    if(o.playerEntity!==undefined) s++;
    if(typeof o.getBlock==='function') s++;
    return s>=2;
  }catch(e){return false;}
}

// Light scan — only checks safe globals, no deep traversal
function lightScan(){
  // 1. BABYLON engine
  try{
    if(window.BABYLON&&window.BABYLON.Engine){
      var B=window.BABYLON;
      if(B.Engine.Instances&&B.Engine.Instances.length) bEngine=B.Engine.Instances[0];
      else if(B.Engine.LastCreatedEngine) bEngine=B.Engine.LastCreatedEngine;
      if(bEngine&&bEngine.scenes&&bEngine.scenes.length){
        bScene=bEngine.scenes[0];
        if(injLvl<1) injLvl=1;
      }
    }
  }catch(e){}

  // 2. Direct globals check for noa (safe — just reading named properties)
  var globals=['noa','game','engine','app','bloxd','b3dScene','gameInstance'];
  for(var i=0;i<globals.length;i++){
    try{
      var v=window[globals[i]];
      if(isNoa(v)){noa=v;injLvl=2;return;}
      if(v&&v.noa&&isNoa(v.noa)){noa=v.noa;injLvl=2;return;}
    }catch(e){}
  }

  // 3. If we have BABYLON scene, check observer scopes (safe — just reading arrays)
  if(bScene){
    try{
      var obsLists=[bScene.onBeforeRenderObservable, bScene.onAfterRenderObservable];
      for(var oi=0;oi<obsLists.length;oi++){
        var obs=obsLists[oi];
        if(!obs||!obs._observers) continue;
        for(var j=0;j<obs._observers.length;j++){
          var scope=obs._observers[j].scope;
          if(!scope) continue;
          try{if(isNoa(scope)){noa=scope;injLvl=2;return;}}catch(e){}
          try{if(scope.noa&&isNoa(scope.noa)){noa=scope.noa;injLvl=2;return;}}catch(e){}
        }
      }
    }catch(e){}
  }
}

// ═══════════════════════════════════════════
//  INPUT SIMULATION
// ═══════════════════════════════════════════

// STRATEGY: Multiple approaches in priority order:
// 1. Find & click game's own DOM buttons (hotbar slots, attack/place buttons)
// 2. Direct noa input state manipulation (if found)
// 3. Synthetic events on canvas/container/document (least reliable)

var isMobile=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

function getTargets(){
  if(!canvas) findCanvas();
  var container=document.getElementById('noa-container');
  var targets=[];
  if(container) targets.push(container);
  if(canvas && canvas!==container) targets.push(canvas);
  targets.push(document);
  return targets;
}

// ── DOM button finder ──
// Bloxd.io renders UI buttons for mobile controls
// Cache found elements

var _domCache={slots:{},attack:null,place:null,jump:null,scanned:false};

function scanGameDOM(){
  _domCache.scanned=true;

  // Find hotbar slots — look for elements that look like inventory slots
  // Common patterns: numbered children in a hotbar container, elements with slot data
  var allEls=document.querySelectorAll('[class*="slot"],[class*="hotbar"],[class*="inventory"],[class*="item"],[data-slot]');
  for(var i=0;i<allEls.length;i++){
    var el=allEls[i];
    var slotNum=el.getAttribute('data-slot')||el.getAttribute('data-index');
    if(slotNum) _domCache.slots[slotNum]=el;
  }

  // Also try: hotbar is often a row of divs, find by position
  // Look for elements near bottom-center of screen
  var hotbarContainer=document.querySelector('[class*="hotbar"],[class*="toolbar"],[class*="action-bar"]');
  if(hotbarContainer){
    var children=hotbarContainer.children;
    for(var j=0;j<children.length&&j<9;j++){
      if(!_domCache.slots[''+(j+1)]){
        _domCache.slots[''+(j+1)]=children[j];
      }
    }
  }

  // Find attack/place/jump buttons
  var btns=document.querySelectorAll('button,[class*="attack"],[class*="place"],[class*="break"],[class*="jump"],[class*="action"],[role="button"]');
  for(var k=0;k<btns.length;k++){
    var b=btns[k];
    var txt=(b.textContent||'').toLowerCase();
    var cls=(b.className||'').toLowerCase();
    if(cls.indexOf('attack')>=0||cls.indexOf('break')>=0||cls.indexOf('mine')>=0||txt==='attack') _domCache.attack=b;
    if(cls.indexOf('place')>=0||cls.indexOf('build')>=0||txt==='place') _domCache.place=b;
    if(cls.indexOf('jump')>=0||txt==='jump') _domCache.jump=b;
  }

  // Log what we found
  var slotCount=Object.keys(_domCache.slots).length;
  console.log('[BX] DOM scan: '+slotCount+' slots, attack:'+!!_domCache.attack+', place:'+!!_domCache.place);
}

function touchDOMElement(el){
  if(!el) return false;
  try{
    var rect=el.getBoundingClientRect();
    var cx=rect.left+rect.width/2;
    var cy=rect.top+rect.height/2;

    // Try .click() first
    el.click();

    // Also dispatch touch events on the element
    var touch;
    try{touch=new Touch({identifier:Date.now(),target:el,clientX:cx,clientY:cy,screenX:cx,screenY:cy});}catch(e){return true;}
    el.dispatchEvent(new TouchEvent('touchstart',{touches:[touch],changedTouches:[touch],targetTouches:[touch],bubbles:true,cancelable:true}));
    setTimeout(function(){
      el.dispatchEvent(new TouchEvent('touchend',{touches:[],changedTouches:[touch],targetTouches:[],bubbles:true,cancelable:true}));
    },30);

    // Also pointer events
    el.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,pointerType:'touch',clientX:cx,clientY:cy,bubbles:true}));
    setTimeout(function(){
      el.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,pointerType:'touch',clientX:cx,clientY:cy,bubbles:true}));
    },30);

    return true;
  }catch(e){return false;}
}

// ── noa input state (if accessible) ──
var _noaInputs=null;
function findInputs(){
  if(_noaInputs) return _noaInputs;
  try{if(noa&&noa.inputs){_noaInputs=noa.inputs;return _noaInputs;}}catch(e){}
  try{
    if(bScene){
      var lists=[bScene.onBeforeRenderObservable,bScene.onAfterRenderObservable];
      for(var i=0;i<lists.length;i++){
        if(!lists[i]||!lists[i]._observers) continue;
        for(var j=0;j<lists[i]._observers.length;j++){
          var s=lists[i]._observers[j].scope;
          if(!s) continue;
          try{if(s.inputs&&s.inputs.state){_noaInputs=s.inputs;return _noaInputs;}}catch(e){}
          try{if(s.noa&&s.noa.inputs){_noaInputs=s.noa.inputs;return _noaInputs;}}catch(e){}
        }
      }
    }
  }catch(e){}
  return null;
}

function directInput(binding,pressed){
  var inp=findInputs();
  if(inp&&inp.state){try{inp.state[binding]=!!pressed;return true;}catch(e){}}
  return false;
}

// ── Event dispatch (fallback) ──
function fireMouseEvent(type,btn){
  var targets=getTargets();
  var cx=window.innerWidth/2, cy=window.innerHeight/2;
  for(var i=0;i<targets.length;i++){
    try{
      targets[i].dispatchEvent(new MouseEvent(type,{
        button:btn,buttons:btn===0?1:2,which:btn+1,
        clientX:cx,clientY:cy,screenX:cx,screenY:cy,
        bubbles:true,cancelable:true,view:window
      }));
      targets[i].dispatchEvent(new PointerEvent(type.replace('mouse','pointer'),{
        button:btn,buttons:btn===0?1:2,which:btn+1,
        pointerId:1,pointerType:isMobile?'touch':'mouse',
        clientX:cx,clientY:cy,screenX:cx,screenY:cy,
        bubbles:true,cancelable:true,view:window
      }));
    }catch(e){}
  }
  // Also touch on canvas center for mobile
  if(isMobile&&(type==='mousedown'||type==='mouseup')){
    var tgt=canvas||targets[0];
    if(tgt){
      try{
        var t=new Touch({identifier:Date.now(),target:tgt,clientX:cx,clientY:cy,screenX:cx,screenY:cy});
        tgt.dispatchEvent(new TouchEvent(type==='mousedown'?'touchstart':'touchend',{
          touches:type==='mousedown'?[t]:[],
          changedTouches:[t],targetTouches:type==='mousedown'?[t]:[],
          bubbles:true,cancelable:true,view:window
        }));
      }catch(e){}
    }
  }
}

function simKey(code,key,down){
  var targets=getTargets();
  targets.push(document.body);
  for(var i=0;i<targets.length;i++){
    try{
      targets[i].dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{
        code:code,key:key,keyCode:key===' '?32:key==='Shift'?16:key.charCodeAt(0),
        bubbles:true,cancelable:true,view:window
      }));
    }catch(e){}
  }
}

// ── High-level actions ──

function simClick(){
  // 1. Try DOM attack button
  if(!_domCache.scanned) scanGameDOM();
  if(_domCache.attack && touchDOMElement(_domCache.attack)) return;
  // 2. Try direct noa input
  var direct=directInput('fire',true);
  // 3. Synthetic events
  fireMouseEvent('mousedown',0);
  setTimeout(function(){
    if(direct) directInput('fire',false);
    fireMouseEvent('mouseup',0);
  },30+Math.random()*25);
}

function simRightClick(){
  // 1. Try DOM place button
  if(!_domCache.scanned) scanGameDOM();
  if(_domCache.place && touchDOMElement(_domCache.place)) return;
  // 2. Direct noa
  directInput('alt-fire',true);directInput('place',true);
  // 3. Synthetic
  fireMouseEvent('mousedown',2);
  setTimeout(function(){
    directInput('alt-fire',false);directInput('place',false);
    fireMouseEvent('mouseup',2);
  },30+Math.random()*20);
}

function simSlot(num){
  // 1. Try DOM hotbar slot
  if(!_domCache.scanned) scanGameDOM();
  var slotEl=_domCache.slots[''+num]||_domCache.slots[''+(num-1)]; // 0-indexed fallback
  if(slotEl && touchDOMElement(slotEl)){return;}
  // 2. Direct noa input
  directInput(''+num,true);directInput('hotbar-'+num,true);
  // 3. Keyboard events
  var code='Digit'+num, key=''+num;
  simKey(code,key,true);
  setTimeout(function(){
    simKey(code,key,false);
    directInput(''+num,false);directInput('hotbar-'+num,false);
  },40);
}

// ═══════════════════════════════════════════
//  ANTI-BAN
// ═══════════════════════════════════════════

function canClick(){
  if(!F.antiBan) return true;
  var now=Date.now();
  if(now-cpsReset>1000){clickCount=0;cpsReset=now;}
  if(clickCount>=CFG.MAX_CPS) return false;
  clickCount++;
  return true;
}
function randDelay(){return CFG.CLICK_MIN+Math.random()*(CFG.CLICK_MAX-CFG.CLICK_MIN);}

// ═══════════════════════════════════════════
//  FEATURES
// ═══════════════════════════════════════════

// --- Combat clicker (shared) ---
function startClicker(name){
  function tick(){
    if(!F[name]) return;
    if(canClick()){
      if(name==='killAura'&&noa) try{rotateNearest();}catch(e){}
      simClick();
    }
    clickTimers[name]=setTimeout(tick, randDelay());
  }
  tick();
}
function stopClicker(name){clearTimeout(clickTimers[name]);}

function rotateNearest(){
  if(!noa) return;
  try{
    var ents=noa.entities, pid=noa.playerEntity;
    var pPos=null;
    try{pPos=ents.getPosition(pid);}catch(e){}
    if(!pPos) return;
    var nearest=null, minD=CFG.AURA_RANGE;
    for(var eid=0;eid<200;eid++){
      if(eid===pid) continue;
      try{
        var ep=ents.getPosition(eid);
        if(!ep) continue;
        var dx=ep[0]-pPos[0],dy=ep[1]-pPos[1],dz=ep[2]-pPos[2];
        var d=Math.sqrt(dx*dx+dy*dy+dz*dz);
        if(d<minD){minD=d;nearest=ep;}
      }catch(e){}
    }
    if(nearest&&noa.camera){
      var dx2=nearest[0]-pPos[0], dy2=nearest[1]+0.5-pPos[1], dz2=nearest[2]-pPos[2];
      var yaw=Math.atan2(dx2,dz2);
      var pitch=-Math.atan2(dy2,Math.sqrt(dx2*dx2+dz2*dz2));
      noa.camera.heading+=(yaw-noa.camera.heading)*CFG.ROT_SMOOTH;
      noa.camera.pitch+=(pitch-noa.camera.pitch)*CFG.ROT_SMOOTH;
    }
  }catch(e){}
}

// --- Movement ---
function startSprint(){
  simKey('ShiftLeft','Shift',true);
  T.sprint=setInterval(function(){simKey('ShiftLeft','Shift',true);},400);
}
function stopSprint(){
  simKey('ShiftLeft','Shift',false);
  clearInterval(T.sprint);
}

function startInfJump(){
  T.jump=setInterval(function(){
    if(noa){
      try{
        var body=noa.entities.getPhysicsBody(noa.playerEntity);
        if(body&&body.velocity) body.velocity[1]=7;
        else{simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40);}
      }catch(e){simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40);}
    } else {
      simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40);
    }
  },120);
}
function stopInfJump(){clearInterval(T.jump);}

function enableSpeed(){
  if(!noa) return;
  try{
    var move=noa.entities.getMovement(noa.playerEntity);
    if(move){move._bxOrig=move.maxSpeed; move.maxSpeed*=1.6;}
  }catch(e){}
}
function disableSpeed(){
  if(!noa) return;
  try{
    var move=noa.entities.getMovement(noa.playerEntity);
    if(move&&move._bxOrig){move.maxSpeed=move._bxOrig;delete move._bxOrig;}
  }catch(e){}
}

// --- Render ---
function enableFullBright(){
  if(canvas) canvas.style.filter='brightness(1.4) contrast(1.05)';
  if(bScene&&window.BABYLON){
    try{
      var l=new BABYLON.HemisphericLight('bx_fb',new BABYLON.Vector3(0,1,0),bScene);
      l.intensity=0.6;l.metadata={bx:1};
    }catch(e){}
  }
}
function disableFullBright(){
  if(canvas) canvas.style.filter='';
  if(bScene){try{
    for(var i=bScene.lights.length-1;i>=0;i--){
      if(bScene.lights[i].metadata&&bScene.lights[i].metadata.bx) bScene.lights[i].dispose();
    }
  }catch(e){}}
}

function enableESP(){
  if(!bScene||!window.BABYLON) return;
  try{espHL=new BABYLON.HighlightLayer('bx_esp',bScene);espHL.innerGlow=true;espHL.outerGlow=true;}catch(e){}
  T.esp=setInterval(function(){
    if(!bScene) return;
    try{
      if(espHL) espHL.removeAllMeshes();
      for(var i=0;i<bScene.meshes.length;i++){
        var m=bScene.meshes[i];
        if(!m.isVisible) continue;
        var n=(m.name||'').toLowerCase();
        var pn=m.parent?(m.parent.name||'').toLowerCase():'';
        if(n.indexOf('player')>=0||n.indexOf('character')>=0||n.indexOf('avatar')>=0||
           pn.indexOf('player')>=0||pn.indexOf('character')>=0){
          if(espHL) try{espHL.addMesh(m,new BABYLON.Color3(1,0.2,0.2));}catch(e){}
          else{m.renderOutline=true;m.outlineColor=new BABYLON.Color3(1,0,0);m.outlineWidth=0.05;m._bxE=1;}
        }
      }
    }catch(e){}
  },250);
}
function disableESP(){
  clearInterval(T.esp);
  if(espHL){try{espHL.dispose();}catch(e){}espHL=null;}
  if(bScene){try{for(var i=0;i<bScene.meshes.length;i++){
    var m=bScene.meshes[i];if(m._bxE){m.renderOutline=false;delete m._bxE;}
  }}catch(e){}}
}

function enableTracers(){
  T.tracers=setInterval(function(){
    for(var i=0;i<tracerMeshes.length;i++){try{tracerMeshes[i].dispose();}catch(e){}}
    tracerMeshes=[];
    if(!bScene||!bScene.activeCamera||!window.BABYLON) return;
    try{
      var cp=bScene.activeCamera.position;
      for(var i=0;i<bScene.meshes.length;i++){
        var m=bScene.meshes[i];if(!m.isVisible) continue;
        var n=(m.name||'').toLowerCase();
        if(n.indexOf('player')>=0||n.indexOf('character')>=0||n.indexOf('avatar')>=0){
          try{
            var line=BABYLON.MeshBuilder.CreateLines('bx_t',{points:[cp.clone(),m.getAbsolutePosition().clone()]},bScene);
            line.color=new BABYLON.Color3(1,0.3,0.3);line.isPickable=false;
            tracerMeshes.push(line);
          }catch(e){}
        }
      }
    }catch(e){}
  },150);
}
function disableTracers(){
  clearInterval(T.tracers);
  for(var i=0;i<tracerMeshes.length;i++){try{tracerMeshes[i].dispose();}catch(e){}}
  tracerMeshes=[];
}

function enableAntiShake(){if(canvas){canvas.style.imageRendering='crisp-edges';canvas.style.willChange='transform';}}
function disableAntiShake(){if(canvas){canvas.style.imageRendering='';canvas.style.willChange='';}}

function enableNoFall(){
  if(!noa) return;
  T.nofall=setInterval(function(){try{
    var body=noa.entities.getPhysicsBody(noa.playerEntity);
    if(body&&body.velocity&&body.velocity[1]<-10) body.velocity[1]=-10;
  }catch(e){}},50);
}
function disableNoFall(){clearInterval(T.nofall);}

function enableScaffold(){
  if(!noa) return;
  T.scaffold=setInterval(function(){try{
    var pos=noa.entities.getPosition(noa.playerEntity);if(!pos) return;
    var bx=Math.floor(pos[0]),by=Math.floor(pos[1])-1,bz=Math.floor(pos[2]);
    if(noa.getBlock(bx,by,bz)===0) noa.setBlock(1,bx,by,bz);
  }catch(e){}},100);
}
function disableScaffold(){clearInterval(T.scaffold);}

function enableAimbot(){
  if(!noa) return;
  T.aim=setInterval(function(){try{rotateNearest();}catch(e){}},50);
}
function disableAimbot(){clearInterval(T.aim);}

function genAlt(){
  var adj=['Quick','Swift','Dark','Red','Blue','Toxic','Epic','Cool','Fast','Wild',
    'Pro','Mega','Ultra','Fire','Ice','Storm','Shadow','Iron','Gold','Neon'];
  var noun=['Wolf','Fox','Hawk','Bear','Lion','Viper','Panda','Tiger','Eagle','Cobra',
    'Ninja','Gamer','King','Boss','Legend','Hero','Blade','Rider','Ghost','Knight'];
  return adj[Math.random()*adj.length|0]+noun[Math.random()*noun.length|0]+(Math.random()*999|0);
}

// ═══════════════════════════════════════════
//  AUTO ANCHOR (place anchor → place glowstone on top → repeat)
// ═══════════════════════════════════════════

var anchorPhase=0;

function startAutoAnchor(){
  anchorPhase=0;
  function anchorTick(){
    if(!F.autoAnchor) return;
    var spd=CFG.ANCHOR_SPEED; // read live so slider changes take effect
    switch(anchorPhase){
      case 0: // select anchor slot
        simSlot(CFG.ANCHOR_SLOT);
        anchorPhase=1;
        T.anchor=setTimeout(anchorTick, spd);
        break;
      case 1: // place anchor on ground
        simRightClick();
        anchorPhase=2;
        T.anchor=setTimeout(anchorTick, spd);
        break;
      case 2: // select glowstone slot
        simSlot(CFG.GLOW_SLOT);
        anchorPhase=3;
        T.anchor=setTimeout(anchorTick, spd);
        break;
      case 3: // place glowstone on anchor
        simRightClick();
        anchorPhase=0; // loop back
        T.anchor=setTimeout(anchorTick, spd);
        break;
    }
  }
  anchorTick();
}

function stopAutoAnchor(){
  clearTimeout(T.anchor);
  anchorPhase=0;
}

// ═══════════════════════════════════════════
//  AUTO CART (listen for your bow shot → auto place rail+TNT cart)
// ═══════════════════════════════════════════

// When toggled on:
// - You aim and shoot bow yourself (hold + release left click)
// - Script detects your shot (mouseup after held >150ms)
// - Checks pitch — if aiming too low (too steep down), skips
// - Otherwise: fast switches to rail → places → switches to cart → places
// - Then switches back to bow slot so you can shoot again

var cartMouseDown=0; // timestamp of mousedown
var cartPlacing=false; // prevent double-trigger

// ── Camera read/write helpers ──

function getCamera(){
  // Returns {pitch, yaw, set: function} or null
  // Try noa first (most direct)
  try{
    if(noa && noa.camera){
      return {
        pitch: noa.camera.pitch,
        yaw: noa.camera.heading,
        set: function(p,y){noa.camera.pitch=p;noa.camera.heading=y;}
      };
    }
  }catch(e){}
  // Try BABYLON FreeCamera / UniversalCamera (rotation.x = pitch, rotation.y = yaw)
  try{
    if(bScene && bScene.activeCamera){
      var cam=bScene.activeCamera;
      if(cam.rotation){
        return {
          pitch: cam.rotation.x,
          yaw: cam.rotation.y,
          set: function(p,y){cam.rotation.x=p;cam.rotation.y=y;}
        };
      }
      // ArcRotateCamera (beta = vertical, alpha = horizontal)
      if(cam.beta!==undefined){
        return {
          pitch: cam.beta - Math.PI/2,
          yaw: cam.alpha,
          set: function(p,y){cam.beta=p+Math.PI/2;cam.alpha=y;}
        };
      }
    }
  }catch(e){}
  return null;
}

function getCameraPitch(){
  var c=getCamera();
  return c ? c.pitch : null;
}

function cartOnMouseDown(e){
  if(!F.autoCart || cartPlacing) return;
  // Only track left-click (button 0)
  if(e.button!==0 && e.type!=='touchstart') return;
  // Ignore if clicking on our UI
  if(e.target && e.target.closest && e.target.closest('#bx-panel')) return;
  cartMouseDown=Date.now();
}

function cartOnMouseUp(e){
  if(!F.autoCart || cartPlacing) return;
  if(e.button!==0 && e.type!=='touchend') return;
  if(e.target && e.target.closest && e.target.closest('#bx-panel')) return;

  var held=Date.now()-cartMouseDown;
  // Only trigger if held for >150ms (bow charge, not a quick tap/attack)
  if(held<(CFG.CART_MIN_HOLD||150)) return;

  // Check pitch — skip if aiming too steeply down
  var pitch=getCameraPitch();
  var maxDown=CFG.CART_MAX_PITCH||1.2; // ~69 degrees down, radians
  if(pitch!==null && pitch>maxDown){
    // Aiming too low — arrow will just hit ground at feet, skip
    return;
  }

  cartPlacing=true;
  var spd=CFG.CART_SPEED||60;

  // Save current camera so we can snap back
  var cam=getCamera();
  var savedPitch=cam?cam.pitch:null;
  var savedYaw=cam?cam.yaw:null;
  var canAim=cam&&cam.set;

  // Arrow is now in flight — wait for it to get ahead
  setTimeout(function(){
    if(!F.autoCart){cartPlacing=false;return;}

    // SILENT AIM: snap camera down to look at ground ahead
    // We keep the same yaw (horizontal direction) but pitch down
    // to look at the ground a few blocks ahead of us
    if(canAim){
      var aimDown=CFG.CART_AIM_PITCH||1.0; // radians (~57° down)
      cam.set(aimDown, savedYaw);
    }

    // Small wait for engine to register new look direction
    setTimeout(function(){
      if(!F.autoCart){cartPlacing=false;if(canAim)cam.set(savedPitch,savedYaw);return;}

      // Switch to rail, place
      simSlot(CFG.CART_RAIL_SLOT);
      setTimeout(function(){
        if(!F.autoCart){cartPlacing=false;if(canAim)cam.set(savedPitch,savedYaw);return;}
        simRightClick(); // place rail on ground ahead

        setTimeout(function(){
          if(!F.autoCart){cartPlacing=false;if(canAim)cam.set(savedPitch,savedYaw);return;}
          // Switch to TNT cart, place on rail
          simSlot(CFG.CART_CART_SLOT);
          setTimeout(function(){
            if(!F.autoCart){cartPlacing=false;if(canAim)cam.set(savedPitch,savedYaw);return;}
            simRightClick(); // place TNT cart

            // SILENT AIM: snap camera back to original position
            if(canAim) cam.set(savedPitch, savedYaw);

            // Switch back to bow for next shot
            setTimeout(function(){
              simSlot(CFG.CART_BOW_SLOT);
              cartPlacing=false;
            },spd);
          },spd);
        },spd);
      },spd);
    },20); // 20ms for engine to register look change
  },CFG.CART_FLIGHT||80); // delay after shot before placing
}

function startAutoCart(){
  cartPlacing=false;
  // Listen for the player's own clicks
  document.addEventListener('mousedown',cartOnMouseDown,true);
  document.addEventListener('mouseup',cartOnMouseUp,true);
  document.addEventListener('touchstart',cartOnMouseDown,true);
  document.addEventListener('touchend',cartOnMouseUp,true);
}

function stopAutoCart(){
  clearTimeout(T.cart);
  cartPlacing=false;
  document.removeEventListener('mousedown',cartOnMouseDown,true);
  document.removeEventListener('mouseup',cartOnMouseUp,true);
  document.removeEventListener('touchstart',cartOnMouseDown,true);
  document.removeEventListener('touchend',cartOnMouseUp,true);
}

// ═══════════════════════════════════════════
//  FEATURE DISPATCH
// ═══════════════════════════════════════════

function startFeat(k){
  F[k]=1;
  switch(k){
    case 'autoClick':case 'killAura':case 'triggerBot':case 'autoMace': startClicker(k);break;
    case 'autoSprint': startSprint();break;
    case 'infJump': startInfJump();break;
    case 'speed': enableSpeed();break;
    case 'noFall': enableNoFall();break;
    case 'scaffold': enableScaffold();break;
    case 'autoAnchor': startAutoAnchor();break;
    case 'autoCart': startAutoCart();break;
    case 'aimbot': enableAimbot();break;
    case 'esp': enableESP();break;
    case 'tracers': enableTracers();break;
    case 'fullBright': enableFullBright();break;
    case 'antiShake': enableAntiShake();break;
  }
}

function stopFeat(k){
  F[k]=0;
  switch(k){
    case 'autoClick':case 'killAura':case 'triggerBot':case 'autoMace': stopClicker(k);break;
    case 'autoSprint': stopSprint();break;
    case 'infJump': stopInfJump();break;
    case 'speed': disableSpeed();break;
    case 'noFall': disableNoFall();break;
    case 'scaffold': disableScaffold();break;
    case 'autoAnchor': stopAutoAnchor();break;
    case 'autoCart': stopAutoCart();break;
    case 'aimbot': disableAimbot();break;
    case 'esp': disableESP();break;
    case 'tracers': disableTracers();break;
    case 'fullBright': disableFullBright();break;
    case 'antiShake': disableAntiShake();break;
  }
}

// ═══════════════════════════════════════════
//  UI
// ═══════════════════════════════════════════

var panelEl=null, statusBadge=null, currentCat='Combat';

function buildUI(){
  var old=document.getElementById('bx-p');if(old)old.remove();
  panelEl=document.createElement('div');
  panelEl.id='bx-p';
  var css=document.createElement('style');
  css.textContent=
    '#bx-p{position:fixed;top:60px;right:8px;width:255px;background:rgba(12,12,22,0.93);'+
    'border:1px solid rgba(100,120,255,0.25);border-radius:14px;color:#fff;font:12px system-ui,-apple-system,sans-serif;'+
    'z-index:999999;user-select:none;-webkit-user-select:none;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);'+
    'box-shadow:0 8px 32px rgba(0,0,0,0.6);touch-action:none;max-height:80vh;display:flex;flex-direction:column;overflow:hidden}'+
    '#bx-h{padding:10px 12px;background:rgba(255,255,255,0.03);cursor:move;'+
    'display:flex;justify-content:space-between;align-items:center;flex-shrink:0}'+
    '#bx-t{font-size:14px;font-weight:700;background:linear-gradient(135deg,#6af,#c6f);'+
    '-webkit-background-clip:text;-webkit-text-fill-color:transparent}'+
    '.bx-bg{font-size:9px;padding:2px 7px;border-radius:10px;margin-left:8px;font-weight:600}'+
    '.bx-b0{background:rgba(255,70,70,0.2);color:#f77;border:1px solid rgba(255,70,70,0.3)}'+
    '.bx-b1{background:rgba(255,180,50,0.2);color:#fb5;border:1px solid rgba(255,180,50,0.3)}'+
    '.bx-b2{background:rgba(50,255,120,0.2);color:#5f9;border:1px solid rgba(50,255,120,0.3)}'+
    '#bx-tabs{display:flex;border-top:1px solid rgba(255,255,255,0.06);border-bottom:1px solid rgba(255,255,255,0.06);flex-shrink:0}'+
    '.bx-tb{flex:1;padding:7px 2px;text-align:center;font-size:10px;cursor:pointer;'+
    'color:rgba(255,255,255,0.4);border-bottom:2px solid transparent;transition:all 0.15s}'+
    '.bx-tb.a{color:#fff;border-bottom-color:rgba(130,140,255,0.8)}'+
    '#bx-bd{padding:4px 6px 8px;overflow-y:auto;flex:1;-webkit-overflow-scrolling:touch}'+
    '.bx-r{display:flex;align-items:center;justify-content:space-between;padding:7px 8px;margin:2px 0;border-radius:8px}'+
    '.bx-r.off{opacity:0.3;pointer-events:none}'+
    '.bx-i{flex:1;min-width:0}'+
    '.bx-n{font-size:11.5px;font-weight:500}'+
    '.bx-d{font-size:9px;color:rgba(255,255,255,0.35);margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
    '.bx-s{width:36px;height:20px;border-radius:10px;background:rgba(255,255,255,0.12);'+
    'position:relative;cursor:pointer;transition:background 0.2s;flex-shrink:0;margin-left:8px}'+
    '.bx-s.on{background:rgba(90,160,255,0.55)}'+
    '.bx-s::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;'+
    'border-radius:50%;background:#fff;transition:transform 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3)}'+
    '.bx-s.on::after{transform:translateX(16px)}'+
    '.bx-btn{width:100%;padding:9px;margin:4px 0;border:none;border-radius:8px;'+
    'background:rgba(100,120,255,0.15);color:#aaf;font-size:12px;cursor:pointer;font-weight:500}'+
    '.bx-btn:active{background:rgba(100,120,255,0.3)}'+
    '#bx-alt{padding:4px 8px;font-size:11px;color:#8f8;word-break:break-all;min-height:14px}'+
    '#bx-mn{cursor:pointer;font-size:18px;padding:4px 2px;color:rgba(255,255,255,0.4);line-height:1}';
  panelEl.appendChild(css);

  var hdr=document.createElement('div');hdr.id='bx-h';
  hdr.innerHTML='<div style="display:flex;align-items:center"><span id="bx-t">BX Client</span><span id="bx-bg" class="bx-bg bx-b0">BASE</span></div><span id="bx-mn">-</span>';
  panelEl.appendChild(hdr);

  var tabs=document.createElement('div');tabs.id='bx-tabs';
  panelEl.appendChild(tabs);

  var body=document.createElement('div');body.id='bx-bd';
  panelEl.appendChild(body);

  document.body.appendChild(panelEl);

  statusBadge=document.getElementById('bx-bg');
  updateStatus();

  // Tabs
  for(var i=0;i<CATS.length;i++){
    (function(cat,idx){
      var t=document.createElement('div');
      t.className='bx-tb'+(idx===0?' a':'');
      t.textContent=cat;
      t.addEventListener('click',function(){
        var all=tabs.querySelectorAll('.bx-tb');
        for(var j=0;j<all.length;j++)all[j].classList.remove('a');
        t.classList.add('a');
        currentCat=cat;
        renderCat(cat);
      });
      tabs.appendChild(t);
    })(CATS[i],i);
  }
  renderCat('Combat');

  // Minimize
  var minimized=false;
  document.getElementById('bx-mn').addEventListener('click',function(){
    minimized=!minimized;
    tabs.style.display=minimized?'none':'flex';
    body.style.display=minimized?'none':'block';
    this.textContent=minimized?'+':'-';
  });

  // Drag
  makeDrag(panelEl,hdr);
}

function updateStatus(){
  if(!statusBadge) return;
  var labels=['BASE','BABYLON','NOA'];
  var cls=['bx-b0','bx-b1','bx-b2'];
  statusBadge.textContent=labels[injLvl];
  statusBadge.className='bx-bg '+cls[injLvl];
}

function renderCat(cat){
  var body=document.getElementById('bx-bd');
  if(!body) return;
  body.innerHTML='';

  for(var key in FEATS){
    var f=FEATS[key];
    if(f[0]!==cat) continue;
    var avail=injLvl>=f[2];
    var row=document.createElement('div');
    row.className='bx-r'+(avail?'':' off');

    var info=document.createElement('div');
    info.className='bx-i';
    info.innerHTML='<div class="bx-n">'+f[1]+'</div><div class="bx-d">'+(avail?f[3]:'Needs '+(f[2]===1?'BABYLON':'NOA'))+'</div>';

    var sw=document.createElement('div');
    sw.className='bx-s'+(F[key]?' on':'');

    if(avail){
      (function(k,s){
        s.addEventListener('click',function(){
          if(F[k]){stopFeat(k);s.classList.remove('on');}
          else{startFeat(k);s.classList.add('on');}
        });
      })(key,sw);
    }

    row.appendChild(info);
    row.appendChild(sw);
    body.appendChild(row);

    // Add speed slider for autoAnchor
    if(key==='autoAnchor' && avail){
      var cfg=document.createElement('div');
      cfg.style.cssText='padding:4px 12px 8px;';
      cfg.innerHTML='<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:10px;color:rgba(255,255,255,0.5)">Speed</span><input type="range" min="30" max="500" value="'+CFG.ANCHOR_SPEED+'" style="flex:1;height:4px;accent-color:#00ffa3" id="bx-anc-spd"><span style="font-size:10px;color:#00ffa3" id="bx-anc-val">'+CFG.ANCHOR_SPEED+'ms</span></div>'
        +'<div style="display:flex;gap:6px;font-size:10px;color:rgba(255,255,255,0.5)">'
        +'<span>Anchor slot</span><input type="number" min="1" max="9" value="'+CFG.ANCHOR_SLOT+'" style="width:30px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);border-radius:4px;color:#fff;text-align:center;font-size:10px" id="bx-anc-s1">'
        +'<span>Glow slot</span><input type="number" min="1" max="9" value="'+CFG.GLOW_SLOT+'" style="width:30px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);border-radius:4px;color:#fff;text-align:center;font-size:10px" id="bx-anc-s2">'
        +'</div>';
      body.appendChild(cfg);
      // Wire up events after DOM insertion
      setTimeout(function(){
        var sl=document.getElementById('bx-anc-spd');
        var vl=document.getElementById('bx-anc-val');
        var s1=document.getElementById('bx-anc-s1');
        var s2=document.getElementById('bx-anc-s2');
        if(sl) sl.addEventListener('input',function(){
          CFG.ANCHOR_SPEED=parseInt(sl.value);
          if(vl) vl.textContent=sl.value+'ms';
          if(F.autoAnchor){stopAutoAnchor();startAutoAnchor();}
        });
        if(s1) s1.addEventListener('change',function(){CFG.ANCHOR_SLOT=''+Math.max(1,Math.min(9,parseInt(s1.value)||2));});
        if(s2) s2.addEventListener('change',function(){CFG.GLOW_SLOT=''+Math.max(1,Math.min(9,parseInt(s2.value)||3));});
      },0);
    }

    // Add slot config for autoCart
    if(key==='autoCart' && avail){
      var ccfg=document.createElement('div');
      ccfg.style.cssText='padding:4px 12px 8px;';
      ccfg.innerHTML='<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:10px;color:rgba(255,255,255,0.5)">Speed</span><input type="range" min="20" max="200" value="'+CFG.CART_SPEED+'" style="flex:1;height:4px;accent-color:#00ffa3" id="bx-cart-spd"><span style="font-size:10px;color:#00ffa3" id="bx-cart-sval">'+CFG.CART_SPEED+'ms</span></div>'
        +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:10px;color:rgba(255,255,255,0.5)">Flight</span><input type="range" min="0" max="300" value="'+(CFG.CART_FLIGHT||80)+'" style="flex:1;height:4px;accent-color:#ffaa00" id="bx-cart-fl"><span style="font-size:10px;color:#ffaa00" id="bx-cart-fval">'+(CFG.CART_FLIGHT||80)+'ms</span></div>'
        +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:10px;color:rgba(255,255,255,0.5)">Aim down</span><input type="range" min="30" max="80" value="57" style="flex:1;height:4px;accent-color:#aa88ff" id="bx-cart-aim"><span style="font-size:10px;color:#aa88ff" id="bx-cart-aval">57°</span></div>'
        +'<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:10px;color:rgba(255,255,255,0.5)">Skip if &gt;</span><input type="range" min="30" max="85" value="69" style="flex:1;height:4px;accent-color:#ff5577" id="bx-cart-pitch"><span style="font-size:10px;color:#ff5577" id="bx-cart-pval">69°</span></div>'
        +'<div style="display:flex;gap:6px;font-size:10px;color:rgba(255,255,255,0.5);flex-wrap:wrap">'
        +'<span>Bow</span><input type="number" min="1" max="9" value="'+CFG.CART_BOW_SLOT+'" style="width:28px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);border-radius:4px;color:#fff;text-align:center;font-size:10px" id="bx-cart-bow">'
        +'<span>Rail</span><input type="number" min="1" max="9" value="'+CFG.CART_RAIL_SLOT+'" style="width:28px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);border-radius:4px;color:#fff;text-align:center;font-size:10px" id="bx-cart-rail">'
        +'<span>Cart</span><input type="number" min="1" max="9" value="'+CFG.CART_CART_SLOT+'" style="width:28px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.15);border-radius:4px;color:#fff;text-align:center;font-size:10px" id="bx-cart-cart">'
        +'</div>';
      body.appendChild(ccfg);
      setTimeout(function(){
        var spd=document.getElementById('bx-cart-spd');
        var sval=document.getElementById('bx-cart-sval');
        var chg=document.getElementById('bx-cart-chg');
        var cval=document.getElementById('bx-cart-cval');
        if(spd) spd.addEventListener('input',function(){CFG.CART_SPEED=parseInt(spd.value);if(sval)sval.textContent=spd.value+'ms';});
        var fl=document.getElementById('bx-cart-fl');
        var fval=document.getElementById('bx-cart-fval');
        if(fl) fl.addEventListener('input',function(){CFG.CART_FLIGHT=parseInt(fl.value);if(fval)fval.textContent=fl.value+'ms';});
        var pt=document.getElementById('bx-cart-pitch');
        var pval=document.getElementById('bx-cart-pval');
        var aim=document.getElementById('bx-cart-aim');
        var aval=document.getElementById('bx-cart-aval');
        if(aim) aim.addEventListener('input',function(){CFG.CART_AIM_PITCH=parseInt(aim.value)*Math.PI/180;if(aval)aval.textContent=aim.value+'°';});
        if(pt) pt.addEventListener('input',function(){CFG.CART_MAX_PITCH=parseInt(pt.value)*Math.PI/180;if(pval)pval.textContent=pt.value+'°';});
        var b=document.getElementById('bx-cart-bow');
        var r=document.getElementById('bx-cart-rail');
        var c=document.getElementById('bx-cart-cart');
        if(b) b.addEventListener('change',function(){CFG.CART_BOW_SLOT=''+Math.max(1,Math.min(9,parseInt(b.value)||1));});
        if(r) r.addEventListener('change',function(){CFG.CART_RAIL_SLOT=''+Math.max(1,Math.min(9,parseInt(r.value)||4));});
        if(c) c.addEventListener('change',function(){CFG.CART_CART_SLOT=''+Math.max(1,Math.min(9,parseInt(c.value)||5));});
      },0);
    }
  }

  if(cat==='Util'){
    var btn=document.createElement('button');
    btn.className='bx-btn';btn.textContent='Generate Alt Name';
    var res=document.createElement('div');res.id='bx-alt';
    btn.addEventListener('click',function(){
      var name=genAlt();
      res.textContent=name;
      try{navigator.clipboard.writeText(name);}catch(e){}
    });
    body.appendChild(btn);
    body.appendChild(res);

    // Scan button — manual trigger for deeper scan
    var scanBtn=document.createElement('button');
    scanBtn.className='bx-btn';scanBtn.textContent='Scan for Engine';
    scanBtn.addEventListener('click',function(){
      scanBtn.textContent='Scanning...';
      setTimeout(function(){
        try{lightScan();}catch(e){}
        updateStatus();
        // Also try to find inputs
        try{findInputs();}catch(e){}
        // Show scan results
        var msg='Scan Results:\n';
        msg+='BABYLON: '+(window.BABYLON?'Found':'Not found')+'\n';
        msg+='Engine: '+(bEngine?'Found ('+bEngine.scenes.length+' scenes)':'Not found')+'\n';
        msg+='Scene: '+(bScene?'Found ('+bScene.meshes.length+' meshes)':'Not found')+'\n';
        msg+='NOA: '+(noa?'Found':'Not found')+'\n';
        msg+='Inputs: '+(_noaInputs?'Found':'Not found')+'\n';
        if(_noaInputs&&_noaInputs.state){
          var binds=Object.keys(_noaInputs.state);
          msg+='Bindings: '+binds.join(', ')+'\n';
        }
        msg+='Camera: '+(getCamera()?'Read/Write':'No access')+'\n';
        msg+='Canvas: '+(canvas?'Found':'Not found')+'\n';
        msg+='Container: '+(document.getElementById('noa-container')?'Found':'Not found')+'\n';
        // DOM scan
        scanGameDOM();
        var slotCount=Object.keys(_domCache.slots).length;
        msg+='DOM slots: '+slotCount+'\n';
        msg+='DOM attack btn: '+(_domCache.attack?'Found':'Not found')+'\n';
        msg+='DOM place btn: '+(_domCache.place?'Found':'Not found')+'\n';
        // List all interactive-looking elements for debugging
        var allBtns=document.querySelectorAll('button,[role="button"],[class*="btn"],[class*="action"]');
        if(allBtns.length>0){
          msg+='Buttons found: '+allBtns.length+'\n';
          for(var bi=0;bi<Math.min(allBtns.length,10);bi++){
            msg+='  '+bi+': '+(allBtns[bi].className||'').substring(0,40)+' "'+(allBtns[bi].textContent||'').substring(0,20)+'"\n';
          }
        }
        msg+='Injection Level: '+injLvl+'/2';
        scanBtn.textContent='Scan Complete';
        alert(msg);
        setTimeout(function(){scanBtn.textContent='Scan for Engine';},1500);
        renderCat('Util');
      },100);
    });
    body.appendChild(scanBtn);

    // Info
    var inf=document.createElement('div');
    inf.style.cssText='padding:8px;margin-top:4px;font-size:10px;color:rgba(255,255,255,0.3);border-top:1px solid rgba(255,255,255,0.06)';
    inf.textContent='Lvl '+injLvl+'/2 | BAB:'+(bEngine?'Y':'N')+' | NOA:'+(noa?'Y':'N')+' | Canvas:'+(canvas?'Y':'N')+' | Container:'+(document.getElementById('noa-container')?'Y':'N');
    body.appendChild(inf);
  }
}

function makeDrag(el,handle){
  var sx,sy,ox,oy,dragging=false;
  function onS(e){
    var t=e.touches?e.touches[0]:e;
    sx=t.clientX;sy=t.clientY;
    var r=el.getBoundingClientRect();
    ox=r.left;oy=r.top;
    dragging=true;
    e.preventDefault();
  }
  function onM(e){
    if(!dragging) return;
    var t=e.touches?e.touches[0]:e;
    el.style.left=(ox+t.clientX-sx)+'px';
    el.style.top=(oy+t.clientY-sy)+'px';
    el.style.right='auto';
    e.preventDefault();
  }
  function onE(){dragging=false;}
  handle.addEventListener('mousedown',onS);
  handle.addEventListener('touchstart',onS,{passive:false});
  document.addEventListener('mousemove',onM);
  document.addEventListener('touchmove',onM,{passive:false});
  document.addEventListener('mouseup',onE);
  document.addEventListener('touchend',onE);
}

// ═══════════════════════════════════════════
//  INIT — UI first, scan after
// ═══════════════════════════════════════════

function init(){
  // Step 1: Find canvas (safe DOM query)
  try{findCanvas();}catch(e){}

  // Step 2: BUILD UI IMMEDIATELY
  buildUI();

  // Step 3: Light scan AFTER UI is up (deferred so UI renders first)
  setTimeout(function(){
    try{lightScan();}catch(e){console.log('[BX] scan err:',e);}
    updateStatus();
    // Re-render if we found something
    if(injLvl>0){
      var tab=document.querySelector('.bx-tb.a');
      if(tab) renderCat(tab.textContent);
    }
  },1000);

  // Step 4: Retry scan periodically (lazy, non-blocking)
  var retries=0;
  var iv=setInterval(function(){
    if(retries>=15||injLvl>=2){clearInterval(iv);return;}
    retries++;
    try{lightScan();}catch(e){}
    if(injLvl>0) updateStatus();
  },3000);
}

// Start
if(document.readyState==='complete') setTimeout(init,200);
else window.addEventListener('load',function(){setTimeout(init,200);});

})();
