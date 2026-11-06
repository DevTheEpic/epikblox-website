import {bounded} from './asset-loading.js';
import {loadWaterNormals} from './classic-water.js';
import {warmAvatar} from './avatar-readiness.js';
import {createCameraBodyCheck} from './camera-body-check.js';
import {createClassicSettings} from './classic-settings.js';
import {createClassicCameraControls} from './classic-camera-controls.js';
import {createClassicCapture} from './classic-capture.js?v=4';
import {createCameraObstruction,aimFromMuzzle} from './camera-obstruction.js';
import {createGameConnection,CONNECTION_OPEN,CONNECTION_CONNECTING} from './game-connection.js?v=7';
import {createEquipmentPrediction} from './equipment-prediction.js';
import {createJoinRetry,shouldFallbackToHTTP,watchDirectJoin,prefersHTTPS,rememberHTTPS} from './join-retry.js?v=3';
import {readJSONResponse} from './json-response.js';
import {reliableJSON} from './reliable-json.js';
import {attachMovementInput} from './movement-input.js?v=3';
import {createFirstPersonToolView} from './first-person-tools.js?v=2';
import {createRenderQuality} from './render-quality.js?v=4';
import {shadowSettings,RENDER_DISTANCES} from './render-distance.js?v=1';
import {installGameCursor} from './game-cursor.js?v=4';
import {createMapLoadingView} from './map-loading-view.js';
import {GAMES,gameById} from './game-definitions.js?v=4';
import {warmRenderer} from './render-warmup.js?v=2';
import {createGameRenderLoop,enterPlayerCamera} from './game-render-loop.js';
import {installCharacterShadows} from './character-shadows.js';
import {createOutfitSync} from './outfit-sync.js';
import {attachTapControls} from './tap-controls.js?v=1';
import {attachRightDragCamera} from './right-drag-camera.js?v=3';
import {FIRST_PERSON_DISTANCE,isFirstPerson} from './first-person.js?v=2';
import {attachCameraZoom} from './camera-zoom.js?v=1';
import {createClassicExtras,createSpawnShield} from './classic-extras.js?v=4';
import * as T from 'three';
import {createClassicHUD} from './classic-hud.js?v=19';
import {createAnimationTransitions,ANIMATION_BLEND} from './animation-transitions.js';
import {createDancePlayback} from './dance-playback.js?v=2';
import {createBoombox,canUseBoombox,BOOMBOX_SLOT} from './boombox.js?v=12';
import {createEpikCola} from './epikcola.js?v=5';
import {EPIKCOLA_SLOT,canUseEpikCola} from './epikcola-config.js';
import {createCombatView} from './combat-view.js?v=9';
import {createWorldColors} from './world-colors.js?v=2';
import {createClassicSky,classicSunDirection} from './classic-sky.js?v=5';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {Physics,STEP,VERSION,WALK_SPEED} from './physics.js?v=20';
import {createMobileControls} from './mobile-controls.js?v=4';
import {addMap} from './map.js?v=22';
import {bindGameLifecycle} from './game-lifecycle.js';
import {addClassicTerrain} from './terrain-view.js?v=2';
import {expandTerrainMap} from './procedural-terrain.js';
import {loadCppCore} from './native-core.js';
import {cubeFromCross,createDayNightSky} from './day-night-sky.js?v=2';
import {createSwimmingMotion} from './swimming-motion.js';
import {createAvatarSurfaces,prepareAvatarFace,applyAvatarFace,prepareAvatarClothing,setAvatarClothingTextures} from './avatar-surfaces.js';
import {loadCreationInfos} from './creations.js';
import {prepareAccessories,attachAccessories,prepareCreationAccessories,applyCreationAccessories} from './accessories.js';
import {createBustusOverride,loadClassicMaterial} from './bustus-override.js';
import {materialFor} from './avatar-materials.js';
import {createAdminPanel} from './admin-panel.js?v=5';
import {createChatCommands,canUseStaffCommands} from './chat-commands.js?v=1';
import {createAmbience} from './ambience.js?v=1';
import {attachArrowCamera} from './arrow-camera.js?v=2';

export async function startGame(options={}) {
  // Compile optional CPU helpers beside account/map requests. Only procedural
  // terrain needs to wait for them; account UI and remote cosmetics do not.
  const loading=options.loading||window.epikLoading;
  const editor=options.editor===true;
  const multiplayer=!editor||options.multiplayer===true;
  const gameCursor=installGameCursor();
  loading?.stage('Connecting to the game...');
  let gameId=options.gameId||document.body.dataset.game||'crossroads';
  let game=options.game||gameById(gameId);
  if(document.body.dataset.community&&!editor){
    const data=await readJSONResponse(await fetch('/api/community-games/'+document.body.dataset.community,{cache:'no-store'}),'The game server');
    if(!data.gameId)throw Error(data.error||'Game not found.');
    gameId=data.gameId;game={name:data.name,tools:[1,2,3,4],map:'/api/community-games/'+data.id+'/map?revision='+data.revision};
  }
  if(!game)throw new Error('Game not found.');
  const hint=document.createElement('div');hint.id='place-hint';hint.setAttribute('role','status');
  hint.style.cssText='position:fixed;top:0;left:22%;right:22%;text-align:center;background:#0008;color:#fff;font:14px Arial;padding:5px;pointer-events:none;z-index:10;display:none';
  document.body.append(hint);
  const response=options.user?Response.json(options.user):await fetch('/api/me',{cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(response.status===403){const denial=await readJSONResponse(response);if(denial.banned){location.replace('/banned');return;}}
  if(!response.ok)throw new Error('Could not load your account.');

  const user=await readJSONResponse(response,'The account server');
  if(user.community&&(!user.community.accepted||user.community.suspended)){location.replace('/account');return;}
  let sampling=null,samplingLoad=null,samplingAllowed=false;

  if(!user.loggedIn) {
    location.replace('/login');
    return;
  }

  const cppReady=loadCppCore({timeoutMs:2000});
  const physicsReady=import('/vendor/rapier/rapier.mjs').then(async({default:R})=>{await R.init();return R;});
  const mapReady=Promise.resolve(options.map||loadJSON(game.map)).then(async map=>{
    if(map.terrainSpec)await cppReady;
    return expandTerrainMap(map);
  });
  const surfacesReady=createAvatarSurfaces();
  for(const task of [physicsReady,mapReady,surfacesReady])task.catch(()=>{});

  const scene=new T.Scene();
  const skyScene=new T.Scene();
  skyScene.background=new T.Color('#a7c9e5');
  const updateWorldColors=createWorldColors(1.3);

  const touchDevice=matchMedia('(pointer:coarse)').matches;
  const renderer=new T.WebGLRenderer({antialias:!touchDevice&&(devicePixelRatio||1)<=1,powerPreference:'default'});
  const settings=createClassicSettings();let classicCamera=null;
  const quality=createRenderQuality(renderer,touchDevice?{}:{initial:1,min:.6,max:1});
  quality.setMode(settings.value.graphics);
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.NoToneMapping;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  (options.host||document.body).prepend(renderer.domElement);

  const canvas=renderer.domElement;
  const renderLoop=createGameRenderLoop(renderer,{onError:error=>console.error('Game frame:',error),onFatal:()=>loading?.fail('The game could not finish drawing. Please retry to reload the graphics.')});
  canvas.style.filter = 'brightness(1.25)';
  const cameraBodyCheck=createCameraBodyCheck(),hiddenActors=[],shadowOrigin=new T.Vector3(),shadowUp=new T.Vector3(0,1,0);
  const camera=new T.PerspectiveCamera(65,1,0.03,1000);
  const controls=new OrbitControls(camera,canvas);

  controls.enablePan=false;
  controls.enableDamping=false;
  controls.rotateSpeed=1.2;
  controls.zoomSpeed=0.8;
  controls.minDistance=0.05;
  controls.maxDistance=160;
  controls.minPolarAngle=0;
  controls.maxPolarAngle=Math.PI;
  controls.mouseButtons={
    LEFT:null,
    MIDDLE:T.MOUSE.DOLLY,
    RIGHT:null
  };
  controls.touches={
    ONE:T.TOUCH.ROTATE,
    TWO:null
  };

  const removeCameraZoom=attachCameraZoom(canvas,camera,controls);

  let orbitDragging=false;
  controls.addEventListener('start',()=>{
    orbitDragging=true;
  });

  const stopDrag=()=>{
    orbitDragging=false;
  };

  controls.addEventListener('end',stopDrag);
  canvas.addEventListener('lostpointercapture',stopDrag);
  canvas.addEventListener('contextmenu',event=>event.preventDefault());
  addEventListener('blur',stopDrag);
  const renderedCamera=camera.clone(false);
  let renderedFirstPerson=false,hasRenderedCamera=false;
  const inFirstPerson=()=>hasRenderedCamera?renderedFirstPerson:isFirstPerson(camera,controls);
  const removeArrowCamera=attachArrowCamera(camera,controls);
  const removeRightDragCamera=attachRightDragCamera(canvas,camera,controls,{isFirstPerson:()=>inFirstPerson()||classicCamera?.wantsLock,onHold:(x,y)=>gameCursor.freeze(x,y),onRelease:()=>gameCursor.unfreeze()});
  const lockedFirstPerson=()=>document.pointerLockElement===canvas&&(inFirstPerson()||classicCamera?.locked);
  const syncCrosshair=()=>gameCursor.center(lockedFirstPerson(),classicCamera?.locked?'selected':'locked');
  document.addEventListener('pointerlockchange',syncCrosshair);
  controls.addEventListener('change',syncCrosshair);

  function resize() {
    quality.refresh();
    renderer.setSize(innerWidth,innerHeight);
    camera.aspect=innerWidth/innerHeight;
    camera.updateProjectionMatrix();
  }

  addEventListener('resize',resize);
  resize();

  const listener=new T.AudioListener();
  listener.setMasterVolume(settings.value.volume);
  camera.add(listener);
  scene.add(camera);
  const epikCola=createEpikCola({listener});

  const buffers={};

  const unlockAudio=()=>{
    if(listener.context.state==='suspended') {
      listener.context.resume().catch(()=>{});
    }
  };

  addEventListener('pointerdown',unlockAudio,{capture:true});
  addEventListener('keydown',unlockAudio,{capture:true});

  const audioReady=fetch('/src/sounds.json').then(r=>r.ok?r.json():{}).then(files=>Promise.allSettled(
    ['walk','fall','jump'].map(async name=>{
      if(!files[name])throw new Error(name);
      const file=await fetch(files[name]);if(!file.ok)throw new Error(name);
      buffers[name]=await listener.context.decodeAudioData(await file.arrayBuffer());
    })
  )).catch(error=>{console.warn('Movement sounds:',error.message);return [];});

  const sunlightDirection=classicSunDirection();
  let daylight=T.MathUtils.smoothstep(sunlightDirection.y,-.05,.3);
  const lightDirection=sunlightDirection.clone().multiplyScalar(sunlightDirection.y>=0?1:-1);
  const ambient=new T.AmbientLight(0xffffff,T.MathUtils.lerp(.18,.6,daylight));
  scene.add(ambient);

  const sun=new T.DirectionalLight(daylight>0?0xffffff:0xc9dcff,T.MathUtils.lerp(.25,1.65,daylight));
  let shadowReach=142;
  sun.position.copy(lightDirection).multiplyScalar(shadowReach);
  sun.castShadow=true;
  sun.shadow.intensity=1;
  const shadowResolution=Math.min(2048,renderer.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(shadowResolution,shadowResolution);
  sun.shadow.bias=-0.0002;
  sun.shadow.normalBias=0.05;

  Object.assign(sun.shadow.camera,{
    left:-32,right:32,
    top:32,bottom:-32,
    near:1,far:300
  });

  sun.shadow.camera.updateProjectionMatrix();
  let shadowTexelSize=(sun.shadow.camera.right-sun.shadow.camera.left)/shadowResolution;
  scene.add(sun,sun.target);

  function applyRenderDistance(level) {
    const s=shadowSettings(level,renderer.capabilities.maxTextureSize);
    const shadowCamera=sun.shadow.camera;
    Object.assign(shadowCamera,{left:-s.half,right:s.half,top:s.half,bottom:-s.half,far:s.far});
    shadowCamera.updateProjectionMatrix();
    shadowReach=s.offset;
    shadowTexelSize=s.texel;
    sun.shadow.bias=s.bias;
    sun.shadow.normalBias=s.normalBias;
    if(sun.shadow.mapSize.x!==s.size) {
      sun.shadow.map?.dispose();
      sun.shadow.map=null;
      sun.shadow.mapSize.set(s.size,s.size);
    }
  }

  applyRenderDistance(RENDER_DISTANCES[0]);

  function plastic(color) {
    return new T.MeshPhongMaterial({
      color,
      specular:0x777777,
      shininess:35
    });
  }

  loading?.stage('Loading character...');
  const [avatarFile,skyImage,danceFile]=await Promise.all([
    new GLTFLoader().loadAsync('/src/Avatar-2008.glb'),
    new T.ImageLoader().loadAsync('/src/Plain%20Sky.png'),
    loadJSON('/assets/animations/r6-dances.json?v=1')
  ]);


  const danceClips=danceFile.clips.map(c=>T.AnimationClip.parse(c));
  const sky=cubeFromCross(skyImage,{classic:true});
  skyScene.background=sky;
  skyScene.backgroundIntensity=T.MathUtils.lerp(.08,1,daylight);
  const dayNightSky=await createDayNightSky(skyScene,sky,daylight);
  let classicSky=null;
  createClassicSky(skyScene,camera,renderer,sunlightDirection,scene)
    .then(value=>{classicSky=value;})
    .catch(error=>console.warn(error.message));

  async function loadJSON(url) {
    return reliableJSON(url,{cache:'default'});
  }

  loading?.stage('Loading the game...');
  const mapData=await mapReady;
  const loadingView=editor?null:createMapLoadingView(scene,mapData);
  const renderLoading=()=>{
    if(!loadingView)return;
    loadingView.resize(camera.aspect);
    updateWorldColors(scene);renderer.autoClear=true;renderer.render(skyScene,loadingView.camera);
    renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,loadingView.camera);renderer.autoClear=true;
  };
  if(loadingView){controls.enabled=false;loading?.world();renderLoop.start(renderLoading);}
  const mapView=await addMap(scene,editor?{...mapData,parts:[]}:mapData,count=>{loading?.count(count);loadingView?.reveal(count);},Math.min(8,renderer.capabilities.getMaxAnisotropy()));
  loadingView?.finish();
  let terrainView=await addClassicTerrain(scene,mapData.terrain,{skyScene,getSky:()=>dayNightSky.reflection(),sunDirection:sunlightDirection,reflectionFPS:editor?15:20}),terrainReady=Promise.resolve(),terrainGeneration=0;

  const defaults={
    head:'#f5cd30',
    torso:'#0d69ac',
    leftarm:'#f5cd30',
    rightarm:'#f5cd30',
    leftleg:'#4b974b',
    rightleg:'#4b974b'
  };

  const normalize=name=>name.toLowerCase().replace(/[^a-z]/g,'');
  const addAvatarSurfaces = await surfacesReady;
  const bustusOverride = await createBustusOverride();
  function makeAvatar(profile) {
    const root=new T.Group();
    root.userData.avatarCharacter=true;
    const model=clone(avatarFile.scene);
    const parts={};
    const ownedGeometry=[];
    const ownedMaterials=[];
    let disposed=false;

    model.traverse(part=>{
      if(part.isLight)part.visible=false;
      if(!part.isMesh)return;

      const name=normalize(part.name);
      const value=profile.colors?.[name];

      const material=plastic(
        /^#[0-9a-f]{6}$/i.test(value||'')
          ? value
          : defaults[name]||'#aaaaaa'
      );

      ownedMaterials.push(material);
      part.material=material;
      part.castShadow=true;
      part.receiveShadow=true;
      part.frustumCulled=false;

      if(defaults[name])parts[name]=part;
    });

    if(Object.keys(parts).length!==6) {
      throw new Error('Avatar needs all six body meshes.');
    }

    root.add(model);
    root.updateMatrixWorld(true);

    const bounds=new T.Box3().setFromObject(model);
    model.scale.multiplyScalar(6/bounds.getSize(new T.Vector3()).y);
    bounds.setFromObject(model);

    const center=bounds.getCenter(new T.Vector3());

    model.position.sub(
      new T.Vector3(center.x,bounds.min.y,center.z)
    );

    root.updateMatrixWorld(true);

    const spawnShield=createSpawnShield(model,parts);
    const headBox=new T.Box3().setFromObject(parts.head);
    const headPoint=headBox.getCenter(new T.Vector3());

    addAvatarSurfaces(model, parts, ownedGeometry, ownedMaterials);
    // Keep a neutral body while the first complete appearance is prepared.
    const placeholder=clone(model);placeholder.traverse(p=>{if(p.isMesh){p.userData.avatarAccessory=true;p.material=new T.MeshPhongMaterial({color:0xa3a3a3,shininess:18});ownedMaterials.push(p.material);}});root.add(placeholder);model.visible=false;
    let revealed=false,appearanceGeneration=0;
    let materialReady=null;
    const prepareMaterial=()=>materialReady ||= Promise.resolve().then(()=>{const id=materialFor(profile.name,profile.material);return id==='normal'?null:loadClassicMaterial(id);}).then(()=>profile.material==='water'?loadWaterNormals():null).then(()=>true).catch(()=>{materialReady=null;return false;});
    const reveal=()=>{if(disposed)return;revealed=true;model.visible=true;placeholder.removeFromParent();};
    let timeoutReady;const readinessDeadline=new Promise(resolve=>{timeoutReady=resolve;});
    const deadline=setTimeout(()=>{root.userData.appearanceState='fallback';reveal();timeoutReady({ok:false,status:'timeout'});},8000);
    const outfit=createOutfitSync(async(ids,{isCurrent})=>{
      const generation=++appearanceGeneration;
      const [builtins,uploaded,face,material,clothing]=await Promise.all([
        prepareAccessories(ids),prepareCreationAccessories(ids),prepareAvatarFace(profile.face),prepareMaterial(),
        loadCreationInfos(ids).then(prepareAvatarClothing)
      ]);
      if(disposed||!isCurrent())return {ok:false,status:'superseded'};
      // Warm a detached rest-pose copy. The live rig, mixer and physics stay intact.
      const staged=clone(avatarFile.scene),stagedParts={},stagedGeometry=[],stagedMaterials=[],stagedOverride=await createBustusOverride();
      staged.scale.copy(model.scale);staged.position.copy(model.position);
      staged.traverse(part=>{if(part.isLight)part.visible=false;if(!part.isMesh)return;const name=normalize(part.name);part.material=plastic(parts[name]?.material.color||defaults[name]||'#aaaaaa');part.castShadow=true;part.receiveShadow=true;stagedMaterials.push(part.material);if(defaults[name])stagedParts[name]=part;});
      let warmed=false;
      try{
        staged.updateMatrixWorld(true);addAvatarSurfaces(staged,stagedParts,stagedGeometry);
        if(material)await stagedOverride.apply(staged,stagedParts,profile.name,profile.material).catch(()=>{});
        attachAccessories(staged,stagedParts,ids);applyCreationAccessories(staged,stagedParts,uploaded);applyAvatarFace(stagedParts,face);setAvatarClothingTextures(stagedParts,clothing.textures);
        updateWorldColors(staged);
        warmed=await bounded(warmAvatar(renderer,staged,stagedParts,scene,camera).then(()=>true),1500).catch(()=>false);
      }finally{stagedOverride.restore(staged);stagedGeometry.forEach(g=>g.dispose());stagedMaterials.forEach(m=>m.dispose());staged.traverse(p=>{if(p.isSkinnedMesh)p.skeleton.dispose();});}
      if(disposed||!isCurrent())return {ok:false,status:'superseded'};
      if(material)await bustusOverride.apply(root,parts,profile.name,profile.material);else bustusOverride.restore(root);
      if(disposed||!isCurrent())return {ok:false,status:'superseded'};
      attachAccessories(model,parts,ids);applyCreationAccessories(model,parts,uploaded);applyAvatarFace(parts,face);setAvatarClothingTextures(parts,clothing.textures);
      if(disposed||!isCurrent()||generation!==appearanceGeneration)return {ok:false,status:'superseded'};
      clearTimeout(deadline);reveal();
      const ok=builtins&&uploaded.ok&&face.ok&&material&&clothing.ok;
      root.userData.appearanceState=ok?'ready':'fallback';
      return {ok,status:root.userData.appearanceState,body:true,warmed,face:face.ok,material,accessories:builtins&&uploaded.ok,clothing:clothing.ok};
    });
    const appearanceReady=Promise.race([outfit.update(profile.equippedItems||[]),readinessDeadline]);
    const mixer=new T.AnimationMixer(model);

    const actions={};
    for(const clip of [...avatarFile.animations,...danceClips]) {
      if(clip.name==='Sit'||/^(dead|death|dying)$/i.test(clip.name))continue;
      const tool=clip.name.startsWith('Tool');
      const variations=tool?[[clip.name,clip.tracks.filter(t=>t.name.includes('RightShoulder'))]]:
        [[clip.name,clip.tracks],[clip.name+'Armed',clip.tracks.filter(t=>!t.name.includes('RightShoulder'))]];
      for(const [name,tracks] of variations) {
        const action=mixer.clipAction(new T.AnimationClip(name,clip.duration,tracks));
        const looping=clip.name.startsWith('Dance')||['Idle','Walk','Climb','ToolHold'].includes(clip.name);
        action.setLoop(looping?T.LoopRepeat:T.LoopOnce,looping?Infinity:1);
        action.clampWhenFinished=!looping;actions[name]=action;
      }
    }

    const sounds={};

    for(const name of ['walk','jump','fall']) {
      const audio=new T.PositionalAudio(listener);

      audio.setRefDistance(name==='walk'?20:8)
        .setMaxDistance(70)
        .setRolloffFactor(name==='walk'?0.6:1.5);

      audio.setVolume(name==='walk'?4:0.7);
      audio.position.y=3;
      root.add(audio);
      sounds[name]=audio;
    }

    const actor={
      root,model,parts,headPoint,mixer,actions,sounds,spawnShield,outfit,appearanceReady,transitions:createAnimationTransitions(),swimMotion:createSwimmingMotion(R,model),
      material:profile.material,
      setMaterial(value){profile.material=value;this.material=value;materialReady=null;return outfit.refresh();},
      state:'',dead:false,equipped:0,toolAction:null,attackId:0,team:null,
      action:null,
      samples:[],

      setState(state,duration=ANIMATION_BLEND.body) {
        if(this.dead)return;
        this.state=state;
        const pose=this.dancePlayback?.state(state)||state;
        const next=actions[pose+(this.equipped?'Armed':'')]||actions.Idle;
        if(!next||this.action===next)return;

        this.transitions.transition('body',next,duration);

        this.action=next;
        this.dancePlayback?.start(next);
      },

      setEquipment(slot) {
        if(this.equipped===slot)return;
        this.equipped=slot;
        this.toolAction=slot&&!this.dead?actions.ToolHold:null;
        this.transitions.transition('tool',this.toolAction,ANIMATION_BLEND.equip);
        this.setState(this.state||'Idle',ANIMATION_BLEND.equip);
      },
      swing(name,id) {
        if(this.dead||id===this.attackId)return;
        const next=actions[name];if(!next)return;
        this.attackId=id;
        if(this.toolAction===next)next.reset().setEffectiveTimeScale(1).play();
        this.toolAction=next;
        this.transitions.transition('tool',next,ANIMATION_BLEND.attack);
      },
      dispose() {
        disposed=true;clearTimeout(deadline);timeoutReady({ok:false,status:'disposed'});appearanceGeneration++;outfit.dispose();model.userData.creationRevision++;placeholder.traverse(p=>{if(p.isSkinnedMesh)p.skeleton.dispose();});
        this.swimMotion.dispose();
        bustusOverride.restore(root);
        for(const sound of Object.values(sounds)) {
          if(sound.isPlaying)sound.stop();
          sound.disconnect();
        }

        this.transitions.stop();
        mixer.stopAllAction();
        mixer.uncacheRoot(model);
        root.removeFromParent();
        ownedGeometry.forEach(value=>value.dispose());
        ownedMaterials.forEach(value=>value.dispose());
      }
    };

    mixer.addEventListener('finished',event=>{
      if(event.action!==actor.toolAction||!actor.equipped||actor.dead)return;
      actor.toolAction=actions.ToolHold;
      actor.transitions.transition('tool',actor.toolAction,ANIMATION_BLEND.returnToHold);
    });
    actor.dancePlayback=createDancePlayback(actor);
    actor.setState('Idle');
    scene.add(root);
    return actor;
  }

  const R=await physicsReady;
  const local=makeAvatar({
    name:user.username,
    colors:user.data?.bodyColors,
    material:user.data?.avatarMaterial,
    equippedItems:user.data?.equippedItems,
    face:user.data?.face
  });

  const player=local.root;
  installCharacterShadows(scene,player);
  const firstPersonTools=createFirstPersonToolView(camera);
  const remotes=new Map();

  function playSound(actor,name) {
    if(document.hidden||
       listener.context.state!=='running'||
       !buffers[name])return;

    const sound=actor.sounds[name];
    if(!sound)return;

    if(!sound.buffer)sound.setBuffer(buffers[name]);
    if(sound.isPlaying)sound.stop();

    sound.setLoop(false);
    sound.play();
  }

  function footsteps(actor,state,speed) {
    const sound=actor.sounds.walk;

    const audible=!document.hidden&&
      listener.context.state==='running'&&
      state==='Walk'&&
      speed>0.5&&
      actor.root.position.distanceTo(camera.position)<70;

    if(!audible) {
      if(sound.isPlaying)sound.stop();
      return;
    }

    if(!buffers.walk)return;

    if(!sound.buffer) {
      sound.setBuffer(buffers.walk).setLoop(true);
    }

    sound.setPlaybackRate(
      T.MathUtils.clamp(speed/WALK_SPEED,0.65,1.4)
    );

    if(!sound.isPlaying)sound.play();
  }

  loading?.stage('Building the world...');
  const physics=new Physics(R,mapData,{authoritative:false});
  const resolveCamera=createCameraObstruction(physics);
  let mine=physics.add('local');
  let body=mine.body;

  player.position.copy(body.translation());

  const keys=new Set();
  const input=new T.Vector2();
  const stickInput=new T.Vector2();
  const direction=new T.Vector3();

  let adminPanel=null,serverAdmin=false,accountPaused=false,menuOpen=false;
  let jumpRequested=false;
  let walkTarget=null,walkBlocked=0,reloadUntil=0;

  const mobile=createMobileControls((x,y)=>input.set(x,y),{mode:settings.value.touchMode});

  function resetInput() {
    keys.clear();
    if(adminPanel){adminPanel.keys.up=false;adminPanel.keys.down=false;}
    walkTarget=null;
    input.set(0,0);
    jumpRequested=false;
    mobile.reset();
  }

  const removeMovementInput=attachMovementInput({canvas,keys,blocked:()=>menuOpen,onTextFocus:resetInput,onJump:()=>{jumpRequested=true;}});
  addEventListener('blur',resetInput);

  let socket=null;
  let joined=false;
  let selfId=null;
  let reconnectTimer=null,connecting=false,useHTTP=prefersHTTPS();
  let stopped=false;
  let attempts=0;
  let sequence=0;
  let lastSent=0;
  let revision=0;
  let pending=[];

  const combatView=await createCombatView({scene,physics,listener,environment:sky,getActor:id=>id===selfId?local:remotes.get(id)});
  let worldEpoch=0,clockHour=14;
  const roster=new Map();
  const equipmentPrediction=createEquipmentPrediction();
  let localStatus={};
  function sendTool(message) {
    if(!joined||accountPaused||socket?.readyState!==CONNECTION_OPEN||socket.bufferedAmount>=65536)return false;
    socket.send(JSON.stringify({type:'tool',...message}));return socket?.readyState===CONNECTION_OPEN;
  }
  const aimRay=new T.Raycaster(),aimPoint=new T.Vector2(),aimOrigin=new T.Vector3(),aimDirection=new T.Vector3();
  const extras=createClassicExtras(scene,camera,local,{getViewportHeight:()=>canvas.clientHeight||innerHeight});
  const cursor=()=>gameCursor.set(local.equipped&&local.equipped!==BOOMBOX_SLOT&&local.equipped!==EPIKCOLA_SLOT&&!local.dead?
    performance.now()<reloadUntil?'wait':'gun':'arrow');
  if(!editor)controls.addEventListener('end',cursor);
  function fire(event) {
    if(local.dead||!joined||accountPaused||menuOpen)return;
    if(local.equipped===EPIKCOLA_SLOT){if(performance.now()>=reloadUntil)sendTool({op:'cola'});return;}
    if(lockedFirstPerson())aimPoint.set(0,0);
    else aimPoint.set((event.clientX/innerWidth)*2-1,1-(event.clientY/innerHeight)*2);
    // OrbitControls retains the desired zoom between frames. Aim from the
    // obstructed camera that actually rendered the player's last view.
    aimRay.setFromCamera(aimPoint,hasRenderedCamera?renderedCamera:camera);
    const hit=physics.ray(aimRay.ray.origin,aimRay.ray.direction,500,mine,c=>!c.isSensor());
    const target=aimRay.ray.at(hit?hit.timeOfImpact:400,new T.Vector3());
    if(!local.equipped||local.equipped===BOOMBOX_SLOT){
      if(hit&&hit.normal.y>.55){walkTarget=target;walkBlocked=0;extras.destination(target);}
      return;
    }
    if(performance.now()<reloadUntil&&local.equipped!==2)return;
    walkTarget=null;extras.destination(null);
    if(!combatView.muzzle(local,aimOrigin))return;
    aimFromMuzzle(aimRay.ray,target,aimOrigin,aimDirection);
    const muzzle=local.root.worldToLocal(aimOrigin.clone()).toArray();
    sendTool({op:'use',aim:aimDirection.toArray(),muzzle,target:target.toArray()});
  }
  const hasBoombox=canUseBoombox(user.username);
  const ambience=editor?null:createAmbience({scene,dayNightSky,mapData,listener});
  function sendAdmin(message) {
    if(!joined||accountPaused||socket?.readyState!==CONNECTION_OPEN||socket.bufferedAmount>=65536)return false;
    socket.send(JSON.stringify({type:'admin',...message}));
    return true;
  }
  const boombox=createBoombox({listener,sendTool,local,enabled:hasBoombox,resetInput});
  const allowedTools=editor?(options.editorTools||[]).map((_,i)=>i+1):[...game.tools,...(hasBoombox?[BOOMBOX_SLOT]:[]),...(canUseEpikCola(user.username)?[EPIKCOLA_SLOT]:[])];
  function showEquipment(actor,data){actor.setEquipment(data.equipped||0);combatView.equip(actor,actor.equipped);boombox.sync(actor,data);epikCola.sync(actor,data);}
  function giveTool(item) {
    const slot=item==='boombox'?BOOMBOX_SLOT:EPIKCOLA_SLOT,label=item==='boombox'?'Boombox':'EpikCola';
    if(editor||!joined||accountPaused)return 'You cannot equip gear right now.';
    if(local.dead)return 'You cannot equip the '+label+' while dead.';
    if(!allowedTools.includes(slot))return 'You do not have access to the '+label+'.';
    if(local.equipped===slot)return 'The '+label+' is already equipped.';
    if(!equipmentPrediction.select(slot,sendTool))return 'Could not equip the '+label+'. Try again.';
    showEquipment(local,equipmentPrediction.status(localStatus));
    hud.select(slot);
    return 'Equipped the '+label+'.';
  }
  const chatCommands=editor?null:createChatCommands({username:user.username,giveTool,sendAdmin,canAdmin:()=>serverAdmin,reply:text=>safeChat?.system(text)});
  const services={};
  const hud=createClassicHUD({settings,services,playerName:user.username,gameId,onMenuChange:open=>{menuOpen=open;if(open)classicCamera?.release();resetInput();controls.enabled=!open&&options.cameraEnabled?.()!==false;},getVolume:()=>listener.getMasterVolume(),setVolume:value=>listener.setMasterVolume(value),leave:()=>{const link=document.getElementById(editor?'back-build':'leave');if(link)link.click();else{disconnect();location.assign(editor?'/build':'/games');}},allowedTools,customTools:editor?options.editorTools:null,equip:slot=>{
    if(editor)return options.onEditorEquip?.(slot);
    if(!local.dead&&equipmentPrediction.select(slot,sendTool))showEquipment(local,equipmentPrediction.status(localStatus));
  },resetInput});
  classicCamera=createClassicCameraControls({root:hud.element,canvas,camera,controls,settings,resetInput,blocked:()=>menuOpen||accountPaused||local.dead||multiplayer&&!joined||options.cameraEnabled?.()===false,notify:hud.notify});
  const capture=createClassicCapture({canvas,audioNode:listener.gain,settings,notify:hud.notify,confirmSave:(blob,name,save)=>hud.menu.custom('Save Video',(dialog,{action,close})=>{
    const text=document.createElement('p');text.textContent='Save your recording to your computer?';const buttons=document.createElement('div');buttons.className='menu-buttons';buttons.append(action('Save',()=>{save();close();}),action('Discard',close));dialog.append(text,buttons);
  })});services.capture=capture;
  const applySettings=(value,key)=>{if(!key||key==='volume')listener.setMasterVolume(value.volume);if(!key||key==='touchMode')mobile.setMode(value.touchMode);if(!key||key==='graphics'){quality.setMode(value.graphics);const level=value.graphics==='auto'?0:value.graphics>=9?2:value.graphics>=6?1:0;applyRenderDistance(RENDER_DISTANCES[level]);}};
  const removeSettings=settings.subscribe(applySettings);applySettings(settings.value);
  const qualityKeys=e=>{if(e.defaultPrevented||e.repeat||e.key!=='F10'||menuOpen||e.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;e.preventDefault();const before=settings.value.graphics==='auto'?5:settings.value.graphics;const next=Math.max(1,Math.min(10,before+(e.shiftKey?-1:1)));settings.set('graphics',next);hud.notify('Graphics Quality',String(next)+' / 10');};addEventListener('keydown',qualityKeys);
  const removeTapControls=attachTapControls(canvas,event=>{if(!editor||options.canWalkClick?.())fire(event);else options.onEditorTap?.(event);});
  function fallApart(actor,data) {
    if(actor.dead)return;
    // Snapshot the current pose before stopping the mixer (which restores it).
    combatView.death(actor,data);
    actor.dead=true;actor.root.visible=false;
    actor.transitions.stop();actor.mixer.stopAllAction();actor.action=null;actor.toolAction=null;actor.equipped=0;
    actor.tool?.removeFromParent();actor.tool=null;actor.toolSlot=0;
    footsteps(actor,'Idle',0);
    const physical=actor===local?mine:physics.players.get(data.id);
    if(physical)physics.setDead(physical,true);
    if(actor===local){classicCamera?.release();equipmentPrediction.status({dead:true});resetInput();direction.set(0,0,0);pending=[];history.clear();hud.status({dead:true,health:0,equipped:0});}
  }
  function updateStatus(actor,data) {
    if(actor===local&&!editor){localStatus=data;data=equipmentPrediction.status(data);}
    if(data.dead)fallApart(actor,data);
    if(actor.dead&&!data.dead){combatView.respawn(actor);actor.transitions.stop();actor.action=null;actor.toolAction=null;actor.equipped=0;actor.state='';if(actor===local)resetInput();}
    actor.dead=!!data.dead;actor.nameColor=data.nameColor;
    actor.dancePlayback.sync(data.emote);
    extras.status(actor,data);
    if(!editor)showEquipment(actor,data);
    else options.onEditorStatus?.(actor,data,actor===local);
    actor.root.visible=!actor.dead;
    if(actor.dead) {actor.transitions.stop();actor.action=null;actor.toolAction=null;footsteps(actor,'Idle',0);}
    if(!actor.dead&&data.attack&&data.attack!==actor.attackId)actor.swing(data.attackName,data.attack);
    if(actor.team!==data.team||actor.paintColor!==data.paintColor) {
      actor.paintColor=data.paintColor||null;
      actor.team=data.team||null;
      if(!actor.material||actor.material==='normal')for(const key of ['torso','leftleg','rightleg']) {
        actor.parts[key].material.color.set(data.paintColor||data.team||data.colors?.[key]||defaults[key]);
      }
    }
    roster.set(data.id,data);hud.players([...roster.values()]);
    if(actor===local&&accountPaused!==!!data.accountPaused){
      accountPaused=!!data.accountPaused;mine.proxy=accountPaused;resetInput();pending=[];history.clear();
      if(accountPaused)loading?.stage('Account checks are temporarily unavailable. Waiting to resume...');
      else if(joined)loading?.ready();
    }
    if(actor===local) {physics.setDead(mine,actor.dead);hud.status(data);reloadUntil=performance.now()+1000*(data.reload||0);}
    else {const proxy=physics.players.get(data.id);if(proxy)physics.setDead(proxy,actor.dead);}
  }
  function worldState(data,initial=false) {
    if(initial){local.dancePlayback.clear();for(const actor of remotes.values())actor.dancePlayback.clear();}
    if(typeof data.hint==='string'){hint.textContent=data.hint;hint.style.display=data.hint?'block':'none';}
    if(Number.isFinite(data.clockHour))clockHour=data.clockHour;
    if(initial||data.epoch!==undefined&&data.epoch!==worldEpoch) {
      mapView.reset();physics.parts.reset();combatView.reset();worldEpoch=data.epoch;
    }
    if(data.parts&&!editor){physics.parts.apply(data.parts);mapView.apply(data.parts,initial);}
    if(data.projectiles)combatView.states(data.projectiles);
  }

  const history=new Map();
  let lastAcknowledged=0;
  const visualOffset=new T.Vector3();
  const oldPosition=player.position.clone();
  const oldRotation=new T.Quaternion();

  function removeRemote(id) {
    const actor=remotes.get(id);
    if(actor){extras.remove(actor);boombox.remove(actor);epikCola.remove(actor);actor.dispose();}
    remotes.delete(id);
    physics.remove(id);
    roster.delete(id);hud.players([...roster.values()]);
  }

  function receivePlayer(data,now) {
    if(data.id===selfId)return;

    let actor=remotes.get(data.id);

    if(!actor) {
      actor=makeAvatar(data);
      remotes.set(data.id,actor);
    } else if (actor.material!==data.material) {
      actor.setMaterial(data.material);
    }

    actor.outfit.update(data.equippedItems);

    const p=new T.Vector3().fromArray(data.p);
    const q=new T.Quaternion().fromArray(data.q);

    if(!actor.samples.length||
       actor.root.position.distanceTo(p)>12) {
      actor.samples.length=0;
      actor.root.position.copy(p);
      actor.root.quaternion.copy(q);
    }

    actor.samples.push({
      time:now,p,q,
      state:data.state,
      speed:data.speed,
      inWater:!!data.inWater,swimming:!!data.swimming,
      v:data.v||[0,0,0]
    });

    while(actor.samples.length>12)actor.samples.shift();

    physics.proxy(data.id,data.p,data.q);
    const proxy=physics.players.get(data.id);
    if(proxy&&data.v?.every(Number.isFinite))proxy.velocity={x:data.v[0],y:data.v[1],z:data.v[2]};
    updateStatus(actor,data);
  }

  function reconcile(data,force=false) {
    lastAcknowledged=Math.max(lastAcknowledged,data.ack||0);
    local.outfit.update(data.equippedItems);
    updateStatus(local,data);
    adminPanel?.flying(data.fly===true);
    if(force||data.revision!==revision) {
      const previous=player.position.clone();

      physics.place(mine,data.p,data.q);
      physics.setDead(mine,!!data.dead);
      if(Number.isFinite(data.v?.[1]))mine.vy=data.v[1];
      mine.fly=data.fly===true;
      mine.launch={
        x:Number.isFinite(data.l?.[0])?data.l[0]:0,
        z:Number.isFinite(data.l?.[1])?data.l[1]:0
      };
      oldPosition.fromArray(data.p);
      oldRotation.fromArray(data.q);
      player.position.fromArray(data.p);
      player.quaternion.fromArray(data.q);

      const change=player.position.clone().sub(previous);
      camera.position.add(change);
      controls.target.add(change);

      visualOffset.set(0,0,0);
      history.clear();
      revision=data.revision;
      lastAcknowledged=sequence;
      pending=[];
      return;
    }

    const predicted=history.get(data.ack);
    if(!predicted)return;

    const correction=new T.Vector3()
      .fromArray(data.ackPosition||data.p)
      .sub(predicted);

    if(correction.length()>0.03) {
      correction.clampLength(0,0.75);

      const actual=physics.correct(mine,correction);
      const moved=new T.Vector3(actual.x,actual.y,actual.z);

      oldPosition.add(moved);
      visualOffset.x-=moved.x;
      visualOffset.z-=moved.z;
      visualOffset.clampLength(0,0.35);

      for(const point of history.values())point.add(moved);
    }

    for(const n of history.keys()) {
      if(n<=data.ack)history.delete(n);
    }
  }

  function retry(transportSwitch=false) {
    if(stopped||reconnectTimer)return;
    const wait=transportSwitch?0:joinRetry.next();attempts=joinRetry.attempts;
    if(wait===null){stopped=true;loading?.fail('The game server could not keep a connection. Please retry in a moment.');return;}

    reconnectTimer=setTimeout(()=>{
      reconnectTimer=null;
      connect();
    },wait);
  }

  const joinRetry=createJoinRetry();
  async function prepareSampling(){
    if(sampling){sampling.arm();return;}
    if(samplingLoad)return;
    const connection=socket;
    samplingLoad=import('/view-profile.js?v=2').then(async({createViewProfile,loadViewBasis,disposeViewBasis})=>{
      const basis=await loadViewBasis();
      if(stopped||!joined||!samplingAllowed||socket!==connection){disposeViewBasis(basis);return;}
      sampling=createViewProfile({basis,scene,camera,physics,mine,local,
        connected:()=>joined&&socket?.readyState===CONNECTION_OPEN,
        send:message=>{if(joined&&!accountPaused&&socket?.readyState===CONNECTION_OPEN&&socket.bufferedAmount<65536)socket.send(JSON.stringify(message));}
      });
    }).catch(error=>console.warn('Render profile unavailable:',error.message)).finally(()=>{
      samplingLoad=null;
      if(!stopped&&joined&&samplingAllowed&&socket!==connection)prepareSampling();
    });
  }
  async function connect() {
    if(stopped||connecting||socket?.readyState===CONNECTION_OPEN||socket?.readyState===CONNECTION_CONNECTING)return;
    connecting=true;
    loading?.stage(attempts?'Reconnecting to the game...':'Connecting to the server...');

    try {
      const response=await fetch('/api/multiplayer-ticket?game='+encodeURIComponent(gameId),{
        method:'POST',
        credentials:'same-origin',
        cache:'no-store',
        signal:AbortSignal.timeout(10000)
      });

      const ticket=await readJSONResponse(response,'The multiplayer server');
      if(['POLICY_AGREEMENT_REQUIRED','DISCORD_REQUIRED'].includes(ticket.code)){stopped=true;location.replace('/account');return;}
      if(ticket.banned){stopped=true;location.replace('/banned');return;}

      if(response.status===401) {
        location.replace('/login');
        return;
      }

      if(!response.ok) {
        if([400,403,404,409,422].includes(response.status)) {
          stopped=true;
          loading?.fail(ticket.error||'This game cannot be joined. Return to Games and try again.');
          return;
        }
        throw new Error(
          ticket.error||'Could not get multiplayer ticket.'
        );
      }

      if(stopped)return;

      const url=new URL(ticket.server);

      if(url.protocol!=='wss:') {
        throw new Error('Multiplayer requires a wss address.');
      }

      // Normal browsers retain the native, direct Render WebSocket connection.
      let connection;
      const direct=!useHTTP&&typeof globalThis.WebSocket==='function';
      if(direct){
        try{connection=new WebSocket(url,['epikblox-v1','epikblox-ticket.'+ticket.token]);}catch(error){useHTTP=true;throw error;}
      }else{
        useHTTP=true;
        connection=createGameConnection(url,{httpOnly:true,onFallback:()=>loading?.stage('Connecting through HTTPS...')});
      }
      let welcomed=false;
      socket=connection;

      const directJoin=direct?watchDirectJoin(connection,()=>{
        if(socket!==connection||stopped)return;
        useHTTP=true;
        connection.onclose?.({code:4005,reason:'Direct connection unavailable.'});
      },document.documentElement.dataset.epikApp==='desktop'?{timeoutMs:20000}:{}):null;
      const deadline=direct?null:setTimeout(
        ()=>connection.close(4005,'Joining timed out. Please retry.'),50000
      );

      connection.onopen=()=>{
        loading?.stage('The server is ready. Joining the game...');
        connection.send(JSON.stringify({
          type:'join',
          version:VERSION,
          profileVersion:2,
          token:ticket.token
        }));
      };

      connection.onmessage=event=>{
        if(socket!==connection||stopped)return;
        try {
          const data=JSON.parse(event.data);
          const now=performance.now();

          if(data.type==='welcome') {
            if(data.version!==VERSION||data.gameId&&data.gameId!==gameId) {
              stopped=true;
              loading?.fail('The game and server versions do not match. Refresh to load the latest update.');
              connection.close(4002,'Update both game and server');
              return;
            }

            selfId=data.id;
            sequence=0;lastAcknowledged=0;equipmentPrediction.reset();
            pending=[];
            history.clear();

            for(const id of [...remotes.keys()])removeRemote(id);

            if(editor&&data.build)options.onBuildState?.(data.build);
            worldState(data.world||{},true);
            const own=data.players.find(p=>p.id===selfId);
            if(!own){stopped=true;loading?.fail('The server did not send your character. Please retry.');connection.close(4002,'Missing character');return;}
            reconcile(own,true);
            resetInput();
            // Activate the local player before optional remote/admin UI work.
            joined=true;welcomed=true;hud.log('info','Joined '+game.name+' using '+(useHTTP?'HTTPS':'WebSocket')+'.');
            clearTimeout(deadline);directJoin?.welcome();joinRetry.welcome();
            controls.enabled=!menuOpen&&options.cameraEnabled?.()!==false;
            enterPlayerCamera(camera,controls,player,local.headPoint);
            previous=performance.now();remaining=0;
            renderLoop.start(frame);
            if(!accountPaused)loading?.ready();
            samplingAllowed=data.sampling===true&&data.profileVersion===2;
            if(samplingAllowed&&!editor)prepareSampling();
            serverAdmin=data.admin===true;
            if((serverAdmin||canUseStaffCommands(user.username))&&!adminPanel&&!editor) {
              adminPanel=createAdminPanel({send:sendAdmin,ambience,serverAdmin});
            } else if(adminPanel&&(serverAdmin||canUseStaffCommands(user.username))) {
              adminPanel.setServerAdmin(serverAdmin);
            } else if(!serverAdmin&&!canUseStaffCommands(user.username)&&adminPanel) {
              adminPanel.destroy();
              adminPanel=null;
            }

            for(const p of data.players)receivePlayer(p,now);
            options.onConnection?.(true);
          } else if(data.type==='build'&&editor) {
            options.onBuildState?.(data);
          } else if(data.type==='sample') {
            sampling?.receive(data);
          } else if(data.type==='world') {
            worldState(data);
            const seen=new Set();

            for(const p of data.players) {
              if(p.id===selfId) {
                reconcile(p);
              } else {
                seen.add(p.id);
                receivePlayer(p,now);
              }
            }

            for(const id of remotes.keys()) {
              if(!seen.has(id))removeRemote(id);
            }
          } else if(data.type==='combat') {
            if(data.op==='map-reset')worldState({epoch:data.epoch});
            else if(data.op==='death') {
              const actor=data.id===selfId?local:remotes.get(data.id);
              if(actor)fallApart(actor,data);
            } else if(data.op==='launch'&&data.id===selfId) {
              mine.vy=data.vy;mine.grounded=false;mine.lastGround=-100;mine.stepTarget=null;
            } else if(data.op==='equip'&&data.id===selfId){
              // Delayed equip events must not replace a newer local selection.
              combatView.message({...data,slot:local.equipped});
            } else combatView.message(data);
          } else if(data.type==='admin') {
            adminPanel?.message(data);
            chatCommands?.message(data);
          } else if(data.type==='join') {
            receivePlayer(data.player,now);
          } else if(data.type==='leave') {
            removeRemote(data.id);
          } else if(
            data.type==='sound'&&
            data.id!==selfId&&
            remotes.has(data.id)&&
            ['jump','fall'].includes(data.name)
          ) {
            playSound(remotes.get(data.id),data.name);
          }
        } catch(error) {
          console.error(error);
          if(!welcomed)connection.close(4005,'Could not initialize your character. Retrying...');
        }
      };

      connection.onclose=event=>{
        clearTimeout(deadline);
        directJoin?.dispose();
        if(socket!==connection)return;
        options.onConnection?.(false,event.reason);

        socket=null;
        joined=false;classicCamera?.release();hud.log('warning','Game connection closed ('+event.code+').');
        equipmentPrediction.reset();
        sampling?.dispose();sampling=null;samplingAllowed=false;
        roster.clear();hud.players([]);boombox.clear();epikCola.clear();
        pending=[];
        history.clear();

        for(const id of [...remotes.keys()])removeRemote(id);

        if(event.code===4003||event.code===4004){
          stopped=true;
          // Older Render instances report all access restrictions as bans.
          // Resolve the account's current state before choosing the destination.
          fetch('/api/policy',{cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.ok?r.json():null).then(policy=>{
            if(policy&&(!policy.accepted||policy.suspended))location.replace('/account');
            else if(event.code===4003)location.replace('/banned');
            else loading?.fail(event.reason||'Your game access changed. Return to Games to rejoin.');
          }).catch(()=>loading?.fail('Your game access changed. Open My Account, then try again.'));
          return;
        }
        if(direct&&shouldFallbackToHTTP(event,{welcomed})&&!stopped){
          useHTTP=true;
          rememberHTTPS();
          loading?.stage('Direct connection unavailable. Connecting through HTTPS...');
          retry(true);return;
        }
        if([1008,4001,4002,4004].includes(event.code)) {
          stopped=true;
          loading?.fail(event.reason||'The connection keeps dropping. Please retry in a moment.');
          console.warn(event.reason);
          return;
        }

        if(!stopped)loading?.stage('Connection lost. Reconnecting...');
        retry();
      };

      connection.onerror=error=>{if(direct){if(!welcomed)directJoin.fail();else connection.close();}else console.warn(error?.message||'HTTPS game connection failed.');};
    } catch(error) {
      console.warn(error.message);
      loading?.stage((error.message||'Could not reach the server.')+' Retrying...');
      retry();
    } finally {connecting=false;}
  }

  function disconnect() {
    stopped=true;
    joined=false;
    sampling?.dispose();sampling=null;samplingAllowed=false;
    classicCamera?.destroy();capture.destroy();removeSettings();removeEventListener('keydown',qualityKeys);safeChat?.dispose();
    firstPersonTools.dispose();removeMovementInput();removeTapControls();removeRightDragCamera();removeArrowCamera();removeCameraZoom();
    document.removeEventListener('pointerlockchange',syncCrosshair);controls.removeEventListener('change',syncCrosshair);gameCursor.center(false);combatView.reset();
    clearTimeout(reconnectTimer);

    if(socket)socket.close();
    epikCola.destroy();

    for(const actor of [local,...remotes.values()]) {
      for(const sound of Object.values(actor.sounds)) {
        if(sound.isPlaying)sound.stop();
      }
    }
  }

  const removePageLifecycle=bindGameLifecycle({disconnect});
  document.getElementById('leave')
    ?.addEventListener('click',disconnect);

  document.addEventListener('visibilitychange',()=>{
    resetInput();
    remaining=0;
    previous=performance.now();

    if(document.hidden) {
      for(const actor of [local,...remotes.values()]) {
        footsteps(actor,'Idle',0);
      }
    }
  });

  const target=new T.Vector3();
  const cameraOffset=new T.Vector3();
  const orbitPosition=new T.Vector3(),cameraHead=new T.Vector3();
  const shadowOffset=lightDirection.clone().multiplyScalar(shadowReach);
  const shadowAnchor=new T.Vector3();

  const shadowBasis=new T.Matrix4().lookAt(
    shadowOffset,new T.Vector3(),new T.Vector3(0,1,0)
  );

  const shadowView=shadowBasis.clone().invert();

  controls.target.copy(player.position).add(local.headPoint);
  camera.position.copy(controls.target)
    .add(new T.Vector3(0,4,-14));

  controls.update();

  let remaining=0;
  let previous=performance.now();
  let safeChat=null;

  function frame(now) {
    const dt=Math.min(
      Math.max((now-previous)/1000,0),0.1
    );

    previous=now;

    if(document.hidden) {
      remaining=0;
      return;
    }

    if(stopped)return;
    if(multiplayer&&!joined){remaining=0;if(editor){renderer.autoClear=true;renderer.render(skyScene,camera);renderer.autoClear=false;renderer.render(scene,camera);renderer.autoClear=true;}else renderLoading();return;}
    // The loading overlay reports progress; it must not freeze a joined player.
    if(!accountPaused&&loading?.state==='loading')loading.ready();
    controls.enabled=!menuOpen&&options.cameraEnabled?.()!==false;
    quality.sample(dt);
    remaining+=dt;
    stickInput.copy(input);

    const strength=stickInput.length();

    if(strength<0.05) {
      stickInput.set(0,0);
    } else {
      stickInput.multiplyScalar(
        (strength-0.05)/(0.95*strength)
      );
    }

    const x=Number(keys.has('KeyD'))-
      Number(keys.has('KeyA'))+stickInput.x;

    const z=Number(keys.has('KeyS'))-
      Number(keys.has('KeyW'))+stickInput.y;

    const angle=controls.getAzimuthalAngle();

    direction.set(
      x*Math.cos(angle)+z*Math.sin(angle),
      0,
      -x*Math.sin(angle)+z*Math.cos(angle)
    ).clampLength(0,1);

    if(walkTarget){
      const p=body.translation();
      if(Math.abs(x)+Math.abs(z)>.05||jumpRequested||local.dead){walkTarget=null;}
      else {
        const dx=walkTarget.x-p.x,dz=walkTarget.z-p.z,d=Math.hypot(dx,dz);
        walkBlocked=mine.speed<.2?walkBlocked+dt:0;
        if(d<.8||walkBlocked>1.2)walkTarget=null;
        else direction.set(dx/d,0,dz/d);
      }
    }
    if(menuOpen){direction.set(0,0,0);jumpRequested=false;walkTarget=null;}
    extras.destination(walkTarget);
    if(!editor&&!orbitDragging)cursor();
    // A dead connection needs recovery, not a frozen character. Keep ordinary
    // delayed acknowledgements out of the local fixed-step simulation.
    if(joined&&!accountPaused&&sequence-lastAcknowledged>900)socket?.close(4005,'Movement connection timed out. Reconnecting...');
    while(remaining>=STEP) {
      remaining-=STEP;
      oldPosition.copy(body.translation());
      oldRotation.copy(body.rotation());

      const inputFrame={
        n:++sequence,
        x:direction.x,
        z:direction.z,
        j:mobile.takeJump()||jumpRequested,
        lookYaw:(inFirstPerson()||classicCamera?.locked)?Math.atan2(-Math.sin(angle),-Math.cos(angle)):undefined,
        u:adminPanel?.keys.up===true?true:undefined,
        d:adminPanel?.keys.down===true?true:undefined
      };

      if(inputFrame.j||Math.hypot(inputFrame.x,inputFrame.z)>.05)local.dancePlayback.cancel();
      if(menuOpen||accountPaused||local.dead){inputFrame.lookYaw=undefined;inputFrame.x=0;inputFrame.z=0;inputFrame.j=false;inputFrame.u=false;inputFrame.d=false;}
      jumpRequested=false;
      physics.input(mine,inputFrame);
      physics.step();

      for(const sound of physics.events) {
        if(sound.id==='local'&&sound.name==='void'&&!joined)physics.place(mine,physics.spawn());
        else if(sound.id==='local')playSound(local,sound.name);
      }

      if(joined&&!accountPaused) {
        pending.push(inputFrame);
        history.set(
          sequence,new T.Vector3().copy(body.translation())
        );
      }

      if(history.size>1024) {
        history.delete(history.keys().next().value);
      }
    }

    if(joined&&
       socket?.readyState===CONNECTION_OPEN&&
       now-lastSent>=45&&
       pending.length) {

      if(socket.bufferedAmount<=65536) {
        while(pending.length) {
          socket.send(JSON.stringify({
            type:'input',
            revision,
            frames:pending.splice(0,6)
          }));
        }

        lastSent=now;
      }
    }

    visualOffset.multiplyScalar(Math.exp(-18*dt));

    player.position.lerpVectors(
      oldPosition,
      new T.Vector3().copy(body.translation()),
      remaining/STEP
    ).add(visualOffset);


    player.quaternion.slerpQuaternions(
      oldRotation,
      new T.Quaternion().copy(body.rotation()),
      remaining/STEP
    );

    local.setState(mine.swimming?'Idle':mine.state);

    if(local.action) {
      local.action.setEffectiveTimeScale(
        !mine.swimming&&mine.state==='Walk'
          ? T.MathUtils.clamp(mine.speed/WALK_SPEED,0.3,1.3)
          : 1
      );
    }

    local.swimMotion.beforeAnimation();
    if(!local.dead){local.transitions.update(dt);local.mixer.update(dt);local.swimMotion.update(dt,mine.swimming,mine.speed,!!local.equipped);}
    footsteps(local,mine.inWater?'Idle':mine.state,mine.speed);

    for(const actor of remotes.values()) {
      const samples=actor.samples;
      const renderTime=now-80;

      while(samples.length>2&&samples[1].time<=renderTime) {
        samples.shift();
      }

      const a=samples[0],b=samples[1]||a;
      if(!a)continue;

      const t=b.time===a.time?1:T.MathUtils.clamp(
        (renderTime-a.time)/(b.time-a.time),0,1
      );

      actor.root.position.lerpVectors(a.p,b.p,t);
      actor.root.quaternion.slerpQuaternions(a.q,b.q,t);
      actor.setState(b.swimming?'Idle':b.state);
      actor.swimMotion.beforeAnimation();
      if(!actor.dead){actor.transitions.update(dt);actor.mixer.update(dt);actor.swimMotion.update(dt,b.swimming,b.speed,!!actor.equipped);}
      footsteps(actor,b.inWater?'Idle':b.state,b.speed);
    }

    epikCola.update();
    player.updateWorldMatrix(true,true);
    target.copy(local.headPoint);
    player.localToWorld(target);
    cameraHead.copy(target);
    classicCamera?.offsetTarget(target);

    camera.position.add(
      cameraOffset.copy(target).sub(controls.target)
    );

    controls.target.copy(target);
    controls.update();

    orbitPosition.copy(camera.position);
    resolveCamera(cameraHead,orbitPosition,camera.position);
    camera.updateMatrixWorld();
    renderedCamera.copy(camera,false);hasRenderedCamera=true;
    renderedFirstPerson=camera.position.distanceTo(cameraHead)<=FIRST_PERSON_DISTANCE;
    extras.update(now/1000);
    syncCrosshair();
    const firstPerson=renderedFirstPerson;
    player.visible=!local.dead&&!firstPerson;
    firstPersonTools.update(local,firstPerson);

    clockHour=mapData.clockHour??(clockHour+dt/6)%24;
    sunlightDirection.copy(classicSunDirection(clockHour));
    daylight=T.MathUtils.smoothstep(sunlightDirection.y,-.05,.3);
    lightDirection.copy(sunlightDirection).multiplyScalar(sunlightDirection.y>=0?1:-1);
    ambient.intensity=T.MathUtils.lerp(.18,.6,daylight);
    sun.intensity=T.MathUtils.lerp(.25,1.65,daylight);
    sun.color.set(daylight>0?0xffffff:0xc9dcff);
    skyScene.backgroundIntensity=T.MathUtils.lerp(.08,1,daylight);
    dayNightSky.update(dt,daylight);
    shadowOffset.copy(lightDirection).multiplyScalar(shadowReach);
    shadowBasis.lookAt(shadowOffset,shadowOrigin,shadowUp);
    shadowView.copy(shadowBasis).invert();
    shadowAnchor.copy(player.position).applyMatrix4(shadowView);
    shadowAnchor.x=Math.round(shadowAnchor.x/shadowTexelSize)*shadowTexelSize;
    shadowAnchor.y=Math.round(shadowAnchor.y/shadowTexelSize)*shadowTexelSize;
    shadowAnchor.applyMatrix4(shadowBasis);

    sun.position.copy(shadowAnchor).add(shadowOffset);
    sun.target.position.copy(shadowAnchor);

    mapView.update(dt,camera);
    terrainView?.update(dt,camera);
    combatView.update(dt);
    safeChat?.update();
    classicSky?.update(sunlightDirection);
    updateWorldColors(scene);
    sampling?.update(now);
    hud.tick(dt,renderer.info,joined?(useHTTP?'HTTPS connected':'WebSocket connected'):'Connecting');
    options.onFrame?.(dt);
    renderer.autoClear=true;
    renderer.render(skyScene,camera);
    renderer.autoClear=false;
    renderer.clearDepth();
    hiddenActors.length=0;
    for(const actor of remotes.values())if(actor.root.visible&&actor.root.position.distanceToSquared(camera.position)<144&&cameraBodyCheck(actor,camera.position)){hiddenActors.push(actor.root);actor.root.visible=false;}
    try{renderer.render(scene,camera);firstPersonTools.render(renderer);safeChat?.render(renderer);capture.frame(now);}
    finally{
      for(const root of hiddenActors)root.visible=true;
      renderer.autoClear=true;
      camera.position.copy(orbitPosition);camera.updateMatrixWorld();
    }
  }

  audioReady.then(results=>{
    const missing=results.map((result,i)=>
      result.status==='rejected'
        ? ['walk','fall','jump'][i]
        : null
    ).filter(Boolean);

    if(missing.length) {
      console.warn('Missing sounds:',missing.join(', '));
    }
  });

  if(multiplayer)import('/safechat.js?v=21')
    .then(({createSafeChat})=>createSafeChat({
      camera,
      getSocket:()=>joined?socket:null,
      getSelfId:()=>selfId,
      getActor:id=>id===selfId?local:remotes.get(id),
      resetInput,
      blocked:()=>accountPaused||menuOpen,
      runCommand:text=>chatCommands?.run(text)||false
    }))
    .then(chat=>{
      if(stopped)chat.dispose();else safeChat=chat;
    })
    .catch(console.error);

  loading?.stage('Preparing the game...');
  renderLoop.stop();
  await local.appearanceReady;
  await warmRenderer(renderer,scene,skyScene,camera,mapView,combatView,updateWorldColors);
  previous=performance.now();remaining=0;
  renderLoop.start(frame);
  loading?.world();
  if(multiplayer)connect();else loading?.ready();
  function resetPlayer(){physics.place(mine,mapData.spawns[0]);oldPosition.copy(body.translation());oldRotation.copy(body.rotation());visualOffset.set(0,0,0);resetInput();}
  return {scene,skyScene,renderer,canvas,camera,controls,local,physics,listener,gameCursor,hud,get terrainRoot(){return terrainView?.root;},get terrainSurfaces(){return terrainView?.surfaces||[];},get terrainReady(){return terrainReady;},get joined(){return joined;},get mine(){return mine;},resetPlayer:()=>multiplayer?sendTool({op:'reset'}):resetPlayer(),editorEquip(tool){if(editor&&joined&&socket?.readyState===CONNECTION_OPEN)socket.send(JSON.stringify({type:'editor-tool',tool}));},
    replaceMap(next){
      if(!editor)throw Error('Only Build can edit the local map.');
      next=expandTerrainMap(next);const changed=mapData.terrain!==next.terrain;
      physics.replaceMap(next);Object.assign(mapData,next);if(!next.terrain)delete mapData.terrain;if(!next.terrainSpec)delete mapData.terrainSpec;
      if(changed){const generation=++terrainGeneration;terrainView?.dispose();terrainView=null;terrainReady=addClassicTerrain(scene,next.terrain,{skyScene,getSky:()=>dayNightSky.reflection(),sunDirection:sunlightDirection,reflectionFPS:editor?15:20}).then(view=>{if(generation!==terrainGeneration){view?.dispose();return;}terrainView=view;});}
      mine=physics.players.get('local');body=mine.body;
      oldPosition.copy(body.translation());oldRotation.copy(body.rotation());
    },dispose(){removePageLifecycle();disconnect();adminPanel?.destroy();adminPanel=null;ambience?.destroy();renderLoop.stop();terrainGeneration++;terrainView?.dispose();dayNightSky.dispose();sky.dispose();local.swimMotion.dispose();for(const actor of remotes.values())actor.swimMotion.dispose();loadingView?.finish();gameCursor.dispose();extras.destroy();hud.destroy();mobile.destroy?.();controls.dispose();physics.world.free();renderer.dispose();}
  };
}
