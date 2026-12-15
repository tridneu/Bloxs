// BX Client v4.4 - Bloxd.io
// Diagnostic + BABYLON/canvas/prototype approach
(function(){
'use strict';
if(window.__bx44) return;
window.__bx44 = true;

var _origCall = Function.prototype.call;
var _origApply = Function.prototype.apply;
var _origToString = Function.prototype.toString;
var _origRAF = window.requestAnimationFrame;

function makeNative(fn, original) {
  return new Proxy(fn, {
    apply: function(t,ctx,args){ return Reflect.apply(t,ctx,args); },
    get: function(t,prop){
      if(prop==='toString') return function(){ return _origToString.call(original||t); };
      return Reflect.get(t,prop);
    }
  });
}

// CORE
var G = { noa:null, injected:false, method:'', pid:1, attackCount:0, attackResetTime:0 };
function dist(a,b){ if(!a||!b)return Infinity; var dx=a[0]-b[0],dy=a[1]-b[1],dz=a[2]-b[2]; return Math.sqrt(dx*dx+dy*dy+dz*dz); }
function rand(mn,mx){ return mn+Math.random()*(mx-mn); }

// DEBUG LOG
var dbgLog = [];
function dbg(msg) {
  console.log('[BX] '+msg);
  dbgLog.push(msg);
  if(dbgLog.length>25) dbgLog.shift();
  var el=document.getElementById('bx-dbg');
  if(el){ el.textContent=dbgLog.join('\n'); el.scrollTop=el.scrollHeight; }
}

// MODULES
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

// ALT GEN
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

// --- NOA DETECTION ---
function isNoa(obj){
  if(!obj||typeof obj!=='object') return false;
  var keys;
  try{ keys=Object.getOwnPropertyNames(obj); }catch(e){ try{keys=Object.keys(obj);}catch(e2){return false;} }
  // Classic: has entities
  for(var i=0;i<keys.length;i++){
    try{
      var v=obj[keys[i]];
      if(v&&typeof v==='object'&&typeof v.getState==='function') return true;
      if(v&&typeof v==='object'&&v.components&&typeof v.components==='object') return true;
    }catch(e){}
  }
  // Shape: camera+rendering+world or similar
  var score=0;
  var kset={};
  for(var i=0;i<keys.length;i++) kset[keys[i]]=1;
  if(kset.camera) score++;
  if(kset.rendering) score++;
  if(kset.world) score++;
  if(kset.inputs) score++;
  if(kset.entities) score++;
  if(kset.playerEntity) score++;
  if(kset.container) score++;
  if(kset._targetedEntity!==undefined) score++;
  return score>=2;
}

function findEntities(noa){
  if(!noa) return null;
  var keys;
  try{keys=Object.getOwnPropertyNames(noa);}catch(e){try{keys=Object.keys(noa);}catch(e2){return null;}}
  for(var i=0;i<keys.length;i++){
    try{
      var v=noa[keys[i]];
      if(!v||typeof v!=='object') continue;
      if(typeof v.getState==='function') return v;
      if(typeof v.getData==='function') return v;
      if(v.components&&typeof v.components==='object') return v;
    }catch(e){}
  }
  return null;
}

// GAME API
var game = {
  _posIdx:null, _moveIdx:null, _heldIdx:null, _entMgr:null,
  discoverIndices: function(){
    var ent = game._entMgr; if(!ent) return;
    var vals;try{vals=Object.values(ent);}catch(e){return;}
    var pid=G.pid;
    for(var i=0;i<vals.length;i++){
      if(typeof vals[i]!=='function') continue;
      try{var r=vals[i](pid);if(r&&r.position&&r.position.length===3){game._posIdx=i;break;}}catch(e){}
    }
    for(var i=0;i<vals.length;i++){
      if(typeof vals[i]!=='function'||i===game._posIdx) continue;
      try{var r=vals[i](pid);if(r&&(r.running!==undefined||r.maxSpeed!==undefined)){game._moveIdx=i;break;}}catch(e){}
    }
    for(var i=0;i<vals.length;i++){
      if(typeof vals[i]!=='function'||i===game._posIdx||i===game._moveIdx) continue;
      try{var r=vals[i](pid);if(r&&(r.attributes!==undefined||r.id!==undefined)){game._heldIdx=i;break;}}catch(e){}
    }
    dbg('idx pos='+game._posIdx+' mv='+game._moveIdx+' held='+game._heldIdx);
  },
  getPos:function(id){
    var ent=game._entMgr;if(!ent)return null;
    if(game._posIdx!==null){try{return Object.values(ent)[game._posIdx](id).position;}catch(e){}}
    try{var s=ent.getState?ent.getState(id,'position'):null;if(s)return s.position;}catch(e){}
    return null;
  },
  getMove:function(id){
    var ent=game._entMgr;if(!ent)return null;
    if(game._moveIdx!==null){try{return Object.values(ent)[game._moveIdx](id);}catch(e){}}
    try{return ent.getState?ent.getState(id,'movement'):null;}catch(e){}
    return null;
  },
  getHeldItem:function(id){
    var ent=game._entMgr;if(!ent)return null;
    if(game._heldIdx!==null){try{return Object.values(ent)[game._heldIdx](id);}catch(e){}}
    return null;
  },
  getPhysics:function(id){
    var ent=game._entMgr;if(!ent)return null;
    try{return ent.getState?ent.getState(id,'physics'):null;}catch(e){}
    return null;
  },
  getItemName:function(id){
    var item=game.getHeldItem(id);if(!item)return '';
    try{if(item.attributes&&item.attributes.customDisplayName)return item.attributes.customDisplayName;}catch(e){}
    try{return item.displayName||item.name||'';}catch(e){}return '';
  },
  getPlayers:function(){
    if(!G.noa)return [];
    var me=G.pid,myPos=game.getPos(me);if(!myPos)return [];
    var out=[];
    for(var id=0;id<100;id++){
      if(id===me)continue;
      try{var pos=game.getPos(id);if(!pos)continue;var d=dist(myPos,pos);
        if(d>0.1&&d<80)out.push({id:id,pos:pos,dist:d});}catch(e){}
    }
    out.sort(function(a,b){return a.dist-b.dist});return out;
  },
  click:function(btn){
    var c=document.querySelector('canvas');if(!c)return;
    var r=c.getBoundingClientRect(),cx=r.left+r.width/2+rand(-2,2),cy=r.top+r.height/2+rand(-2,2);
    var base={bubbles:true,cancelable:true,clientX:cx,clientY:cy,button:btn,buttons:btn===0?1:2};
    c.dispatchEvent(new PointerEvent('pointerdown',base));
    c.dispatchEvent(new MouseEvent('mousedown',base));
    setTimeout(function(){
      c.dispatchEvent(new PointerEvent('pointerup',base));
      c.dispatchEvent(new MouseEvent('mouseup',base));
    },M.antiBan.on?rand(25,75):rand(20,40));
  },
  lookAt:function(tpos,mypos){
    if(!G.noa||!G.noa.camera)return;
    var dx=tpos[0]-mypos[0],dy=(tpos[1]+1.6)-(mypos[1]+1.6),dz=tpos[2]-mypos[2];
    var dh=Math.sqrt(dx*dx+dz*dz),yaw=Math.atan2(dx,dz),pitch=-Math.atan2(dy,dh);
    var cam=G.noa.camera,cy2=cam.heading||0,cp=cam.pitch||0;
    var dY=yaw-cy2;while(dY>Math.PI)dY-=2*Math.PI;while(dY<-Math.PI)dY+=2*Math.PI;
    var smooth=M.antiBan.on?S.abRotSmooth:S.aimSmooth;
    cam.heading=cy2+dY*smooth;cam.pitch=cp+(pitch-cp)*smooth;
  }
};

// --- INJECTION ---
function setNoa(noa, method){
  if(G.injected) return false;
  G.noa=noa; G.injected=true; G.method=method;
  G.pid=typeof noa.playerEntity==='number'?noa.playerEntity:1;
  window.noa=noa;
  game._entMgr=findEntities(noa);
  dbg('HOOKED: '+method+' pid='+G.pid);
  dbg('ent: '+(game._entMgr?'YES':'NO'));
  game.discoverIndices(); updateStatus(); startLoop();
  return true;
}

// === DIAGNOSTIC: dump what we see ===
function diagnose(){
  // Check key globals
  var globals=['BABYLON','noa','bloxd','game','engine','scene','app','noaEngine','__noa'];
  var found=[];
  for(var i=0;i<globals.length;i++){
    try{if(window[globals[i]])found.push(globals[i]);}catch(e){}
  }
  dbg('globals: '+(found.length?found.join(','):'none'));

  // Check canvases
  var canvases=document.querySelectorAll('canvas');
  dbg('canvas: '+canvases.length);
  for(var ci=0;ci<canvases.length;ci++){
    var c=canvases[ci];
    var cKeys=[];
    try{
      var allK=Object.getOwnPropertyNames(c);
      for(var ki=0;ki<allK.length;ki++){
        // Skip standard canvas props
        if(['width','height','__zone_symbol__','__event','style','class'].some(function(s){return allK[ki].indexOf(s)!==-1;})) continue;
        cKeys.push(allK[ki]);
      }
    }catch(e){}
    if(cKeys.length) dbg('canvas['+ci+'] props: '+cKeys.slice(0,10).join(','));

    // Check __babylonData, __noa, etc
    try{if(c.__babylonData) dbg('canvas __babylonData found!');}catch(e){}
    try{
      var eng3d=c.getContext('webgl2')||c.getContext('webgl');
      if(eng3d){
        var eKeys=[];
        try{var ek=Object.getOwnPropertyNames(eng3d);
          for(var ei=0;ei<ek.length;ei++){
            if(ek[ei].length>3&&ek[ei][0]!=='_'&&typeof eng3d[ek[ei]]==='object'&&eng3d[ek[ei]]!==null) eKeys.push(ek[ei]);
          }
        }catch(e){}
        if(eKeys.length) dbg('gl custom: '+eKeys.slice(0,5).join(','));
      }
    }catch(e){}
  }

  // BABYLON deep check
  try{
    if(window.BABYLON){
      dbg('BABYLON exists');
      var eng=null;
      try{eng=BABYLON.Engine.LastCreatedEngine;}catch(e){}
      if(!eng)try{eng=BABYLON.Engine.Instances&&BABYLON.Engine.Instances[0];}catch(e){}
      if(eng){
        dbg('BAB engine: scenes='+((eng.scenes&&eng.scenes.length)||0));
        if(eng.scenes){
          for(var si=0;si<eng.scenes.length;si++){
            var scene=eng.scenes[si];
            var sKeys=Object.getOwnPropertyNames(scene);
            var interesting=[];
            for(var ski=0;ski<sKeys.length;ski++){
              try{
                var sv=scene[sKeys[ski]];
                if(sv&&typeof sv==='object'&&sv!==scene&&sKeys[ski][0]==='_'){
                  if(isNoa(sv)){dbg('BAB scene.'+sKeys[ski]+' IS NOA');return setNoa(sv,'bab.'+sKeys[ski]);}
                  interesting.push(sKeys[ski]);
                }
              }catch(e){}
            }
            if(interesting.length) dbg('scene privates: '+interesting.slice(0,8).join(','));
            // Check scene metadata
            if(scene.metadata){
              dbg('scene.metadata keys: '+Object.keys(scene.metadata).slice(0,5).join(','));
              if(isNoa(scene.metadata)) return setNoa(scene.metadata,'bab.meta');
              var mk=Object.keys(scene.metadata);
              for(var mi=0;mi<mk.length;mi++){
                try{var mv=scene.metadata[mk[mi]];if(mv&&isNoa(mv))return setNoa(mv,'bab.meta.'+mk[mi]);}catch(e){}
              }
            }
          }
        }
      } else dbg('BAB no engine');
    } else dbg('no BABYLON');
  }catch(e){dbg('BAB err:'+e.message);}
}

// Dump webpack module export summaries
function dumpModules(wp, label){
  var mk=[];
  try{mk=Object.keys(wp.m||{});}catch(e){return;}
  var interesting=[], hasCamera=0, hasEntities=0, bigObj=0;
  for(var i=0;i<mk.length;i++){
    try{
      var m=wp(mk[i]);
      if(!m||typeof m!=='object') continue;
      var k=Object.getOwnPropertyNames(m);
      if(k.length<2) continue;
      bigObj++;
      // Check for noa-like keys anywhere
      var kStr=k.join(',');
      if(kStr.indexOf('camera')!==-1) hasCamera++;
      if(kStr.indexOf('entities')!==-1||kStr.indexOf('getState')!==-1) hasEntities++;
      // Deep check
      if(isNoa(m)){dbg(label+' mod '+mk[i]+' IS NOA');return setNoa(m,label+'.m.'+mk[i]);}
      // Check sub-properties
      for(var j=0;j<k.length;j++){
        try{
          var sub=m[k[j]];
          if(sub&&typeof sub==='object'&&sub!==m&&sub!==window){
            if(isNoa(sub)){dbg(label+' sub '+mk[i]+'.'+k[j]+' IS NOA');return setNoa(sub,label+'.s');}
            // Level 3
            var sk=Object.getOwnPropertyNames(sub);
            for(var si=0;si<Math.min(sk.length,20);si++){
              try{var s3=sub[sk[si]];if(s3&&typeof s3==='object'&&isNoa(s3))return setNoa(s3,label+'.d');}catch(e3){}
            }
          }
        }catch(e2){}
      }
      // Log interesting modules (with many keys)
      if(k.length>=5) interesting.push(mk[i]+':'+k.length+'k['+k.slice(0,4).join(',')+']');
    }catch(e){}
  }
  dbg(label+': obj='+bigObj+' cam='+hasCamera+' ent='+hasEntities);
  if(interesting.length) dbg(label+' big: '+interesting.slice(0,5).join(' | '));
  return false;
}

// Method: array scan for custom push
function hookArrayScan(){
  var keys=Object.keys(window), found=[];
  for(var i=0;i<keys.length;i++){
    try{
      var v=window[keys[i]];
      if(Array.isArray(v)&&v.push!==Array.prototype.push) found.push(keys[i]);
    }catch(e){}
  }
  if(!found.length){dbg('arr: none');return false;}
  dbg('arr: ['+found.join(',')+']');
  for(var fi=0;fi<found.length;fi++){
    if(found[fi]==='dataLayer'||found[fi]==='__VM') continue; // skip analytics
    try{
      var arr=window[found[fi]],wp=null;
      arr.push([[Date.now()+fi],{},function(r){wp=r;}]);
      if(!wp) continue;
      dbg('arr req from '+found[fi]);
      var cc=0,mc=0;
      try{cc=Object.keys(wp.c||{}).length;}catch(e){}
      try{mc=Object.keys(wp.m||{}).length;}catch(e){}
      dbg(found[fi]+': c='+cc+' m='+mc);
      if(dumpModules(wp,found[fi])) return true;
    }catch(e){}
  }
  dbg('arr: none yielded noa');return false;
}

// Method: fn.call + fn.apply hooks
function hookFnCallApply(){
  try{
    var hookedCall=function(thisArg){
      if(!G.injected && thisArg && typeof thisArg==='object'){
        try{if(isNoa(thisArg))setNoa(thisArg,'call.this');}catch(e){}
      }
      if(!G.injected){
        for(var i=1;i<Math.min(arguments.length,5);i++){
          try{var a=arguments[i];if(a&&typeof a==='object'&&isNoa(a))setNoa(a,'call.arg'+i);}catch(e){}
        }
      }
      return _origCall.apply(this,arguments);
    };
    Function.prototype.call=makeNative(hookedCall,_origCall);

    var hookedApply=function(thisArg,args){
      if(!G.injected && thisArg && typeof thisArg==='object'){
        try{if(isNoa(thisArg))setNoa(thisArg,'apply.this');}catch(e){}
      }
      if(!G.injected && args){
        for(var i=0;i<Math.min(args.length,5);i++){
          try{var a=args[i];if(a&&typeof a==='object'&&isNoa(a))setNoa(a,'apply.arg'+i);}catch(e){}
        }
      }
      return _origApply.call(this,thisArg,args);
    };
    Function.prototype.apply=makeNative(hookedApply,_origApply);
    dbg('fn hooks installed');
  }catch(e){dbg('fn hook err:'+e.message);}
}

// Method: rAF hook that scans after each frame
function hookRAF(){
  var scanCount=0;
  var hookedRAF=function(cb){
    if(!G.injected && scanCount<200){
      var wrappedCb=function(ts){
        cb(ts);
        if(!G.injected && scanCount%20===0) scanWindowDeep();
        scanCount++;
      };
      return _origRAF.call(window,wrappedCb);
    }
    return _origRAF.call(window,cb);
  };
  window.requestAnimationFrame=makeNative(hookedRAF,_origRAF);
  dbg('rAF hook installed');
}

// Deep window scan
function scanWindowDeep(){
  if(G.injected) return false;
  var skip={document:1,location:1,navigator:1,performance:1,chrome:1,caches:1,cookieStore:1,
    localStorage:1,sessionStorage:1,indexedDB:1,crypto:1,speechSynthesis:1,visualViewport:1,
    screen:1,history:1,scheduler:1,BABYLON:1,dataLayer:1,__bx44:1,__VM:1};
  var keys;
  try{keys=Object.getOwnPropertyNames(window);}catch(e){try{keys=Object.keys(window);}catch(e2){return false;}}
  for(var i=0;i<keys.length;i++){
    if(skip[keys[i]]) continue;
    try{
      var v=window[keys[i]];
      if(!v||typeof v!=='object'||v===window) continue;
      if(isNoa(v)) return setNoa(v,'win.'+keys[i]);
      var sk;try{sk=Object.getOwnPropertyNames(v);}catch(e2){continue;}
      for(var j=0;j<Math.min(sk.length,40);j++){
        try{
          var s2=v[sk[j]];
          if(!s2||typeof s2!=='object'||s2===window||s2===v) continue;
          if(isNoa(s2)) return setNoa(s2,'win2.'+keys[i]+'.'+sk[j]);
          var sk3;try{sk3=Object.getOwnPropertyNames(s2);}catch(e3){continue;}
          for(var k=0;k<Math.min(sk3.length,20);k++){
            try{var s3=s2[sk3[k]];if(s3&&typeof s3==='object'&&isNoa(s3))return setNoa(s3,'win3');}catch(e4){}
          }
        }catch(e2){}
      }
    }catch(e){}
  }
  // BABYLON check
  try{
    if(window.BABYLON){
      var eng=BABYLON.Engine.LastCreatedEngine||(BABYLON.Engine.Instances&&BABYLON.Engine.Instances[0]);
      if(eng&&eng.scenes){
        for(var si=0;si<eng.scenes.length;si++){
          var scene=eng.scenes[si];
          var sKeys;try{sKeys=Object.getOwnPropertyNames(scene);}catch(e){continue;}
          for(var ski=0;ski<sKeys.length;ski++){
            try{var sv=scene[sKeys[ski]];if(sv&&typeof sv==='object'&&isNoa(sv))return setNoa(sv,'bab.'+sKeys[ski]);}catch(e){}
          }
        }
      }
    }
  }catch(e){}
  return false;
}

// LOOP
var loopId=null,lastKA=0,lastAC=0,lastAnch=0,lastCart=0,lastMace=0,origSpd=null,prevY=null;
function startLoop(){if(loopId)return;loopId=setInterval(tick,50);}
function canAttack(){
  if(!M.antiBan.on)return true;
  var now=Date.now();
  if(now-G.attackResetTime>1000){G.attackCount=0;G.attackResetTime=now;}
  if(G.attackCount>=S.abMaxAPS)return false;
  G.attackCount++;return true;
}
function getAtkDelay(){return M.antiBan.on?rand(S.abDelayMin,S.abDelayMax):1000/S.kaCPS;}

function tick(){
  if(!G.noa||!G.injected)return;
  var now=Date.now(),myPos=game.getPos(G.pid);if(!myPos)return;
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
  if(M.killAura.on||M.aimbot.on||M.triggerBot.on)players=game.getPlayers();
  if(M.killAura.on&&players.length>0){var kd=getAtkDelay();if(now-lastKA>=kd&&canAttack()){for(var i=0;i<players.length;i++){if(players[i].dist<=S.kaRange){game.lookAt(players[i].pos,myPos);game.click(0);lastKA=now;break;}}}}
  if(M.aimbot.on&&players.length>0&&players[0].dist<20)game.lookAt(players[0].pos,myPos);
  if(M.triggerBot.on){try{if(G.noa._targetedEntity&&canAttack())game.click(0);}catch(e){}}
  if(M.autoClickL.on){var ad=M.antiBan.on?rand(S.abDelayMin,S.abDelayMax):1000/S.aclickCPS;if(now-lastAC>=ad&&canAttack()){game.click(0);lastAC=now;}}
  if(M.scaffold.on){try{var ph4=game.getPhysics(G.pid);if(ph4&&ph4.body&&ph4.body.velocity&&ph4.body.velocity[1]<-0.1)game.click(2);}catch(e){}}
}

// ESP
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

// UI
var panel,statusEl,curCat='Combat';
function createUI(){
  var old=document.getElementById('bx-p');if(old)old.remove();
  var s=document.createElement('style');
  s.textContent='#bx-p{position:fixed!important;top:60px!important;right:8px!important;width:220px!important;background:rgba(12,12,22,0.93)!important;border:1px solid rgba(0,255,136,0.25)!important;border-radius:12px!important;z-index:2147483647!important;font-family:system-ui,sans-serif!important;color:#ddd!important;font-size:13px!important;overflow:hidden!important;touch-action:none!important;backdrop-filter:blur(8px)!important;box-shadow:0 4px 20px rgba(0,0,0,0.6)!important;user-select:none!important}'
    +'#bx-p *{box-sizing:border-box!important;margin:0!important;padding:0!important}'
    +'.bxH{display:flex!important;align-items:center!important;justify-content:space-between!important;padding:10px 12px!important;background:rgba(0,255,136,0.08)!important;cursor:move!important}'
    +'.bxH span{font-weight:700!important;font-size:14px!important;color:#0f8!important}'
    +'#bx-st{padding:5px 12px!important;font-size:11px!important;color:#888!important;border-bottom:1px solid rgba(255,255,255,0.05)!important}'
    +'#bx-dbg{padding:4px 8px!important;font-size:9px!important;color:#666!important;font-family:monospace!important;white-space:pre-wrap!important;word-break:break-all!important;max-height:140px!important;overflow-y:auto!important;background:rgba(0,0,0,0.3)!important;border-bottom:1px solid rgba(255,255,255,0.05)!important;display:none!important}'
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
    +'#bx-ms::-webkit-scrollbar{width:3px!important}#bx-ms::-webkit-scrollbar-thumb{background:rgba(0,255,136,0.3)!important;border-radius:2px!important}';
  document.head.appendChild(s);

  panel=document.createElement('div');panel.id='bx-p';panel.classList.add('showDbg');
  var hdr=document.createElement('div');hdr.className='bxH';
  hdr.innerHTML='<span>BX v4.4</span>';
  var db=document.createElement('button');db.className='bxMin';db.textContent='?';
  db.onclick=function(e){e.stopPropagation();panel.classList.toggle('showDbg');};
  hdr.appendChild(db);
  var mb=document.createElement('button');mb.className='bxMin';mb.textContent='-';
  mb.onclick=function(e){e.stopPropagation();panel.classList.toggle('bxC');mb.textContent=panel.classList.contains('bxC')?'+':'-';};
  hdr.appendChild(mb);
  panel.appendChild(hdr);

  statusEl=document.createElement('div');statusEl.id='bx-st';
  statusEl.textContent='Diagnosing...';panel.appendChild(statusEl);

  var dbgEl=document.createElement('div');dbgEl.id='bx-dbg';panel.appendChild(dbgEl);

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
  if(G.injected){statusEl.textContent='OK '+G.method+' | #'+G.pid;statusEl.style.color='#0f8';}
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

// BOOT
function boot(){
  createUI();
  hookFnCallApply();
  hookRAF();
  dbg('boot: start');

  // Run diagnostics first
  setTimeout(function(){
    diagnose();
    // Then try webpack
    if(!G.injected) hookArrayScan();
    // Then keep scanning
    if(!G.injected){
      var attempts=0;
      var retry=setInterval(function(){
        attempts++;
        if(G.injected){clearInterval(retry);return;}
        updateStatus('Scan '+attempts+'/30');
        scanWindowDeep();
        if(attempts>=30){
          clearInterval(retry);
          updateStatus('X Failed - see log');
          statusEl.style.color='#f44';
          dbg('FAILED 30 scans');
        }
      },1000);
    }
  },800);
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot);
else boot();
})();
