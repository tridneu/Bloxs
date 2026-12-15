// BX Client v4.2 — Bloxd.io
// Debug injection, anti-ban, auto anchor/cart/mace, alt gen
(function(){
'use strict';
if(window.__bx42) return;
window.__bx42 = true;

var _origCall = Function.prototype.call;
var _origToString = Function.prototype.toString;

function makeNative(fn, original) {
  return new Proxy(fn, {
    apply: function(t,ctx,args){ return Reflect.apply(t,ctx,args); },
    get: function(t,prop){
      if(prop==='toString') return function(){ return _origToString.call(original||t); };
      return Reflect.get(t,prop);
    }
  });
}

// ═══ CORE ═══
var G = { noa:null, injected:false, method:'', pid:1, wpRequire:null, attackCount:0, attackResetTime:0 };
function dist(a,b){ if(!a||!b)return Infinity; var dx=a[0]-b[0],dy=a[1]-b[1],dz=a[2]-b[2]; return Math.sqrt(dx*dx+dy*dy+dz*dz); }
function rand(mn,mx){ return mn+Math.random()*(mx-mn); }

// ═══ DEBUG LOG (visible in panel) ═══
var dbgLog = [];
function dbg(msg) {
  console.log('[BX] '+msg);
  dbgLog.push(msg);
  if(dbgLog.length>15) dbgLog.shift();
  var el=document.getElementById('bx-dbg');
  if(el) el.textContent=dbgLog.join('\n');
}

// ═══ MODULES ═══
var M = {
  killAura:  {on:false,label:'Kill Aura',  cat:'Combat',desc:'Auto-hit nearby'},
  aimbot:    {on:false,label:'Aimbot',      cat:'Combat',desc:'Snap to nearest'},
  triggerBot:{on:false,label:'Trigger Bot', cat:'Combat',desc:'Auto on look'},
  autoClickL:{on:false,label:'Auto Click',  cat:'Combat',desc:'Fast left click'},
  autoMace:  {on:false,label:'Auto Mace',   cat:'Combat',desc:'Mace on fall'},
  antiShake: {on:false,label:'Anti Shake',  cat:'Combat',desc:'Less shake'},
  speed:     {on:false,label:'Speed',       cat:'Move',  desc:'1.3x faster'},
  autoSprint:{on:false,label:'Auto Sprint', cat:'Move',  desc:'Always run'},
  infJump:   {on:false,label:'Inf Jump',    cat:'Move',  desc:'Jump in air'},
  noFall:    {on:false,label:'No Fall',     cat:'Move',  desc:'Soft landing'},
  scaffold:  {on:false,label:'Scaffold',    cat:'Move',  desc:'Place below'},
  autoAnchor:{on:false,label:'Auto Anchor', cat:'Move',  desc:'Auto place anchor'},
  autoCart:  {on:false,label:'Auto Cart',   cat:'Move',  desc:'Auto use cart'},
  esp:       {on:false,label:'ESP',         cat:'Render',desc:'See players'},
  tracers:   {on:false,label:'Tracers',     cat:'Render',desc:'Lines to players'},
  fullBright:{on:false,label:'Full Bright', cat:'Render',desc:'No darkness'},
  antiBan:   {on:true, label:'Anti Ban',    cat:'Safety',desc:'Bypass detection'},
  altGen:    {on:false,label:'Alt Gen',     cat:'Safety',desc:'Generate alt name',isBtn:true}
};
var S = {kaRange:4.5,kaCPS:8,aimSmooth:0.12,speedMult:1.3,aclickCPS:10,espColor:'#00ff88',
  abDelayMin:100,abDelayMax:300,abRotSmooth:0.1,abMaxAPS:5};

// ═══ ALT GEN ═══
var altWords=['Shadow','Dark','Ice','Fire','Storm','Nova','Blaze','Frost','Ghost','Void',
  'Neon','Flux','Bolt','Drift','Edge','Hex','Jinx','Lynx','Onyx','Pixel','Raze','Sage','Vex','Zap'];
function genAltName(){ return altWords[Math.floor(Math.random()*altWords.length)]+altWords[Math.floor(Math.random()*altWords.length)]+Math.floor(Math.random()*999); }
function applyAlt(){
  var name=genAltName();
  var inputs=document.querySelectorAll('input[type="text"],input[placeholder*="name" i],input[placeholder*="Name" i]');
  for(var i=0;i<inputs.length;i++){
    if(inputs[i].offsetParent!==null){
      var ns=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;
      ns.call(inputs[i],name);
      inputs[i].dispatchEvent(new Event('input',{bubbles:true}));
      inputs[i].dispatchEvent(new Event('change',{bubbles:true}));
      break;
    }
  }
  try{localStorage.setItem('playerName',name);localStorage.setItem('bloxd_playerName',name);localStorage.setItem('name',name);}catch(e){}
  dbg('Alt: '+name);
}

// ═══ GAME API ═══
var game = {
  _posIdx:null, _moveIdx:null, _heldIdx:null,
  discoverIndices: function(){
    if(!G.noa||!G.noa.entities) return;
    var vals=Object.values(G.noa.entities), pid=G.pid;
    for(var i=20;i<50;i++){
      if(typeof vals[i]!=='function') continue;
      try{ var r=vals[i](pid); if(r&&r.position&&r.position.length===3){game._posIdx=i;break;} }catch(e){}
    }
    for(var i=20;i<50;i++){
      if(typeof vals[i]!=='function'||i===game._posIdx) continue;
      try{ var r=vals[i](pid); if(r&&(r.running!==undefined||r.maxSpeed!==undefined)){game._moveIdx=i;break;} }catch(e){}
    }
    for(var i=20;i<50;i++){
      if(typeof vals[i]!=='function'||i===game._posIdx||i===game._moveIdx) continue;
      try{ var r=vals[i](pid); if(r&&(r.attributes!==undefined||r.id!==undefined)){game._heldIdx=i;break;} }catch(e){}
    }
    if(!game._posIdx) game._posIdx=28;
    if(!game._moveIdx) game._moveIdx=36;
    if(!game._heldIdx) game._heldIdx=39;
    dbg('idx: pos='+game._posIdx+' mv='+game._moveIdx+' held='+game._heldIdx);
  },
  getPos:function(id){
    if(!G.noa) return null;
    try{ var v=Object.values(G.noa.entities),r=v[game._posIdx||28](id); if(r&&r.position) return r.position; }catch(e){}
    try{ var s=G.noa.entities.getState(id,'position'); if(s&&s.position) return s.position; }catch(e){}
    return null;
  },
  getMove:function(id){
    if(!G.noa) return null;
    try{ return Object.values(G.noa.entities)[game._moveIdx||36](id); }catch(e){}
    try{ return G.noa.entities.getState(id,'movement'); }catch(e){}
    return null;
  },
  getHeldItem:function(id){
    if(!G.noa) return null;
    try{ return Object.values(G.noa.entities)[game._heldIdx||39](id); }catch(e){}
    return null;
  },
  getPhysics:function(id){
    if(!G.noa) return null;
    try{ return G.noa.entities.getState(id,'physics'); }catch(e){}
    return null;
  },
  getItemName:function(id){
    var item=game.getHeldItem(id); if(!item) return '';
    try{ if(item.attributes&&item.attributes.customDisplayName) return item.attributes.customDisplayName; }catch(e){}
    try{ return item.displayName||item.name||String(item.id||''); }catch(e){} return '';
  },
  getPlayers:function(){
    if(!G.noa) return [];
    var me=G.pid, myPos=game.getPos(me); if(!myPos) return [];
    var out=[];
    for(var id=0;id<100;id++){
      if(id===me) continue;
      try{ var pos=game.getPos(id); if(!pos) continue; var d=dist(myPos,pos);
        if(d>0.1&&d<80) out.push({id:id,pos:pos,dist:d}); }catch(e){}
    }
    out.sort(function(a,b){return a.dist-b.dist}); return out;
  },
  click:function(btn){
    var c=document.querySelector('#noa-container')||document.querySelector('#noa-canvas')||document.querySelector('canvas');
    if(!c) return;
    var r=c.getBoundingClientRect(), cx=r.left+r.width/2+rand(-2,2), cy=r.top+r.height/2+rand(-2,2);
    var base={bubbles:true,cancelable:true,clientX:cx,clientY:cy,button:btn,buttons:btn===0?1:2};
    c.dispatchEvent(new PointerEvent('pointerdown',base));
    c.dispatchEvent(new MouseEvent('mousedown',base));
    var delay=M.antiBan.on?rand(25,75):rand(20,40);
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup',base));
      c.dispatchEvent(new MouseEvent('mouseup',base));
    },delay);
  },
  lookAt:function(tpos,mypos){
    if(!G.noa||!G.noa.camera) return;
    var dx=tpos[0]-mypos[0],dy=(tpos[1]+1.6)-(mypos[1]+1.6),dz=tpos[2]-mypos[2];
    var dh=Math.sqrt(dx*dx+dz*dz),yaw=Math.atan2(dx,dz),pitch=-Math.atan2(dy,dh);
    var cam=G.noa.camera,cy2=cam.heading||0,cp=cam.pitch||0;
    var dY=yaw-cy2; while(dY>Math.PI)dY-=2*Math.PI; while(dY<-Math.PI)dY+=2*Math.PI;
    var smooth=M.antiBan.on?S.abRotSmooth:S.aimSmooth;
    cam.heading=cy2+dY*smooth; cam.pitch=cp+(pitch-cp)*smooth;
  }
};

// ═══ INJECTION — 5 methods + debug ═══
function setNoa(noa, method){
  if(G.injected) return false;
  if(!noa||!noa.entities) return false;
  G.noa=noa; G.injected=true; G.method=method;
  G.pid=noa.playerEntity!==undefined?noa.playerEntity:1;
  window.noa=noa;
  dbg('HOOKED: '+method+' pid='+G.pid);
  game.discoverIndices(); updateStatus(); startLoop();
  return true;
}

// 1. webpackChunkbloxd
function hookChunk(){
  try{
    var arr=window.webpackChunkbloxd||self.webpackChunkbloxd;
    if(!arr){dbg('1.chunk: not found');return false;}
    var isNative=false;
    try{isNative=arr.push===Array.prototype.push;}catch(e){}
    dbg('1.chunk: len='+arr.length+' native='+isNative);
    if(isNative){dbg('1.chunk: push is native Array.push — skip');return false;}
    var wp=null;
    arr.push([[Date.now()],{},function(r){wp=r;}]);
    if(!wp){dbg('1.chunk: no require');return false;}
    var cc=0,mc=0;
    try{cc=Object.keys(wp.c||{}).length;}catch(e){}
    try{mc=Object.keys(wp.m||{}).length;}catch(e){}
    dbg('1.chunk: GOT req c='+cc+' m='+mc);
    G.wpRequire=wp;
    return findNoa(wp,'chunk');
  }catch(e){dbg('1.chunk err:'+e.message);return false;}
}

// 2. descriptor scan
function hookDescriptor(){
  try{
    var desc=Object.getOwnPropertyDescriptors(window);
    var keys=Object.keys(desc), candidates=[];
    for(var i=0;i<keys.length;i++){
      try{
        var d=desc[keys[i]]; if(!d||!d.set) continue;
        var str=d.set.toString();
        if(str.indexOf('++')!==-1||str.indexOf('+ +')!==-1||
           str.indexOf('push')!==-1||str.indexOf('webpack')!==-1||
           str.indexOf('Chunk')!==-1||str.indexOf('chunk')!==-1){
          candidates.push(keys[i]);
        }
      }catch(e){}
    }
    if(!candidates.length){dbg('2.desc: 0 matches in '+keys.length+' props');return false;}
    dbg('2.desc: ['+candidates.join(',')+']');
    for(var ci=0;ci<candidates.length;ci++){
      try{
        var wpKey=candidates[ci];
        var a2=window[wpKey]; window[wpKey]=a2; a2=window[wpKey];
        var wp=null;
        a2.push([[Date.now()+ci],{},function(r){wp=r;}]);
        if(wp){dbg('2.desc: GOT req from '+wpKey);G.wpRequire=wp;if(findNoa(wp,'desc'))return true;}
      }catch(e2){}
    }
    dbg('2.desc: none yielded noa'); return false;
  }catch(e){dbg('2.desc err:'+e.message);return false;}
}

// 3. array scan — find any window array with custom push
function hookArrayScan(){
  try{
    var keys=Object.keys(window);
    for(var i=0;i<keys.length;i++){
      try{
        var v=window[keys[i]];
        if(!Array.isArray(v)||v.push===Array.prototype.push) continue;
        dbg('3.arr: custom push on '+keys[i]);
        var wp=null;
        v.push([[Date.now()],{},function(r){wp=r;}]);
        if(wp){dbg('3.arr: GOT req');G.wpRequire=wp;if(findNoa(wp,'arr'))return true;}
      }catch(e){}
    }
    dbg('3.arr: none'); return false;
  }catch(e){dbg('3.arr err:'+e.message);return false;}
}

function findNoa(wp,label){
  var cacheKeys=[];
  try{if(wp.c) cacheKeys=Object.keys(wp.c);}catch(e){}
  dbg(label+': '+cacheKeys.length+' cached');
  for(var i=0;i<cacheKeys.length;i++){
    try{
      var mod=wp.c[cacheKeys[i]], exp=mod&&mod.exports; if(!exp) continue;
      if(exp.entities){if(setNoa(exp,label+'.d'))return true;}
      if(exp.default&&exp.default.entities){if(setNoa(exp.default,label+'.df'))return true;}
      if(typeof exp==='object'){
        var sk=Object.keys(exp);
        for(var j=0;j<sk.length;j++){
          try{var sub=exp[sk[j]];if(sub&&typeof sub==='object'&&sub.entities){if(setNoa(sub,label+'.s'))return true;}}catch(e2){}
        }
      }
    }catch(e){}
  }
  if(wp.m){
    var mk=Object.keys(wp.m),tried=0;
    for(var i=0;i<mk.length;i++){
      if(wp.c&&wp.c[mk[i]])continue;
      try{
        var m2=wp(mk[i]);tried++;if(!m2)continue;
        if(m2.entities){if(setNoa(m2,label+'.r'))return true;}
        if(m2.default&&m2.default.entities){if(setNoa(m2.default,label+'.rd'))return true;}
        if(typeof m2==='object'){
          var sk2=Object.keys(m2);
          for(var j=0;j<sk2.length;j++){
            try{var s2=m2[sk2[j]];if(s2&&typeof s2==='object'&&s2.entities){if(setNoa(s2,label+'.rs'))return true;}}catch(e3){}
          }
        }
      }catch(e){}
    }
    dbg(label+': req '+tried+' uncached — no noa');
  }
  return false;
}

// 4. Function.prototype.call hook
function hookFnCall(){
  try{
    var captured=false;
    var hookedCall=function(thisArg){
      if(!captured){
        for(var i=0;i<Math.min(arguments.length,5);i++){
          try{
            var a=arguments[i];
            if(a&&a.entities&&(a.bloxd||a.camera||a.rendering)){captured=true;setNoa(a,'fn.call');break;}
          }catch(e){}
        }
      }
      return _origCall.apply(this,arguments);
    };
    Function.prototype.call=makeNative(hookedCall,_origCall);
    dbg('4.fn.call installed');
  }catch(e){dbg('4.fn.call err:'+e.message);}
}

// 5. Window + BABYLON scan
function scanWindow(){
  try{if(window.noa&&window.noa.entities)return setNoa(window.noa,'win.noa');}catch(e){}
  // BABYLON scene
  try{
    if(window.BABYLON){
      dbg('5.scan: BABYLON found');
      var eng=BABYLON.Engine.LastCreatedEngine||(BABYLON.Engine.Instances&&BABYLON.Engine.Instances[0]);
      if(eng&&eng.scenes){
        for(var si=0;si<eng.scenes.length;si++){
          var scene=eng.scenes[si];
          if(scene._noa&&scene._noa.entities)return setNoa(scene._noa,'bab._noa');
          if(scene.metadata&&scene.metadata.noa)return setNoa(scene.metadata.noa,'bab.meta');
        }
      }
    }
  }catch(e){}
  // Deep window scan (2 levels)
  try{
    var keys=Object.keys(window);
    for(var i=0;i<keys.length;i++){
      try{
        var v=window[keys[i]];
        if(!v||typeof v!=='object'||v===window||v===document) continue;
        if(v.entities){if(setNoa(v,'win.'+keys[i]))return true;}
        var sk=Object.keys(v);
        for(var j=0;j<Math.min(sk.length,30);j++){
          try{var sub=v[sk[j]];if(sub&&typeof sub==='object'&&sub.entities){if(setNoa(sub,'win2'))return true;}}catch(e2){}
        }
      }catch(e){}
    }
  }catch(e){}
  dbg('5.scan: nothing'); return false;
}

// ═══ LOOP ═══
var loopId=null, lastKA=0, lastAC=0, lastAnch=0, lastCart=0, lastMace=0, origSpd=null, prevY=null;
function startLoop(){if(loopId)return;loopId=setInterval(tick,50);}
function canAttack(){
  if(!M.antiBan.on)return true;
  var now=Date.now();
  if(now-G.attackResetTime>1000){G.attackCount=0;G.attackResetTime=now;}
  if(G.attackCount>=S.abMaxAPS)return false;
  G.attackCount++; return true;
}
function getAtkDelay(){return M.antiBan.on?rand(S.abDelayMin,S.abDelayMax):1000/S.kaCPS;}

function tick(){
  if(!G.noa||!G.injected) return;
  var now=Date.now(), myPos=game.getPos(G.pid); if(!myPos) return;

  if(M.speed.on){try{var mv=game.getMove(G.pid);if(mv){if(origSpd===null)origSpd=mv.maxSpeed;mv.maxSpeed=origSpd*(M.antiBan.on?Math.min(S.speedMult,1.3):S.speedMult);}}catch(e){}}
  else if(origSpd!==null){try{var mv2=game.getMove(G.pid);if(mv2)mv2.maxSpeed=origSpd;}catch(e){}origSpd=null;}
  if(M.autoSprint.on){try{var mv3=game.getMove(G.pid);if(mv3)mv3.running=true;}catch(e){}}
  if(M.infJump.on){try{var ph=game.getPhysics(G.pid);if(ph&&ph.body)ph.body.airborne=false;}catch(e){}}
  if(M.noFall.on){try{var ph2=game.getPhysics(G.pid);if(ph2&&ph2.body&&ph2.body.velocity&&ph2.body.velocity[1]<-0.5)ph2.body.velocity[1]=-0.5;}catch(e){}}
  if(M.antiShake.on){try{if(G.noa.camera)G.noa.camera.currentZoom=G.noa.camera.zoomDistance||0;}catch(e){}}
  if(M.fullBright.on){try{var sc=G.noa.rendering&&G.noa.rendering._scene;if(sc&&window.BABYLON)sc.ambientColor=new BABYLON.Color3(1,1,1);}catch(e){}}

  if(M.autoAnchor.on&&now-lastAnch>500){try{var n=game.getItemName(G.pid).toLowerCase();if(n.indexOf('anchor')!==-1||n.indexOf('crystal')!==-1){game.click(2);lastAnch=now;}}catch(e){}}
  if(M.autoCart.on&&now-lastCart>800){try{var cn=game.getItemName(G.pid).toLowerCase();if(cn.indexOf('cart')!==-1||cn.indexOf('minecart')!==-1){game.click(2);lastCart=now;}}catch(e){}}
  if(M.autoMace.on){try{var mn=game.getItemName(G.pid).toLowerCase();if(mn.indexOf('mace')!==-1){var curY=myPos[1];if(prevY!==null&&prevY-curY>1.5){var pl=game.getPlayers();if(pl.length>0&&pl[0].dist<5&&now-lastMace>200){game.lookAt(pl[0].pos,myPos);game.click(0);lastMace=now;}}prevY=curY;}else prevY=null;}catch(e){}}

  var players=[];
  if(M.killAura.on||M.aimbot.on||M.triggerBot.on) players=game.getPlayers();
  if(M.killAura.on&&players.length>0){var kd=getAtkDelay();if(now-lastKA>=kd&&canAttack()){for(var i=0;i<players.length;i++){if(players[i].dist<=S.kaRange){game.lookAt(players[i].pos,myPos);game.click(0);lastKA=now;break;}}}}
  if(M.aimbot.on&&players.length>0&&players[0].dist<20) game.lookAt(players[0].pos,myPos);
  if(M.triggerBot.on){try{if(G.noa._targetedEntity&&canAttack())game.click(0);}catch(e){}}
  if(M.autoClickL.on){var ad=M.antiBan.on?rand(S.abDelayMin,S.abDelayMax):1000/S.aclickCPS;if(now-lastAC>=ad&&canAttack()){game.click(0);lastAC=now;}}
  if(M.scaffold.on){try{var ph4=game.getPhysics(G.pid);if(ph4&&ph4.body&&ph4.body.velocity&&ph4.body.velocity[1]<-0.1)game.click(2);}catch(e){}}
}

// ═══ ESP ═══
var espCvs=null,espCtx=null,espAnim=null;
function startESP(){if(espCvs)return;espCvs=document.createElement('canvas');espCvs.style.cssText='position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:999998';document.body.appendChild(espCvs);espCtx=espCvs.getContext('2d');espDraw();}
function stopESP(){if(espAnim)cancelAnimationFrame(espAnim);if(espCvs)espCvs.remove();espCvs=null;espCtx=null;espAnim=null;}
function espDraw(){
  if(!M.esp.on&&!M.tracers.on){stopESP();return;}
  espAnim=requestAnimationFrame(espDraw);
  espCvs.width=window.innerWidth;espCvs.height=window.innerHeight;
  espCtx.clearRect(0,0,espCvs.width,espCvs.height);
  if(!G.injected)return;
  var pl=game.getPlayers(),mp=game.getPos(G.pid);if(!mp)return;
  for(var i=0;i<pl.length;i++){
    var p=pl[i],sp=w2s(p.pos,mp);if(!sp)continue;
    if(M.esp.on){var h=90/Math.max(p.dist,1),w=h*0.5;espCtx.strokeStyle=S.espColor;espCtx.lineWidth=2;espCtx.strokeRect(sp.x-w/2,sp.y-h,w,h);espCtx.fillStyle='#fff';espCtx.font='11px monospace';espCtx.textAlign='center';espCtx.fillText(Math.round(p.dist)+'m',sp.x,sp.y+12);}
    if(M.tracers.on){espCtx.beginPath();espCtx.moveTo(espCvs.width/2,espCvs.height);espCtx.lineTo(sp.x,sp.y);espCtx.strokeStyle='rgba(0,255,136,0.4)';espCtx.lineWidth=1;espCtx.stroke();}
  }
}
function w2s(wp,mp){
  if(!G.noa||!G.noa.camera)return null;
  var dx=wp[0]-mp[0],dy=wp[1]-mp[1],dz=wp[2]-mp[2],cam=G.noa.camera,yaw=cam.heading||0,pitch=cam.pitch||0;
  var rx=dx*Math.cos(-yaw)-dz*Math.sin(-yaw),rz=dx*Math.sin(-yaw)+dz*Math.cos(-yaw);
  var ry=dy*Math.cos(-pitch)-rz*Math.sin(-pitch),rz2=dy*Math.sin(-pitch)+rz*Math.cos(-pitch);
  if(rz2<=0.1)return null;
  var fov=70,asp=window.innerWidth/window.innerHeight,sc=1/Math.tan(fov/2*Math.PI/180);
  var sx=(rx*sc/rz2/asp+1)*window.innerWidth/2,sy=(-ry*sc/rz2+1)*window.innerHeight/2;
  if(sx<-50||sx>window.innerWidth+50||sy<-50||sy>window.innerHeight+50)return null;
  return{x:sx,y:sy};
}

// ═══ UI ═══
var panel,statusEl,curCat='Combat';
function createUI(){
  var old=document.getElementById('bx-p');if(old)old.remove();
  var s=document.createElement('style');
  s.textContent='#bx-p{position:fixed!important;top:60px!important;right:8px!important;width:220px!important;background:rgba(12,12,22,0.93)!important;border:1px solid rgba(0,255,136,0.25)!important;border-radius:12px!important;z-index:2147483647!important;font-family:system-ui,sans-serif!important;color:#ddd!important;font-size:13px!important;overflow:hidden!important;touch-action:none!important;backdrop-filter:blur(8px)!important;box-shadow:0 4px 20px rgba(0,0,0,0.6)!important;user-select:none!important}'
    +'#bx-p *{box-sizing:border-box!important;margin:0!important;padding:0!important}'
    +'.bxH{display:flex!important;align-items:center!important;justify-content:space-between!important;padding:10px 12px!important;background:rgba(0,255,136,0.08)!important;cursor:move!important}'
    +'.bxH span{font-weight:700!important;font-size:14px!important;color:#0f8!important}'
    +'#bx-st{padding:5px 12px!important;font-size:11px!important;color:#888!important;border-bottom:1px solid rgba(255,255,255,0.05)!important}'
    +'#bx-dbg{padding:4px 8px!important;font-size:9px!important;color:#666!important;font-family:monospace!important;white-space:pre-wrap!important;word-break:break-all!important;max-height:100px!important;overflow-y:auto!important;background:rgba(0,0,0,0.3)!important;border-bottom:1px solid rgba(255,255,255,0.05)!important;display:none!important}'
    +'#bx-p.showDbg #bx-dbg{display:block!important}'
    +'#bx-tabs{display:flex!important;padding:3px!important;gap:2px!important;border-bottom:1px solid rgba(255,255,255,0.05)!important;flex-wrap:wrap!important}'
    +'.bxT{flex:1!important;padding:5px 0!important;text-align:center!important;font-size:10px!important;border-radius:6px!important;cursor:pointer!important;color:#888!important;background:0 0!important;border:0!important;min-width:46px!important}'
    +'.bxT.a{background:rgba(0,255,136,0.12)!important;color:#0f8!important}'
    +'#bx-ms{padding:4px 6px 8px!important;max-height:260px!important;overflow-y:auto!important}'
    +'.bxM{display:flex!important;align-items:center!important;justify-content:space-between!important;padding:6px 8px!important;margin:2px 0!important;border-radius:8px!important;background:rgba(255,255,255,0.03)!important}'
    +'.bxMi{flex:1!important}.bxMn{font-size:12px!important;font-weight:600!important;color:#ddd!important}'
    +'.bxMd{font-size:10px!important;color:#666!important;margin-top:1px!important}'
    +'.bxG{width:38px!important;height:20px!important;border-radius:10px!important;background:rgba(255,255,255,0.1)!important;cursor:pointer!important;position:relative!important;transition:background .2s!important;flex-shrink:0!important;margin-left:6px!important;border:0!important}'
    +'.bxG.on{background:rgba(0,255,136,0.5)!important}'
    +'.bxG::after{content:""!important;position:absolute!important;top:2px!important;left:2px!important;width:16px!important;height:16px!important;border-radius:50%!important;background:#fff!important;transition:transform .2s!important}.bxG.on::after{transform:translateX(18px)!important}'
    +'.bxMin{background:0 0!important;border:0!important;color:#888!important;font-size:16px!important;cursor:pointer!important;padding:0 3px!important}'
    +'#bx-ms::-webkit-scrollbar{width:3px!important}#bx-ms::-webkit-scrollbar-thumb{background:rgba(0,255,136,0.3)!important;border-radius:2px!important}'
    +'.bxC #bx-tabs,.bxC #bx-ms,.bxC #bx-st,.bxC #bx-dbg{display:none!important}';
  document.head.appendChild(s);

  panel=document.createElement('div');panel.id='bx-p';
  var hdr=document.createElement('div');hdr.className='bxH';
  hdr.innerHTML='<span>BX v4.2</span>';
  // Debug toggle
  var db=document.createElement('button');db.className='bxMin';db.textContent='?';db.title='Toggle debug';
  db.onclick=function(e){e.stopPropagation();panel.classList.toggle('showDbg');};
  hdr.appendChild(db);
  // Minimize
  var mb=document.createElement('button');mb.className='bxMin';mb.textContent='−';
  mb.onclick=function(e){e.stopPropagation();panel.classList.toggle('bxC');mb.textContent=panel.classList.contains('bxC')?'+':'−';};
  hdr.appendChild(mb);
  panel.appendChild(hdr);

  statusEl=document.createElement('div');statusEl.id='bx-st';
  statusEl.textContent='Injecting...';panel.appendChild(statusEl);

  // Debug log area (hidden by default, tap ? to show)
  var dbgEl=document.createElement('div');dbgEl.id='bx-dbg';
  dbgEl.textContent='(debug log)';panel.appendChild(dbgEl);

  var tabs=document.createElement('div');tabs.id='bx-tabs';
  ['Combat','Move','Render','Safety'].forEach(function(cat){
    var t=document.createElement('button');t.className='bxT'+(cat===curCat?' a':'');t.textContent=cat;
    t.onclick=function(){curCat=cat;tabs.querySelectorAll('.bxT').forEach(function(b){b.classList.remove('a')});t.classList.add('a');renderMods();};
    tabs.appendChild(t);
  });
  panel.appendChild(tabs);
  var ms=document.createElement('div');ms.id='bx-ms';panel.appendChild(ms);
  document.body.appendChild(panel);renderMods();makeDrag(panel,hdr);
}

function renderMods(){
  var el=document.getElementById('bx-ms');if(!el)return;el.innerHTML='';
  var keys=Object.keys(M);
  for(var i=0;i<keys.length;i++){
    var k=keys[i],m=M[k];if(m.cat!==curCat)continue;
    var row=document.createElement('div');row.className='bxM';
    var info=document.createElement('div');info.className='bxMi';
    info.innerHTML='<div class="bxMn">'+m.label+'</div><div class="bxMd">'+m.desc+'</div>';
    row.appendChild(info);
    if(m.isBtn){
      var ab=document.createElement('button');
      ab.style.cssText='background:rgba(0,255,136,0.2)!important;color:#0f8!important;border:1px solid rgba(0,255,136,0.3)!important;border-radius:6px!important;padding:4px 10px!important;font-size:11px!important;cursor:pointer!important;flex-shrink:0!important';
      ab.textContent='GO';
      (function(key){ab.onclick=function(){if(key==='altGen')applyAlt();};})(k);
      row.appendChild(ab);
    } else {
      var btn=document.createElement('button');btn.className='bxG'+(m.on?' on':'');
      (function(key,b){b.onclick=function(){M[key].on=!M[key].on;b.classList.toggle('on',M[key].on);
        if(key==='esp'||key==='tracers'){if(M.esp.on||M.tracers.on)startESP();else stopESP();}
      };})(k,btn);
      row.appendChild(btn);
    }
    el.appendChild(row);
  }
}

function updateStatus(msg){
  if(!statusEl)return;
  if(msg){statusEl.textContent=msg;return;}
  if(G.injected){statusEl.textContent='✓ '+G.method+' | #'+G.pid;statusEl.style.color='#0f8';}
}

function makeDrag(el,handle){
  var sx,sy,ox,oy,dragging=false;
  function start(e){dragging=true;var t=e.touches?e.touches[0]:e;sx=t.clientX;sy=t.clientY;ox=el.offsetLeft;oy=el.offsetTop;e.preventDefault();}
  function move(e){if(!dragging)return;var t=e.touches?e.touches[0]:e;el.style.left=(ox+t.clientX-sx)+'px';el.style.top=(oy+t.clientY-sy)+'px';el.style.right='auto';}
  function end(){dragging=false;}
  handle.addEventListener('touchstart',start,{passive:false});
  handle.addEventListener('mousedown',start);
  document.addEventListener('touchmove',move,{passive:false});
  document.addEventListener('mousemove',move);
  document.addEventListener('touchend',end);
  document.addEventListener('mouseup',end);
}

// ═══ BOOT ═══
function boot(){
  createUI();
  hookFnCall();
  dbg('boot: starting injection');

  var attempts=0, maxAttempts=60;
  function tryInject(){
    attempts++;
    if(G.injected) return;
    updateStatus('Injecting ('+attempts+'/'+maxAttempts+')');

    if(hookChunk()) return;
    if(hookDescriptor()) return;
    if(hookArrayScan()) return;
    if(scanWindow()) return;

    if(attempts<maxAttempts){
      setTimeout(tryInject,500);
    } else {
      updateStatus('✗ Failed');
      statusEl.style.color='#f44';
      dbg('FAILED after '+maxAttempts+' attempts. Tap ? for log');
      // Show debug automatically on failure
      panel.classList.add('showDbg');
    }
  }
  setTimeout(tryInject,300);
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
else boot();
})();
