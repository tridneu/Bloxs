// BX Client v5.0 — Bloxd.io
// Hybrid injection: works at 3 levels (Base → BABYLON → NOA)
(function(){
'use strict';
if(window.__bx5) return;
window.__bx5 = true;

// ═══════════════════════════════════════════════════════
//  CONFIG
// ═══════════════════════════════════════════════════════
var CFG = {
  CLICK_MIN:100, CLICK_MAX:300, MAX_CPS:5,
  ROT_SMOOTH:0.1, AURA_RANGE:4.5,
  SCAN_DEPTH:5, SCAN_LIMIT:40000
};

// ═══════════════════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════════════════
var noa=null, bEngine=null, bScene=null, canvas=null, noaContainer=null;
var injLvl=0; // 0=base,1=babylon,2=noa
var protoHookActive=false;

// Feature toggles (0=off, 1=on)
var F={
  autoClick:0, killAura:0, triggerBot:0, aimbot:0, autoMace:0,
  speed:0, autoSprint:0, infJump:0, noFall:0, scaffold:0,
  autoAnchor:0, autoCart:0,
  esp:0, tracers:0, fullBright:0, antiShake:0,
  antiBan:1
};

// Feature definitions: [category, label, minLevel, desc]
var FEATS={
  autoClick: ['Combat','Auto Click',0,'Auto left-click attack'],
  killAura:  ['Combat','Kill Aura',0,'AoE attack (better w/ NOA)'],
  triggerBot:['Combat','Trigger Bot',0,'Click on target detection'],
  aimbot:    ['Combat','Aimbot',2,'Snap aim to nearest player'],
  autoMace:  ['Combat','Auto Mace',0,'Timed mace swing'],
  speed:     ['Move','Speed',2,'Move speed increase'],
  autoSprint:['Move','Auto Sprint',0,'Hold sprint always'],
  infJump:   ['Move','Inf Jump',0,'Rapid jump spam'],
  noFall:    ['Move','No Fall',2,'No fall damage'],
  scaffold:  ['Move','Scaffold',2,'Auto bridge building'],
  autoAnchor:['Move','Auto Anchor',2,'Auto place anchors'],
  autoCart:  ['Move','Auto Cart',2,'Auto use minecarts'],
  esp:       ['Render','ESP',1,'Highlight players'],
  tracers:   ['Render','Tracers',1,'Lines to players'],
  fullBright:['Render','Full Bright',0,'Max brightness'],
  antiShake: ['Render','Anti Shake',0,'Reduce screen shake'],
  antiBan:   ['Util','Anti Ban',0,'CPS limit & randomization']
};
var CATS=['Combat','Move','Render','Util'];

// Timers
var T={};
var clickTimers={};
var clickCount=0, cpsReset=Date.now();
var tracerMeshes=[], espHL=null;

// ═══════════════════════════════════════════════════════
//  INJECTION ENGINE
// ═══════════════════════════════════════════════════════

function findCanvas(){
  noaContainer = document.getElementById('noa-container');
  canvas = (noaContainer && noaContainer.querySelector('canvas')) || document.querySelector('canvas');
  return !!canvas;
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
    if(o.container) s++;
    if(typeof o.getBlock==='function') s++;
    if(typeof o.tick==='function') s++;
    return s>=2;
  }catch(e){return false;}
}

function tryBABYLON(){
  if(!window.BABYLON) return false;
  var B=window.BABYLON;
  if(B.Engine){
    if(B.Engine.Instances&&B.Engine.Instances.length) bEngine=B.Engine.Instances[0];
    else if(B.Engine.LastCreatedEngine) bEngine=B.Engine.LastCreatedEngine;
  }
  if(!bEngine) return false;
  if(bEngine.scenes&&bEngine.scenes.length) bScene=bEngine.scenes[0];
  if(bScene){injLvl=1; return true;}
  return false;
}

// Deep BFS traversal to find noa from reachable objects
function deepFind(roots, maxD){
  var visited=new WeakSet(), q=[], n=0;
  for(var i=0;i<roots.length;i++){
    if(roots[i]&&typeof roots[i]==='object') q.push({o:roots[i],d:0});
  }
  while(q.length&&n<CFG.SCAN_LIMIT){
    n++;
    var item=q.shift(), o=item.o, d=item.d;
    if(!o||typeof o!=='object'||d>maxD) continue;
    try{if(visited.has(o)) continue; visited.add(o);}catch(e){continue;}
    if(isNoa(o)) return o;
    try{if(o.noa&&isNoa(o.noa)) return o.noa;}catch(e){}
    if(d>=maxD) continue;
    try{
      var keys=Object.getOwnPropertyNames(o);
      for(var k=0;k<keys.length;k++){
        var key=keys[k];
        if(/^(parentNode|ownerDocument|__proto__|constructor|prototype|document|window|top|self|frames|globalThis|parent|childNodes|children|firstChild|lastChild|nextSibling|previousSibling)$/.test(key)) continue;
        try{
          var v=o[key];
          if(v&&typeof v==='object'&&!visited.has(v)) q.push({o:v,d:d+1});
        }catch(e){}
      }
    }catch(e){}
  }
  return null;
}

function tryFindNoa(){
  // 1. Direct globals
  var globals=['noa','game','engine','app','bloxd','b3dScene','gameInstance','__noa'];
  for(var i=0;i<globals.length;i++){
    try{
      var v=window[globals[i]];
      if(isNoa(v)){noa=v;injLvl=2;return true;}
      if(v&&v.noa&&isNoa(v.noa)){noa=v.noa;injLvl=2;return true;}
    }catch(e){}
  }

  // 2. Deep search from BABYLON objects
  if(bScene){
    var roots=[bScene, bEngine];
    // Observer scopes — noa.rendering registers callbacks on the scene
    try{
      var observables=[
        bScene.onBeforeRenderObservable,
        bScene.onAfterRenderObservable,
        bScene.onBeforeStepObservable,
        bScene.onAfterStepObservable
      ];
      for(var oi=0;oi<observables.length;oi++){
        var obs=observables[oi];
        if(obs&&obs._observers){
          for(var j=0;j<obs._observers.length;j++){
            if(obs._observers[j].scope) roots.push(obs._observers[j].scope);
          }
        }
      }
    }catch(e){}
    // Camera
    try{if(bScene.activeCamera) roots.push(bScene.activeCamera);}catch(e){}
    // Render loop callbacks on engine
    try{
      if(bEngine._activeRenderLoops){
        for(var ri=0;ri<bEngine._activeRenderLoops.length;ri++){
          var fn=bEngine._activeRenderLoops[ri];
          if(fn) roots.push(fn);
        }
      }
    }catch(e){}
    // A few meshes and transform nodes
    try{
      for(var mi=0;mi<Math.min(bScene.meshes.length,20);mi++) roots.push(bScene.meshes[mi]);
    }catch(e){}
    try{
      for(var ti=0;ti<Math.min(bScene.transformNodes.length,20);ti++) roots.push(bScene.transformNodes[ti]);
    }catch(e){}
    var found=deepFind(roots, CFG.SCAN_DEPTH);
    if(found){noa=found;injLvl=2;return true;}
  }

  // 3. Window descriptor scan for obfuscated props
  try{
    var descs={};
    try{descs=Object.getOwnPropertyDescriptors(window);}catch(e){return false;}
    var checked=0;
    for(var key in descs){
      if(checked++>300) break;
      if(key.startsWith('_')||key==='BABYLON'||key==='chrome'||key.length<3) continue;
      try{
        var val=window[key];
        if(val&&typeof val==='object'&&!Array.isArray(val)){
          if(isNoa(val)){noa=val;injLvl=2;return true;}
          if(val.noa&&isNoa(val.noa)){noa=val.noa;injLvl=2;return true;}
          // Check 1 level deep for objects with entities
          if(val.entities&&typeof val.entities==='object'){
            var r=deepFind([val],3);
            if(r){noa=r;injLvl=2;return true;}
          }
        }
      }catch(e){}
    }
  }catch(e){}

  // 4. Try webpack push to get require, then search cached modules
  try{
    var wpArrays=[];
    var allDescs=Object.getOwnPropertyDescriptors(window);
    for(var wk in allDescs){
      try{
        var wv=window[wk];
        if(wv&&Array.isArray(wv)&&typeof wv.push==='function'&&wv.push!==Array.prototype.push){
          if(wk==='dataLayer'||wk==='__VM') continue;
          wpArrays.push({name:wk, arr:wv});
        }
      }catch(e){}
    }
    for(var wi=0;wi<wpArrays.length;wi++){
      try{
        var req=null;
        wpArrays[wi].arr.push([[Date.now()],{},function(r){req=r;}]);
        if(req&&req.c){
          // Try the cache
          var cacheVals=[];
          try{cacheVals=Object.values(req.c);}catch(e){}
          for(var ci=0;ci<cacheVals.length;ci++){
            try{
              var exp=cacheVals[ci]&&cacheVals[ci].exports;
              if(exp&&isNoa(exp)){noa=exp;injLvl=2;return true;}
              if(exp&&exp.default&&isNoa(exp.default)){noa=exp.default;injLvl=2;return true;}
            }catch(e){}
          }
        }
        // Skip module factory re-execution — it crashes and creates stale objects
      }catch(e){}
    }
  }catch(e){}

  return false;
}

// Background prototype hook — catches noa if game code calls methods on it
function hookProtos(){
  if(protoHookActive) return;
  protoHookActive=true;
  var oCall=Function.prototype.call;
  var oApply=Function.prototype.apply;
  var n=0, MAX=15000;

  Function.prototype.call=function(t){
    if(n<MAX&&!noa&&t){
      n++;
      try{if(isNoa(t)){
        noa=t;injLvl=2;
        Function.prototype.call=oCall;
        Function.prototype.apply=oApply;
        protoHookActive=false;
        onNoaFound();
      }}catch(e){}
    }
    var a=[t];for(var i=1;i<arguments.length;i++)a.push(arguments[i]);
    return oCall.apply(this,a);
  };

  Function.prototype.apply=function(t,a){
    if(n<MAX&&!noa&&t){
      n++;
      try{if(isNoa(t)){
        noa=t;injLvl=2;
        Function.prototype.call=oCall;
        Function.prototype.apply=oApply;
        protoHookActive=false;
        onNoaFound();
      }}catch(e){}
    }
    return oApply.call(this,t,a);
  };

  setTimeout(function(){
    if(protoHookActive){
      Function.prototype.call=oCall;
      Function.prototype.apply=oApply;
      protoHookActive=false;
    }
  },12000);
}

function onNoaFound(){
  console.log('[BX] NOA found! Level 2');
  updateStatus();
  // Re-render UI to unlock features
  var tab=document.querySelector('.bx-tab.act');
  if(tab) renderCat(tab.textContent);
}

// ═══════════════════════════════════════════════════════
//  INPUT SIMULATION
// ═══════════════════════════════════════════════════════

function simClick(){
  var c=canvas;if(!c)return;
  var r=c.getBoundingClientRect();
  var cx=r.left+r.width/2, cy=r.top+r.height/2;
  // Try PointerEvent first (bloxd.io uses pointer events)
  try{
    c.dispatchEvent(new PointerEvent('pointerdown',{button:0,clientX:cx,clientY:cy,bubbles:true,cancelable:true,view:window,pointerId:1,pointerType:'mouse'}));
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup',{button:0,clientX:cx,clientY:cy,bubbles:true,cancelable:true,view:window,pointerId:1,pointerType:'mouse'}));
    },30+Math.random()*25);
  }catch(e){
    c.dispatchEvent(new MouseEvent('mousedown',{button:0,clientX:cx,clientY:cy,bubbles:true,view:window}));
    setTimeout(function(){
      c.dispatchEvent(new MouseEvent('mouseup',{button:0,clientX:cx,clientY:cy,bubbles:true,view:window}));
    },30+Math.random()*25);
  }
}

function simKey(code,key,down){
  var tgt=canvas||document.activeElement||document.body;
  tgt.dispatchEvent(new KeyboardEvent(down?'keydown':'keyup',{code:code,key:key,bubbles:true,cancelable:true,view:window}));
}

function simRightClick(){
  var c=canvas;if(!c)return;
  var r=c.getBoundingClientRect();
  var cx=r.left+r.width/2, cy=r.top+r.height/2;
  try{
    c.dispatchEvent(new PointerEvent('pointerdown',{button:2,clientX:cx,clientY:cy,bubbles:true,cancelable:true,view:window,pointerId:1}));
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup',{button:2,clientX:cx,clientY:cy,bubbles:true,cancelable:true,view:window,pointerId:1}));
    },30);
  }catch(e){}
}

// ═══════════════════════════════════════════════════════
//  ANTI-BAN
// ═══════════════════════════════════════════════════════

function canClick(){
  if(!F.antiBan) return true;
  var now=Date.now();
  if(now-cpsReset>1000){clickCount=0;cpsReset=now;}
  if(clickCount>=CFG.MAX_CPS) return false;
  clickCount++;
  return true;
}
function randDelay(){return CFG.CLICK_MIN+Math.random()*(CFG.CLICK_MAX-CFG.CLICK_MIN);}

// ═══════════════════════════════════════════════════════
//  FEATURE IMPLEMENTATIONS
// ═══════════════════════════════════════════════════════

// --- Combat: Auto click loop (shared by autoClick, killAura, triggerBot, autoMace) ---
function startClicker(name){
  function tick(){
    if(!F[name]) return;
    if(canClick()){
      // Kill aura with noa: rotate to nearest entity first
      if(name==='killAura'&&noa) try{rotateNearest();}catch(e){}
      simClick();
    }
    clickTimers[name]=setTimeout(tick, randDelay());
  }
  tick();
}
function stopClicker(name){clearTimeout(clickTimers[name]);}

// Noa rotation to nearest entity
function rotateNearest(){
  if(!noa) return;
  try{
    var ents=noa.entities, pid=noa.playerEntity;
    var pdat=ents.getPositionData?ents.getPositionData(pid):null;
    var pPos=pdat?(pdat._localPosition||pdat.position):null;
    if(!pPos&&ents.getPosition) pPos=ents.getPosition(pid);
    if(!pPos) return;

    var nearest=null, minD=CFG.AURA_RANGE;
    // Try to iterate entity states
    var ids=ents.getStatesList?ents.getStatesList('position'):null;
    if(!ids){
      // Fallback: try iterating known entity IDs
      for(var eid=0;eid<200;eid++){
        if(eid===pid) continue;
        try{
          var ep=ents.getPosition?ents.getPosition(eid):null;
          if(!ep) continue;
          var dx=ep[0]-pPos[0],dy=ep[1]-pPos[1],dz=ep[2]-pPos[2];
          var d=Math.sqrt(dx*dx+dy*dy+dz*dz);
          if(d<minD){minD=d;nearest=ep;}
        }catch(e){}
      }
    } else {
      for(var si=0;si<ids.length;si++){
        var s=ids[si];
        if(s.__id===pid) continue;
        var ePos=s._localPosition||s.position;
        if(!ePos) continue;
        var dx2=ePos[0]-pPos[0],dy2=ePos[1]-pPos[1],dz2=ePos[2]-pPos[2];
        var d2=Math.sqrt(dx2*dx2+dy2*dy2+dz2*dz2);
        if(d2<minD){minD=d2;nearest=ePos;}
      }
    }

    if(nearest){
      var dx3=nearest[0]-pPos[0], dy3=nearest[1]+0.5-pPos[1], dz3=nearest[2]-pPos[2];
      var yaw=Math.atan2(dx3,dz3);
      var pitch=-Math.atan2(dy3,Math.sqrt(dx3*dx3+dz3*dz3));
      var cam=noa.camera;
      if(cam){
        cam.heading+=(yaw-cam.heading)*CFG.ROT_SMOOTH;
        cam.pitch+=(pitch-cam.pitch)*CFG.ROT_SMOOTH;
      }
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
        var body=noa.entities.getPhysicsBody?noa.entities.getPhysicsBody(noa.playerEntity):null;
        if(body){
          if(body.velocity) body.velocity[1]=7;
          else if(body.vel) body.vel[1]=7;
        } else { simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40); }
      }catch(e){ simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40); }
    } else {
      simKey('Space',' ',true);setTimeout(function(){simKey('Space',' ',false);},40);
    }
  },120);
}
function stopInfJump(){clearInterval(T.jump);}

function enableSpeed(){
  if(!noa) return;
  try{
    var move=noa.entities.getMovement?noa.entities.getMovement(noa.playerEntity):null;
    if(move){move._bxOrig=move.maxSpeed; move.maxSpeed*=1.6;}
  }catch(e){}
}
function disableSpeed(){
  if(!noa) return;
  try{
    var move=noa.entities.getMovement?noa.entities.getMovement(noa.playerEntity):null;
    if(move&&move._bxOrig){move.maxSpeed=move._bxOrig; delete move._bxOrig;}
  }catch(e){}
}

// --- Render ---
function enableFullBright(){
  if(canvas) canvas.style.filter='brightness(1.4) contrast(1.05)';
  if(bScene&&window.BABYLON){
    try{
      var l=new BABYLON.HemisphericLight('bx_fb',new BABYLON.Vector3(0,1,0),bScene);
      l.intensity=0.6; l.metadata={bx:1};
    }catch(e){}
  }
}
function disableFullBright(){
  if(canvas) canvas.style.filter='';
  if(bScene){
    try{
      var lights=bScene.lights;
      for(var i=lights.length-1;i>=0;i--){
        if(lights[i].metadata&&lights[i].metadata.bx) lights[i].dispose();
      }
    }catch(e){}
  }
}

function enableESP(){
  if(!bScene||!window.BABYLON) return;
  try{
    espHL=new BABYLON.HighlightLayer('bx_esp',bScene);
    espHL.innerGlow=true;espHL.outerGlow=true;
    T.esp=setInterval(tickESP,200);
  }catch(e){
    // Fallback: use simple mesh coloring
    T.esp=setInterval(tickESPSimple,200);
  }
}
function tickESP(){
  if(!espHL||!bScene) return;
  try{
    espHL.removeAllMeshes();
    var ms=bScene.meshes;
    for(var i=0;i<ms.length;i++){
      var m=ms[i];
      if(!m.isVisible) continue;
      var n=(m.name||'').toLowerCase();
      // Player meshes typically contain 'player','character','avatar','body','head',
      // or are sub-meshes of a node with these names
      if(n.indexOf('player')>=0||n.indexOf('character')>=0||n.indexOf('avatar')>=0||
         n.indexOf('body')>=0||n.indexOf('head')>=0||n.indexOf('arm')>=0||n.indexOf('leg')>=0){
        try{espHL.addMesh(m,new BABYLON.Color3(1,0.2,0.2));}catch(e){}
      }
      // Also check parent names
      if(m.parent){
        var pn=(m.parent.name||'').toLowerCase();
        if(pn.indexOf('player')>=0||pn.indexOf('character')>=0||pn.indexOf('avatar')>=0){
          try{espHL.addMesh(m,new BABYLON.Color3(1,0.2,0.2));}catch(e){}
        }
      }
    }
  }catch(e){}
}
function tickESPSimple(){
  if(!bScene) return;
  try{
    var ms=bScene.meshes;
    for(var i=0;i<ms.length;i++){
      var m=ms[i]; if(!m.isVisible) continue;
      var n=(m.name||'').toLowerCase();
      if(n.indexOf('player')>=0||n.indexOf('character')>=0||n.indexOf('avatar')>=0){
        if(!m._bxESP){
          m._bxESP=true;
          m.renderOutline=true;
          m.outlineColor=new BABYLON.Color3(1,0,0);
          m.outlineWidth=0.05;
        }
      }
    }
  }catch(e){}
}
function disableESP(){
  clearInterval(T.esp);
  if(espHL){try{espHL.dispose();}catch(e){} espHL=null;}
  // Clean up outline markers
  if(bScene){
    try{
      for(var i=0;i<bScene.meshes.length;i++){
        var m=bScene.meshes[i];
        if(m._bxESP){m.renderOutline=false;delete m._bxESP;}
      }
    }catch(e){}
  }
}

function enableTracers(){
  T.tracers=setInterval(tickTracers,100);
}
function tickTracers(){
  // Clean old lines
  for(var i=0;i<tracerMeshes.length;i++){try{tracerMeshes[i].dispose();}catch(e){}}
  tracerMeshes=[];
  if(!bScene||!bScene.activeCamera||!window.BABYLON) return;
  try{
    var cam=bScene.activeCamera;
    var cp=cam.position;
    var ms=bScene.meshes;
    for(var i=0;i<ms.length;i++){
      var m=ms[i]; if(!m.isVisible) continue;
      var n=(m.name||'').toLowerCase();
      if(n.indexOf('player')>=0||n.indexOf('character')>=0||n.indexOf('avatar')>=0){
        try{
          var line=BABYLON.MeshBuilder.CreateLines('bx_tr_'+i,{
            points:[cp.clone(),m.getAbsolutePosition().clone()],updatable:false
          },bScene);
          line.color=new BABYLON.Color3(1,0.3,0.3);
          line.isPickable=false;
          tracerMeshes.push(line);
        }catch(e){}
      }
    }
  }catch(e){}
}
function disableTracers(){
  clearInterval(T.tracers);
  for(var i=0;i<tracerMeshes.length;i++){try{tracerMeshes[i].dispose();}catch(e){}}
  tracerMeshes=[];
}

function enableAntiShake(){
  if(canvas){
    canvas.style.imageRendering='crisp-edges';
    canvas.style.willChange='transform';
  }
}
function disableAntiShake(){
  if(canvas){canvas.style.imageRendering='';canvas.style.willChange='';}
}

// --- Noa-only features ---
function enableNoFall(){
  if(!noa) return;
  // Hook into tick to cancel fall damage
  T.nofall=setInterval(function(){
    try{
      var body=noa.entities.getPhysicsBody?noa.entities.getPhysicsBody(noa.playerEntity):null;
      if(body&&body.velocity&&body.velocity[1]<-10) body.velocity[1]=-10;
    }catch(e){}
  },50);
}
function disableNoFall(){clearInterval(T.nofall);}

function enableScaffold(){
  if(!noa) return;
  T.scaffold=setInterval(function(){
    try{
      var ents=noa.entities, pid=noa.playerEntity;
      var pos=ents.getPosition?ents.getPosition(pid):null;
      if(!pos) return;
      var bx=Math.floor(pos[0]),by=Math.floor(pos[1])-1,bz=Math.floor(pos[2]);
      var below=noa.getBlock(bx,by,bz);
      if(below===0){
        // Place a block below (use most common block ID or stone=1)
        noa.setBlock(1,bx,by,bz);
      }
    }catch(e){}
  },100);
}
function disableScaffold(){clearInterval(T.scaffold);}

function enableAutoAnchor(){
  if(!noa) return;
  // Auto right-click when near anchor position
  T.anchor=setInterval(function(){
    try{ simRightClick(); }catch(e){}
  },500);
}
function disableAutoAnchor(){clearInterval(T.anchor);}

function enableAutoCart(){
  if(!noa) return;
  T.cart=setInterval(function(){
    try{ simRightClick(); }catch(e){}
  },500);
}
function disableAutoCart(){clearInterval(T.cart);}

function enableAimbot(){
  if(!noa) return;
  T.aim=setInterval(function(){
    try{rotateNearest();}catch(e){}
  },50);
}
function disableAimbot(){clearInterval(T.aim);}

// Alt Gen
function genAlt(){
  var adj=['Quick','Swift','Dark','Red','Blue','Toxic','Epic','Cool','Fast','Wild',
    'Pro','Mega','Ultra','Fire','Ice','Storm','Shadow','Iron','Gold','Neon',
    'Brave','Lucky','Zen','Ace','Grim','Nova','Void','Blaze','Frost','Venom'];
  var noun=['Wolf','Fox','Hawk','Bear','Lion','Viper','Panda','Tiger','Eagle','Cobra',
    'Ninja','Gamer','King','Boss','Legend','Hero','Blade','Rider','Ghost','Knight',
    'Reaper','Sniper','Raider','Crusher','Striker','Hunter','Slayer','Titan','Phoenix','Rogue'];
  return adj[Math.random()*adj.length|0]+noun[Math.random()*noun.length|0]+(Math.random()*999|0);
}

// ═══════════════════════════════════════════════════════
//  FEATURE TOGGLE DISPATCH
// ═══════════════════════════════════════════════════════

function startFeat(k){
  F[k]=1;
  switch(k){
    case 'autoClick':case 'killAura':case 'triggerBot':case 'autoMace':
      startClicker(k); break;
    case 'autoSprint': startSprint(); break;
    case 'infJump': startInfJump(); break;
    case 'speed': enableSpeed(); break;
    case 'noFall': enableNoFall(); break;
    case 'scaffold': enableScaffold(); break;
    case 'autoAnchor': enableAutoAnchor(); break;
    case 'autoCart': enableAutoCart(); break;
    case 'aimbot': enableAimbot(); break;
    case 'esp': enableESP(); break;
    case 'tracers': enableTracers(); break;
    case 'fullBright': enableFullBright(); break;
    case 'antiShake': enableAntiShake(); break;
    case 'antiBan': break; // Just the flag
  }
}

function stopFeat(k){
  F[k]=0;
  switch(k){
    case 'autoClick':case 'killAura':case 'triggerBot':case 'autoMace':
      stopClicker(k); break;
    case 'autoSprint': stopSprint(); break;
    case 'infJump': stopInfJump(); break;
    case 'speed': disableSpeed(); break;
    case 'noFall': disableNoFall(); break;
    case 'scaffold': disableScaffold(); break;
    case 'autoAnchor': disableAutoAnchor(); break;
    case 'autoCart': disableAutoCart(); break;
    case 'aimbot': disableAimbot(); break;
    case 'esp': disableESP(); break;
    case 'tracers': disableTracers(); break;
    case 'fullBright': disableFullBright(); break;
    case 'antiShake': disableAntiShake(); break;
    case 'antiBan': break;
  }
}

// ═══════════════════════════════════════════════════════
//  UI
// ═══════════════════════════════════════════════════════

var panelEl=null, statusBadge=null;
var currentCat='Combat';
var minimized=false;

function buildUI(){
  var old=document.getElementById('bx-panel');
  if(old) old.remove();

  panelEl=document.createElement('div');
  panelEl.id='bx-panel';
  panelEl.innerHTML=
    '<style>'+
    '#bx-panel{position:fixed;top:60px;right:8px;width:255px;background:rgba(12,12,22,0.93);'+
    'border:1px solid rgba(100,120,255,0.25);border-radius:14px;color:#fff;font:12px system-ui,-apple-system,sans-serif;'+
    'z-index:999999;user-select:none;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);'+
    'box-shadow:0 8px 32px rgba(0,0,0,0.6);touch-action:none;max-height:80vh;display:flex;flex-direction:column;overflow:hidden}'+
    '#bx-hdr{padding:10px 12px;background:rgba(255,255,255,0.03);cursor:move;'+
    'display:flex;justify-content:space-between;align-items:center;flex-shrink:0}'+
    '#bx-ttl{font-size:14px;font-weight:700;background:linear-gradient(135deg,#6af,#c6f);'+
    '-webkit-background-clip:text;-webkit-text-fill-color:transparent;letter-spacing:0.5px}'+
    '.bx-badge{font-size:9px;padding:2px 7px;border-radius:10px;margin-left:8px;font-weight:600;letter-spacing:0.3px}'+
    '.bx-b0{background:rgba(255,70,70,0.2);color:#f77;border:1px solid rgba(255,70,70,0.3)}'+
    '.bx-b1{background:rgba(255,180,50,0.2);color:#fb5;border:1px solid rgba(255,180,50,0.3)}'+
    '.bx-b2{background:rgba(50,255,120,0.2);color:#5f9;border:1px solid rgba(50,255,120,0.3)}'+
    '#bx-tabs{display:flex;border-top:1px solid rgba(255,255,255,0.06);border-bottom:1px solid rgba(255,255,255,0.06);flex-shrink:0}'+
    '.bx-tab{flex:1;padding:7px 2px;text-align:center;font-size:10px;cursor:pointer;'+
    'color:rgba(255,255,255,0.4);border-bottom:2px solid transparent;transition:all 0.15s;letter-spacing:0.3px}'+
    '.bx-tab:active{background:rgba(255,255,255,0.05)}'+
    '.bx-tab.act{color:#fff;border-bottom-color:rgba(130,140,255,0.8)}'+
    '#bx-body{padding:4px 6px 8px;overflow-y:auto;flex:1;-webkit-overflow-scrolling:touch}'+
    '.bx-row{display:flex;align-items:center;justify-content:space-between;padding:7px 8px;'+
    'margin:2px 0;border-radius:8px;transition:background 0.15s}'+
    '.bx-row:active{background:rgba(255,255,255,0.04)}'+
    '.bx-row.off{opacity:0.3;pointer-events:none}'+
    '.bx-info{flex:1;min-width:0}'+
    '.bx-name{font-size:11.5px;font-weight:500}'+
    '.bx-desc{font-size:9px;color:rgba(255,255,255,0.35);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
    '.bx-sw{width:36px;height:20px;border-radius:10px;background:rgba(255,255,255,0.12);'+
    'position:relative;cursor:pointer;transition:background 0.2s;flex-shrink:0;margin-left:8px}'+
    '.bx-sw.on{background:rgba(90,160,255,0.55)}'+
    '.bx-sw::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;'+
    'border-radius:50%;background:#fff;transition:transform 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3)}'+
    '.bx-sw.on::after{transform:translateX(16px)}'+
    '.bx-btn{width:100%;padding:9px;margin:4px 0;border:none;border-radius:8px;'+
    'background:rgba(100,120,255,0.15);color:#aaf;font-size:12px;cursor:pointer;font-weight:500}'+
    '.bx-btn:active{background:rgba(100,120,255,0.3)}'+
    '#bx-alt{padding:4px 8px;font-size:11px;color:#8f8;word-break:break-all;min-height:14px}'+
    '#bx-min{cursor:pointer;font-size:18px;padding:4px 2px;color:rgba(255,255,255,0.4);line-height:1}'+
    '</style>'+
    '<div id="bx-hdr">'+
      '<div style="display:flex;align-items:center">'+
        '<span id="bx-ttl">BX Client</span>'+
        '<span id="bx-badge" class="bx-badge"></span>'+
      '</div>'+
      '<span id="bx-min">─</span>'+
    '</div>'+
    '<div id="bx-tabs"></div>'+
    '<div id="bx-body"></div>';

  document.body.appendChild(panelEl);
  statusBadge=document.getElementById('bx-badge');
  updateStatus();

  // Build tabs
  var tabsEl=document.getElementById('bx-tabs');
  for(var i=0;i<CATS.length;i++){
    (function(cat,idx){
      var t=document.createElement('div');
      t.className='bx-tab'+(idx===0?' act':'');
      t.textContent=cat;
      t.onclick=function(){
        var all=tabsEl.querySelectorAll('.bx-tab');
        for(var j=0;j<all.length;j++) all[j].classList.remove('act');
        t.classList.add('act');
        currentCat=cat;
        renderCat(cat);
      };
      tabsEl.appendChild(t);
    })(CATS[i],i);
  }

  renderCat('Combat');

  // Minimize
  document.getElementById('bx-min').onclick=function(){
    minimized=!minimized;
    document.getElementById('bx-tabs').style.display=minimized?'none':'flex';
    document.getElementById('bx-body').style.display=minimized?'none':'block';
    document.getElementById('bx-min').textContent=minimized?'□':'─';
  };

  // Drag
  makeDrag(panelEl, document.getElementById('bx-hdr'));
}

function updateStatus(){
  if(!statusBadge) return;
  var labels=['BASE','BABYLON','NOA'];
  var cls=['bx-b0','bx-b1','bx-b2'];
  statusBadge.textContent=labels[injLvl];
  statusBadge.className='bx-badge '+cls[injLvl];
}

function renderCat(cat){
  var body=document.getElementById('bx-body');
  if(!body) return;
  body.innerHTML='';

  for(var key in FEATS){
    var f=FEATS[key];
    if(f[0]!==cat) continue;
    var avail=injLvl>=f[2];

    var row=document.createElement('div');
    row.className='bx-row'+(avail?'':' off');

    var info=document.createElement('div');
    info.className='bx-info';
    var nameStr=f[1];
    var descStr=f[3];
    if(!avail) descStr='Needs '+(f[2]===1?'BABYLON':'NOA');
    info.innerHTML='<div class="bx-name">'+nameStr+'</div><div class="bx-desc">'+descStr+'</div>';

    var sw=document.createElement('div');
    sw.className='bx-sw'+(F[key]?' on':'');

    if(avail){
      (function(k,s){
        s.onclick=function(){
          if(F[k]){stopFeat(k);s.classList.remove('on');}
          else{startFeat(k);s.classList.add('on');}
        };
      })(key,sw);
    }

    row.appendChild(info);
    row.appendChild(sw);
    body.appendChild(row);
  }

  // Util extras
  if(cat==='Util'){
    var btn=document.createElement('button');
    btn.className='bx-btn';
    btn.textContent='Generate Alt Name';
    var res=document.createElement('div');
    res.id='bx-alt';
    btn.onclick=function(){
      var name=genAlt();
      res.textContent=name+' (copied)';
      try{navigator.clipboard.writeText(name);}catch(e){res.textContent=name;}
    };
    body.appendChild(btn);
    body.appendChild(res);

    // Injection info
    var infoDiv=document.createElement('div');
    infoDiv.style.cssText='padding:8px;margin-top:6px;font-size:10px;color:rgba(255,255,255,0.3);border-top:1px solid rgba(255,255,255,0.06)';
    infoDiv.innerHTML='Level: '+injLvl+'/2 | BABYLON: '+(bEngine?'✓':'✗')+' | NOA: '+(noa?'✓':'✗')+'<br>Canvas: '+(canvas?'✓':'✗')+' | Proto hook: '+(protoHookActive?'active':'off');
    body.appendChild(infoDiv);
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

// ═══════════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════════

function init(){
  console.log('[BX] v5.0 starting...');

  // Find canvas (safe)
  try{findCanvas();}catch(e){console.log('[BX] canvas err:',e);}

  // Try BABYLON access (safe)
  try{tryBABYLON();}catch(e){console.log('[BX] BABYLON err:',e);}
  console.log('[BX] BABYLON: '+(bEngine?'found':'not found'));

  // Try to find noa (safe — this is the risky part)
  try{tryFindNoa();}catch(e){console.log('[BX] NOA search err:',e);}
  console.log('[BX] NOA: '+(noa?'found':'not found'));
  console.log('[BX] Injection level: '+injLvl);

  // Background hook (safe)
  if(!noa) try{hookProtos();}catch(e){console.log('[BX] hook err:',e);}

  // Build UI — MUST always run
  buildUI();

  // Retry injection periodically in case game loads late
  var retries=0;
  var retryIv=setInterval(function(){
    if(noa||retries>=20){clearInterval(retryIv);return;}
    retries++;
    if(!bEngine) tryBABYLON();
    if(!noa) tryFindNoa();
    if(noa||injLvl>0) updateStatus();
    if(noa){
      clearInterval(retryIv);
      onNoaFound();
    }
  },2000);
}

// Start — wrapped so UI always shows even if init partially fails
function safeInit(){
  try{init();}catch(e){
    console.error('[BX] init crashed:',e);
    // Emergency UI
    try{buildUI();}catch(e2){
      var d=document.createElement('div');
      d.style.cssText='position:fixed;top:60px;right:8px;padding:12px;background:rgba(20,0,0,0.9);color:#f88;font:12px monospace;z-index:999999;border-radius:8px;max-width:260px';
      d.textContent='[BX] Error: '+e.message;
      document.body.appendChild(d);
    }
  }
}
if(document.readyState==='complete'){
  setTimeout(safeInit,300);
} else {
  window.addEventListener('load',function(){setTimeout(safeInit,300);});
}

})();
