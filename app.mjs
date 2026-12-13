
// A real-time sketch of the film's world in three.js, from layout/ink-then-mountains.json (made by tools/export_layout.py).
// The film itself is path-traced in Blender Cycles and composited in Python; this page keeps its world, its camera and its
// four styles spreading through 3D space, and leaves out the bursts, the cloud billows, the pine and the seal.
// Blender is Z up, three.js is Y up: (x, y, z) in Blender is (x, z, -y) here.
import * as THREE from './vendor/three.module.js';
import {BUTTONS,SCROLL_WIDTH,SCROLL_HEIGHT,hitScroll,dwell} from './scroll-controls.mjs?v=20261213b';
import {stepPinch,nativeHandSelectIsDuplicate} from './pinch-input.mjs';
import {createMountainVolumes,mountainVolumeShaders,mountainYaw} from './mountain-volume.mjs';
import {createPalmMenu} from './palm-menu.mjs?v=20261213b';
import {createXRFrameMeter} from './xr-frame-meter.mjs';
const options=new URLSearchParams(location.search);
const lowCost=options.get('xrquality')!=='reference', profileXR=options.get('xrstats')==='1';
let meter=null,reportXR=null,refreshRate=null;
if(profileXR)window.getPicoFrameSummary=()=>meter?{...meter.report(),refreshRate,lowCost}:reportXR;
const ROOT = './';
const [L, profileData] = await Promise.all(['ink-then-mountains','mountain-profiles'].map(async name => {
 const res=await fetch(ROOT+'layout/'+name+'.json');if(!res.ok)throw Error('Missing landscape data: '+name);return res.json();
}));
const B2T = ([x, y, z]) => new THREE.Vector3(x, z, -y);
const lin = c => c.map(x => x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92);
const ss = x => { const y = Math.min(Math.max(x, 0), 1); return y * y * (3 - 2 * y); };
// display colours per style (ink, blue-green, splashed colour, night), as flight.py's PAL
const PAL = {
  HOR: [[.90, .86, .76], [.90, .85, .74], [.90, .86, .77], [.30, .37, .43]], TOP: [[.85, .79, .66], [.85, .78, .64], [.85, .80, .68], [.13, .20, .27]],
  FAR: [[.83, .83, .81], [.80, .84, .85], [.72, .84, .88], [.24, .32, .39]], CLOUD: [[.94, .92, .87], [.94, .92, .86], [.93, .94, .91], [.68, .73, .77]],
  CLSH: [[.74, .73, .70], [.76, .77, .76], [.62, .76, .78], [.25, .32, .39]] };
const v3s = a => a.map(c => new THREE.Vector3(...lin(c)));

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local'); renderer.xr.setFramebufferScaleFactor(lowCost ? .78 : .85); document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const world = new THREE.Group(); scene.add(world);
const rig = new THREE.Group(); scene.add(rig);
const xrCamera = new THREE.PerspectiveCamera(55, 1, .035, 400); rig.add(xrCamera);
const camera = new THREE.PerspectiveCamera(40, L.aspect[0] / L.aspect[1], 20, 200000);
THREE.Cache.enabled = true; const loader = new THREE.TextureLoader();
const tex = (p, srgb = true) => { const t = loader.load(ROOT + p.replace(/\.png$/i, '.webp'), undefined, undefined, () => { document.getElementById('status').textContent = 'Texture unavailable / 贴图加载失败: ' + p; }); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

// ---- the uniforms every material shares: where each style's front has reached this frame
const U = {
  worldScale: { value: 1 },
  xrEconomy: { value: false },
  org: { value: L.styles.spread_from.map(B2T) }, front: { value: [-400, -400, -400] }, edge: { value: [50, 250, 600] },
  sky: { value: [0, 0, 0] }, hor: { value: v3s(PAL.HOR) }, far: { value: v3s(PAL.FAR) }, top: { value: v3s(PAL.TOP) },
  cloud: { value: v3s(PAL.CLOUD) }, clsh: { value: v3s(PAL.CLSH) }, camPos: { value: new THREE.Vector3() } };
const NOISE = `
  float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p) { return .5 * vn(p) + .3 * vn(p * 2.03) + .2 * vn(p * 4.11); }
  uniform bool xrEconomy;
  uniform vec3 org[3]; uniform float front[3]; uniform float edge[3]; uniform float sky[3];
  uniform vec3 hor[4]; uniform vec3 far[4]; uniform vec3 top[4]; uniform vec3 cloud[4]; uniform vec3 clsh[4]; uniform vec3 camPos;
  // how far each style's front has come at this point: 0 = not yet, 1 = fully in (a ragged edge, like ink soaking into silk)
  vec3 bloom(vec3 w) { float wob = xrEconomy ? (vn(w / 690.) - .5) * .75 : fbm(w / 650.) - .5; vec3 m;
    for (int k = 0; k < 3; k++) m[k] = smoothstep(-1., 1., (front[k] - (distance(w, org[k]) + wob * edge[k] * 5.)) / edge[k]);
    return m; }
  vec3 chain(vec3 c[4], vec3 m) { return mix(mix(mix(c[0], c[1], m.x), c[2], m.y), c[3], m.z); }
  vec3 wash(vec3 col, vec3 m, float d) {             // aerial perspective: toward the pale far colour, then the silk
    vec3 mh = max(m, vec3(sky[0], sky[1], sky[2]));
    col = mix(col, chain(far, mh), (1. - exp(-d / 5500.)) * .72);
    return mix(col, chain(hor, mh), (1. - exp(-d / 15000.)) * .7); }`;
const VERT = `uniform float worldScale; varying vec2 vUv; varying vec3 vW; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz / worldScale; gl_Position = projectionMatrix * viewMatrix * w; }`;

// ---- the sky: silk by day, the painted night sky as the night comes down
const nightSky = tex('nb3/nightsky2.png');
const skyMat = new THREE.ShaderMaterial({ uniforms: { ...U, night: { value: 0 }, nsky: { value: nightSky }, res: { value: new THREE.Vector2(1, 1) } }, depthWrite: false, depthTest: false, side: THREE.BackSide,
  vertexShader: `varying vec3 vD; void main() { vD = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.)).xyww; }`,
  fragmentShader: NOISE + `uniform float night; uniform sampler2D nsky; uniform vec2 res; varying vec3 vD;
    void main() { vec3 d = normalize(vD); float g = smoothstep(0., .35, d.y); vec3 s = vec3(sky[0], sky[1], sky[2]);
      vec3 c = mix(chain(hor, s), chain(top, s), g);
      vec2 skyUv = vec2(atan(d.z, d.x) / 6.2831853 + .5, asin(clamp(d.y,-1.,1.)) / 3.14159265 + .5); if (night > .001) c = mix(c, texture2D(nsky, skyUv).rgb, night);
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }` });
const skyBox = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMat); skyBox.renderOrder = -2; skyBox.frustumCulled = false; world.add(skyBox);

// ---- the cloud sea: a soft sea of cloud by day, the painted ink-wash cloud sea (7 km tiles) by night
const seaNight = tex('nb3/cloudsea_night_b6.png'); seaNight.wrapS = seaNight.wrapT = THREE.RepeatWrapping;
const seaMat = new THREE.ShaderMaterial({ uniforms: { ...U, nt: { value: seaNight } }, vertexShader: VERT,
  fragmentShader: NOISE + `uniform sampler2D nt; varying vec3 vW;
    void main() { vec3 m = bloom(vW); float n = xrEconomy ? vn(vW * vec3(1. / 900., 1., 1. / 900.)) : fbm(vW * vec3(1. / 900., 1., 1. / 900.)) * .7 + fbm(vW / 180.) * .3;
      vec3 c = mix(chain(clsh, m), chain(cloud, m), smoothstep(.25, .75, n));
      if (!xrEconomy || m.z > .001) c = mix(c, texture2D(nt, vW.xz / 7000.).rgb, m.z);
      gl_FragColor = vec4(wash(c, m, distance(vW, camPos)), 1.);
      #include <colorspace_fragment>
    }` });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(240000, 240000).rotateX(-Math.PI / 2), seaMat);
sea.position.y = L.cloud_sea_top_m; sea.renderOrder = -1; world.add(sea);

// ---- 570 solid, world-anchored ink-painted mountains, using shared ridge geometries
const STY = L.styles.order, cards = [];
const peakFrag = NOISE + `uniform sampler2D t0, t1, t2, t3; uniform float shadow; uniform float hazeZ; uniform float hero; varying vec2 vUv; varying vec3 vW;
  void main() {
    float dist = distance(vW, camPos);
    if (dist < 90.) discard;
    vec3 m = bloom(vW);
    vec4 p;
    if (!xrEconomy) {
      p = mix(mix(mix(texture2D(t0,vUv),texture2D(t1,vUv),m.x),texture2D(t2,vUv),m.y),texture2D(t3,vUv),m.z);
    } else if (m.z >= .998) p = texture2D(t3, vUv);
    else {
      if (m.y >= .998) p = texture2D(t2,vUv);
      else {
        if (m.x >= .998) p = texture2D(t1,vUv);
        else {
          p = texture2D(t0,vUv);
          if (m.x > .002) p = mix(p,texture2D(t1,vUv),m.x);
        }
        if (m.y > .002) p = mix(p,texture2D(t2,vUv),m.y);
      }
      if (m.z > .002) p = mix(p,texture2D(t3,vUv),m.z);
    }
    if (p.a < .003) discard;
    vec3 col = mix(vec3(.033, .044, .062), p.rgb, shadow);                     // the colossus is a dark shadow until it rises whole
    col = mix(wash(col, m, dist), col, .55 * hero);                           // the colossus keeps its colour (about half the wash)
    col = mix(col, chain(hor, max(m, vec3(sky[0], sky[1], sky[2]))), smoothstep(0., 1700., vW.y - hazeZ));   // its top lost in the sky
    float al = p.a * smoothstep(90., 210., dist) * smoothstep(30., 210., vW.y + (xrEconomy ? (vn(vW / 280.) - .5) * 220. : (fbm(vW / 260.) - .5) * 320.));   // every foot melts into mist
    if (al < .003) discard;
    gl_FragColor = vec4(col, al);
    #include <colorspace_fragment>
  }`;
const mats={};
const volumes=createMountainVolumes(THREE,profileData);
const volumeShaders=mountainVolumeShaders(VERT,peakFrag);
const filmRoute=L.camera.filter((_,i)=>i%24===0).map(p=>({t:p.t,x:p.position[0],z:-p.position[1]}));
for (const p of L.peaks) {
  if (!mats[p.painting]) {
    const L_ = 'L2', t = STY.map(s => tex(p.textures[s].replace('_L1', '_' + L_)));
    mats[p.painting] = new THREE.ShaderMaterial({ uniforms: { ...U, t0: { value: t[0] }, t1: { value: t[1] }, t2: { value: t[2] }, t3: { value: t[3] },
      shadow: { value: 1 }, hazeZ: { value: 99999 }, hero: { value: p.colossus ? 1 : 0 } }, ...volumeShaders, transparent: true, depthWrite: true, side: THREE.FrontSide,forceSinglePass:true });
  }
  const mesh = new THREE.Mesh(volumes.get(p.painting,p.colossus?'near':'far'), mats[p.painting]);
  mesh.scale.set(p.width * (p.mirrored ? -1 : 1), p.height, Math.max(p.width*.70,p.height*.52));
  const base = B2T(p.base); mesh.position.copy(base); world.add(mesh);
  mesh.rotation.y=mountainYaw(base,filmRoute,p.rises_at_s);
  cards.push({mesh,p,base});
}
const giant = cards.find(c => c.p.colossus);

// ---- the moon, rising over the colossus as night falls
const moon = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600), new THREE.MeshBasicMaterial({ map: tex('moon.png'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
const glow = document.createElement('canvas'); glow.width = glow.height = 256; { const g = glow.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgba(205,220,235,1)'); r.addColorStop(.25, 'rgba(150,175,200,.35)'); r.addColorStop(1, 'rgba(120,150,180,0)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256); }
const halo = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glow), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
world.add(moon, halo);

// ---- the state of the world at time t
function setWorld(t) {
  const f = Math.min(L.camera.length - 1, Math.max(0, t * L.fps)), i = Math.floor(f), j = Math.min(i + 1, L.camera.length - 1), k = f - i, A = L.camera[i], Bc = L.camera[j];
  for (let s = 0; s < 3; s++) { U.front.value[s] = A.style_fronts_m[s] * (1 - k) + Bc.style_fronts_m[s] * k; U.edge.value[s] = A.style_edges_m[s] * (1 - k) + Bc.style_edges_m[s] * k; }
  const R = U.front.value, night = A.night_sky * (1 - k) + Bc.night_sky * k;
  U.sky.value = [ss((R[0] - 3000) / 20000), ss((R[1] - 500) / 9000), night]; skyMat.uniforms.night.value = ss((night - .35) / .65);
  const clamp = x => Math.min(Math.max(x, 0), 1);
  for (const c of cards) {                                                        // each peak rises out of the cloud on its own beat
    let e = 1 - (1 - clamp((t - c.p.rises_at_s) / c.p.rise_seconds)) ** 3;
    if (c.p.colossus) e = A.colossus_risen * (1 - k) + Bc.colossus_risen * k;     // half out as a shadow at 11.9 s, then all of it at 17.2 s
    c.mesh.position.y = c.base.y - (1 - e) * (c.p.height + 60);
  }
  giant.mesh.material.uniforms.shadow.value = 0.12 + 0.88 * ss((t - 16.9) / 1.1);
  giant.mesh.material.uniforms.hazeZ.value = 2600 + 4400 * ss((t - 17.3) / 0.8);
  const mz = 1500 + 10500 * ss((t - 20.4) / 3.6); moon.position.copy(B2T([L.moon_xy[0], L.moon_xy[1], mz])); moon.material.opacity = ss((t - 21.0) / 1.4);
  halo.position.copy(B2T([L.moon_xy[0], L.moon_xy[1] + 20, mz])); halo.material.opacity = 0.45 * moon.material.opacity;   // the halo just behind the moon
}
const Q0 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);   // Blender's world axes to three.js's
function filmCamera(t) {
  const f = Math.min(L.camera.length - 1, Math.max(0, t * L.fps)), i = Math.floor(f), j = Math.min(i + 1, L.camera.length - 1), k = f - i, A = L.camera[i], Bc = L.camera[j];
  camera.position.copy(B2T(A.position)).lerp(B2T(Bc.position), k);
  const qa = new THREE.Quaternion(A.quaternion_wxyz[1], A.quaternion_wxyz[2], A.quaternion_wxyz[3], A.quaternion_wxyz[0]);
  const qb = new THREE.Quaternion(Bc.quaternion_wxyz[1], Bc.quaternion_wxyz[2], Bc.quaternion_wxyz[3], Bc.quaternion_wxyz[0]);
  camera.quaternion.copy(Q0).multiply(qa.slerp(qb, k));
  setLens(A.lens_mm * (1 - k) + Bc.lens_mm * k);
}
function setLens(mm) { camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(L.sensor_width_mm / 2 / mm / camera.aspect)); camera.updateProjectionMatrix(); }


const $ = id => document.getElementById(id), END = (L.camera.length - 1) / L.fps;
let dirty = true;
let t = 6, playing = false, free = false, last = null, yaw = 0, pitch = 0, loadingError = false;
let lang = navigator.languages?.some(l => /^zh/i.test(l)) && /^zh/i.test(navigator.languages[0]) ? 'zh' : 'en';
let beforeXR = null;
let session = null, available = false, pending = false, stage = 0, statusKey = 'loading', ready = false;
const stages = [6, 12, 19.4, 25.9], keys = new Set();
const translations = {
 en: {subtitle:'Ink, Then Mountains · PICO Edition',play:'Play film',pause:'Pause',fly:'Free flight',film:'Back to film',vr:'Enter PICO VR',exit:'Exit PICO VR',timeline:'Timeline',loading:'Loading painted peaks…',ready:'Landscape ready',unsupported:'Windowed mode · immersive WebXR unavailable',entering:'Opening immersive mode…',active:'Raise a palm up and hold for 1 second to open controls. Hold aim on a button for 1 second to choose.',denied:'Could not start immersive VR. Windowed mode still works.',fault:'Some painted assets did not load. Reload to retry.',help:'Film mode follows the original route. In PICO, play, fly or choose a still view.',flyHelp:'Drag to look · WASD to fly · Q/E down/up · keys 1–4 for styles.',credit:'Original by Flowith'},
 zh: {subtitle:'墨落成山 · PICO 版',play:'播放影片',pause:'暂停',fly:'自由飞行',film:'返回影片',vr:'进入 PICO 全空间',exit:'退出 PICO 全空间',timeline:'时间轴',loading:'山峦加载中…',ready:'山水已就绪',unsupported:'窗口模式 · 此浏览器不支持沉浸式 WebXR',entering:'正在打开全空间…',active:'抬手、掌心朝上停留 1 秒打开控制；瞄准按钮停留 1 秒即可操作。',denied:'无法进入全空间，仍可使用窗口模式。',fault:'部分绘画资源加载失败，请刷新重试。',help:'影片沿原版路线播放；全空间可播放、自由飞行，也可停在观景点。',flyHelp:'拖动画面转向；WASD 移动、Q/E 升降，数字键 1–4 切换风格。',credit:'原作：Flowith'}
};
function ui() {
 const T = translations[lang]; document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
 $('subtitle').textContent=T.subtitle; $('play').textContent=playing?T.pause:T.play; $('fly').textContent=free?T.film:T.fly;
 $('vr').textContent=session?T.exit:T.vr; $('lang').textContent=lang==='en'?'中文':'EN'; $('timeline-label').textContent=T.timeline;
 $('status').textContent=T[statusKey]; $('vr').disabled=pending || !ready || (!available&&!session);
 const link=document.createElement('a'); link.href='https://github.com/flowith-ai/OpenShanshui'; link.textContent=T.credit;
 $('help').replaceChildren(document.createTextNode((free?T.flyHelp:T.help)+' '),link);
}
$('lang').onclick=()=>{lang=lang==='en'?'zh':'en';ui();};
function play(on) { playing=on;dirty=true;ui(); }
$('play').onclick=()=>{if (t>=END) t=0;play(!playing);};
$('seek').oninput=e=>{t=Number(e.target.value);dirty=true;};
function setFree(on) {
 free=on;
 if (on) {const e=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ'); yaw=e.y; pitch=e.x; setLens(24);}
 play(false);
}
$('fly').onclick=()=>setFree(!free);
const viewEl=renderer.domElement;
let drag=null;
viewEl.addEventListener('pointerdown', e=>{if(!free||session)return;drag=[e.clientX,e.clientY];viewEl.setPointerCapture(e.pointerId);});
viewEl.addEventListener('pointermove',e=>{if(!drag)return;yaw-=(e.clientX-drag[0])*.003;pitch=THREE.MathUtils.clamp(pitch-(e.clientY-drag[1])*.003,-1.4,1.4);drag=[e.clientX,e.clientY];});
for(const n of ['pointerup','pointercancel','lostpointercapture'])viewEl.addEventListener(n,()=>{drag=null;});
addEventListener('keydown',e=>{if(session||/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable)return;keys.add(e.code);
 if(e.code==='KeyF'&&!e.repeat)setFree(!free);if(free&&/^Digit[1-4]$/.test(e.code))t=stages[Number(e.code.slice(-1))-1];});
addEventListener('keyup',e=>keys.delete(e.code)); addEventListener('blur',()=>keys.clear());
function resize() {
 if(session)return; const w=innerWidth,h=innerHeight;
 renderer.setSize(w,h); dirty=true; camera.aspect=w/h; camera.updateProjectionMatrix();
}
addEventListener('resize',resize);resize();
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), midpoint=new THREE.Vector3(), rawHead=new THREE.Vector3();
const compression=.003;
const facing = new THREE.Euler();
const scrollCanvas=document.createElement('canvas');
scrollCanvas.width=SCROLL_WIDTH;scrollCanvas.height=SCROLL_HEIGHT;
const scrollTex=new THREE.CanvasTexture(scrollCanvas);scrollTex.colorSpace=THREE.SRGBColorSpace;
const scroll=new THREE.Mesh(new THREE.PlaneGeometry(1.36,.351),new THREE.MeshBasicMaterial({map:scrollTex,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
scroll.visible=false;scroll.renderOrder=20;scene.add(scroll);
const palm=createPalmMenu();
function overlay(w,h,width,height,order){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
 const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,height),new THREE.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));
 mesh.visible=false;mesh.renderOrder=order;scene.add(mesh);return {mesh,texture,ctx:canvas.getContext('2d'),w,h};
}
const palmTimer=overlay(144,144,.095,.095,23);
const aimTimer=overlay(144,144,.051,.051,23);
const seal=overlay(410,190,.34,.158,20);
const palmView=new THREE.Vector3(), ringView=new THREE.Vector3(), sealOffset=new THREE.Vector3(.34,-.27,-1.32);
let menuOpen=false,trackedHands=false,noHandsSince=null,dwellTarget=null,dwellLatch=null,outsideSince=null;
function paintRing(o,progress){
 const tick=Math.min(32,Math.floor(progress*32));
 if(o.tick===tick)return;
 o.tick=tick;const g=o.ctx;g.clearRect(0,0,144,144);
 g.lineWidth=12;g.lineCap='round';
 g.beginPath();g.arc(72,72,49,0,2*Math.PI);g.strokeStyle='#3d342bd6';g.stroke();
 if(tick){g.beginPath();g.arc(72,72,49,-Math.PI/2,-Math.PI/2+2*Math.PI*tick/32);g.strokeStyle='#fff0d3';g.stroke();}
 o.texture.needsUpdate=true;
}
function paintSeal(){
 const g=seal.ctx;g.clearRect(0,0,410,190);g.fillStyle='#873a31';g.beginPath();g.roundRect(14,16,382,160,26);g.fill();
 g.font='600 53px Georgia,serif';g.textAlign='center';g.fillStyle='#fff0d3';g.fillText(lang==='zh'?'控制':'Controls',205,88);
 g.font='28px sans-serif';g.fillText(lang==='zh'?'瞄准 1 秒':'Aim · 1 second',205,137);
 seal.texture.needsUpdate=true;
}
function hideMenu(){
 menuOpen=false;outsideSince=null;scroll.visible=false;pointer.visible=false;dwellTarget=null;dwellStarted=null;hover=null;dwellBucket=0;aimTimer.mesh.visible=false;
 document.body.dataset.xrControls='hidden';
}
function showMenu(){
 menuOpen=true;outsideSince=null;scroll.visible=true;seal.mesh.visible=false;scrollAnchored=false;dwellTarget=null;dwellStarted=null;hover=null;dwellBucket=0;
 document.body.dataset.xrControls='open';refreshScroll();showScroll();
}
function syncPalm(now,frame,view){
 const {position,orientation}=view,ref=renderer.xr.getReferenceSpace();
 const palmPose=palm.sample(now,frame,ref,session.inputSources,view);
 trackedHands=palmPose.tracked;
 if(trackedHands)noHandsSince=null;else noHandsSince??=now;
 const {progress,anchor,open}=palmPose;
 palmTimer.mesh.visible=Boolean(anchor&&!menuOpen&&!open);
 if(palmTimer.mesh.visible){
  palmTimer.mesh.position.set(anchor.x,anchor.y+.045,anchor.z).applyEuler(rig.rotation).add(rig.position);
  palmView.set(position.x,position.y,position.z).applyEuler(rig.rotation).add(rig.position);
  palmTimer.mesh.lookAt(palmView);paintRing(palmTimer,progress);
 }
 if(open&&!menuOpen)showMenu();
 const fallback=!menuOpen&&!trackedHands&&now-noHandsSince>=2300;
 if(fallback&&!seal.mesh.visible){
  paintSeal();
  const q=poseRotation;
  // Position only once while the fallback is offered, not in the center.
  facing.setFromQuaternion(q,'YXZ');
  seal.mesh.rotation.set(.10,rig.rotation.y+facing.y,0,'YXZ');
  seal.mesh.position.copy(poseXYZ).applyEuler(rig.rotation).add(rig.position);
  seal.mesh.position.add(ringView.copy(sealOffset).applyAxisAngle(THREE.Object3D.DEFAULT_UP,seal.mesh.rotation.y));
  seal.mesh.updateMatrixWorld(true);
 }
 seal.mesh.visible=fallback;
}

const pointer=new THREE.Mesh(new THREE.RingGeometry(.008,.012,24),new THREE.MeshBasicMaterial({color:0x9e342c,depthTest:false,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
pointer.visible=false;pointer.renderOrder=21;scene.add(pointer);
const tint=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({color:0x221d16,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,opacity:0}));
tint.visible=false;tint.frustumCulled=false;tint.renderOrder=9999;scene.add(tint);
const stageNames={en:['Ink awakens','Blue-green peaks','Colour washes','Moon over silk'],zh:['墨云初醒','青绿叠嶂','泼彩漫卷','长夜见月']};
const handStates=new Map(), candidates=new Map(), tracked=new Set();
const paint=scrollCanvas.getContext('2d'), raycaster=new THREE.Raycaster(), rayOrigin=new THREE.Vector3(), rayDirection=new THREE.Vector3(), rayRotation=new THREE.Quaternion();
const scrollUp=new THREE.Vector3(0,-.43,-1.60), poseXYZ=new THREE.Vector3(), poseRotation=new THREE.Quaternion(), tempVector=new THREE.Vector3();
let hover=null, dwellStarted=null, dwellBucket=0, switching=null, lastSelect=-Infinity, exitPending=false, scrollAnchored=false;
let appliedWorld=NaN, xrMode='view', motion=null, pendingNative=new Map(), liveHand=false;
const oldStance = new THREE.Vector3(), scenic = new THREE.Vector3(), lastBudget = new THREE.Vector3(Infinity,Infinity,Infinity);
const waypoints = L.camera.map(sample=>B2T(sample.position));
const travel = new THREE.Vector3();
if(options.get('xrtest')==='1')window.shanshuiXRTest=()=>({mode:xrMode,t,rig:rig.position.toArray(),mountains:cards.map(c=>c.mesh.rotation.y),palmProgress:palmTimer.mesh.visible?palmTimer.tick/32:null,menuOpen,outsideSince,dwellTarget,seal:seal.mesh.visible,forwardTarget:motion?.to.toArray(),assetShapes:cards.slice(0,4).map(c=>c.mesh.geometry.boundingBox.max.z-c.mesh.geometry.boundingBox.min.z),hitCoords:Object.fromEntries(BUTTONS.map(b=>[b.id,scroll.localToWorld(new THREE.Vector3((b.x+b.w/2)/SCROLL_WIDTH*1.36-.68,(.5-(b.y+b.h/2)/SCROLL_HEIGHT)*.351,.001)).sub(rig.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP,-rig.rotation.y).toArray()])),sealPos:seal.mesh.position.clone().sub(rig.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP,-rig.rotation.y).toArray()});

function refreshScroll(){
 const zh=lang==='zh',g=paint,fly=xrMode==='fly';
 g.clearRect(0,0,SCROLL_WIDTH,SCROLL_HEIGHT);
 const silk=g.createLinearGradient(0,0,SCROLL_WIDTH,SCROLL_HEIGHT);
 silk.addColorStop(0,'#f2dfb6');silk.addColorStop(.54,'#f9edcd');silk.addColorStop(1,'#dcc79a');
 const height=fly?310:228;
 g.fillStyle=silk;g.beginPath();g.roundRect(14,16,1172,height-28,24);g.fill();
 g.strokeStyle='#aa8c59';g.lineWidth=3;g.strokeRect(42,34,1116,height-62);
 for(const x of [19,1159]){g.fillStyle='#493c2e';g.fillRect(x,12,22,height-24);}
 g.fillStyle='#8d3b31';g.fillRect(77,48,76,59);
 g.font='700 29px Georgia,serif';g.textAlign='center';g.fillStyle='#fff0d3';g.fillText(zh?'山水':'INK',115,86);
 const title=xrMode==='play'?(zh?'墨卷游览':'Ink-scroll tour'):fly?(zh?'自由飞行':'Free flight'):stageNames[lang][stage];
 g.fillStyle='#322e26';g.font='600 43px Georgia,serif';g.fillText(title,590,78);
 g.fillStyle='#65543b';g.font='25px sans-serif';
 g.fillText(fly?(zh?'转头定方向 · 点按移动':'Face a direction, then tap to move'):(zh?'指向捏合 · 或转头瞄准停留':'Aim and pinch · or hold head aim'),591,114);
 const labels=zh?{prev:'上一景',next:'下一景',play:xrMode==='play'?'暂停':'播放',fly:fly?'停飞':'飞行',hide:'收卷',exit:'退出全空间',back:'后退',forward:'前进',up:'上升',down:'下降'}:{prev:'Previous',next:'Next view',play:xrMode==='play'?'Pause':'Play',fly:fly?'Stop flight':'Free flight',hide:'Hide',exit:'Exit Full Space',back:'Back',forward:'Forward',up:'Rise',down:'Lower'};
 for(const b of BUTTONS){
  if(!fly&&b.y>=221)continue;
  const selected=hover===b.id;
  g.fillStyle=selected?'#8d3b31':'#f6eacd';g.strokeStyle='#8d3b31';g.lineWidth=selected?4:2;
  g.beginPath();g.roundRect(b.x,b.y,b.w,b.h,12);g.fill();g.stroke();
  g.fillStyle=selected?'#fff0d3':'#57322b';g.font='600 35px Georgia,serif';
  g.textBaseline='middle';
  g.fillText(labels[b.id],b.x+b.w/2,b.y+b.h/2,b.w-16);
  g.textBaseline='alphabetic';
  if(selected&&dwellBucket){g.fillStyle='#fff0d3';g.fillRect(b.x+12,b.y+b.h-11,(b.w-24)*dwellBucket/24,4);}
 }
 scrollTex.needsUpdate=true;
}
function setScrollHover(id,progress=0){
 const bucket=Math.floor(progress*24);
 if(id!==hover||bucket!==dwellBucket){hover=id;dwellBucket=bucket;refreshScroll();}
}
function showScroll(){
 if(scrollAnchored)return;
 facing.setFromQuaternion(poseRotation,'YXZ');
 scroll.rotation.set(.16,rig.rotation.y + facing.y,0,'YXZ');
 // Anchor once per stop; the scroll does not chase the user’s head.
 scroll.position.copy(poseXYZ).applyEuler(rig.rotation).add(rig.position);
 tempVector.copy(scrollUp);
 tempVector.applyAxisAngle(THREE.Object3D.DEFAULT_UP,scroll.rotation.y);
 scroll.position.add(tempVector);
 scroll.updateMatrixWorld(true);scrollAnchored=true;
}
function aimRay(p,q){
 rayOrigin.set(p.x,p.y,p.z).applyEuler(rig.rotation).add(rig.position);
 rayRotation.set(q.x,q.y,q.z,q.w);
 rayDirection.set(0,0,-1).applyQuaternion(rayRotation).applyEuler(rig.rotation);
 raycaster.set(rayOrigin,rayDirection);
 const target=menuOpen?scroll:seal.mesh.visible?seal.mesh:null;
 if(!target)return null;
 const hit=raycaster.intersectObject(target,false)[0];
 if(!hit)return null;
 if(menuOpen&&xrMode!=='fly'&&hit.uv.y<.26)return null;
 return {id:menuOpen?hitScroll(hit.uv.x,hit.uv.y,xrMode==='fly'):'open',point:hit.point};
}
function selectControl(id,now){
 if(!id||(switching&&id!=='exit')||exitPending||now-lastSelect<350||(!menuOpen&&id!=='open'))return false;
 lastSelect=now;
 dwellLatch=id;dwellStarted=null;setScrollHover(null);pointer.visible=false;
 if(id==='open'){showMenu();}
 else if(id==='hide'){hideMenu();}
 else if(id==='exit'){
  exitPending=true;session.end().catch(()=>{exitPending=false;});
 }else if(id==='prev'||id==='next'){
  changeMode('view');
  switching={since:now,next:(stage+(id==='next'?1:stages.length-1))%stages.length,changed:false};tint.visible=true;
 }else if(id==='play'){
  if(xrMode==='play')changeMode('view');
  else {
   if(t>=END-.02){t=0;updateScenic();scrollAnchored=false;}
   changeMode('play');
  }
 }else if(id==='fly'){
  changeMode(xrMode==='fly'?'view':'fly');
 }else if(xrMode==='fly'&&!motion){
  travel.set(0,0,-1).applyQuaternion(poseRotation).applyEuler(rig.rotation);travel.y=0;
  if(travel.lengthSq()<.01)travel.set(0,0,-1).applyEuler(rig.rotation);
  travel.normalize();
  const target=rig.position.clone();
  if(id==='up'||id==='down')target.y+=(id==='up'?1:-1)*.48;
  else if(id==='back'||id==='forward')target.addScaledVector(travel,(id==='forward'?1:-1)*.85);
  const maxRadius=105;
  target.x=THREE.MathUtils.clamp(target.x,-maxRadius,maxRadius);
  target.z=THREE.MathUtils.clamp(target.z,-maxRadius,maxRadius);
  target.y=THREE.MathUtils.clamp(target.y,(L.cloud_sea_top_m+90)*compression,30);
  motion={since:now,from:rig.position.clone(),to:target};
 }
 return true;
}
function pollControls(now,frame,pose){
 const reference=renderer.xr.getReferenceSpace();
 poseXYZ.set(pose.position.x,pose.position.y,pose.position.z);
 poseRotation.set(pose.orientation.x,pose.orientation.y,pose.orientation.z,pose.orientation.w);
 if(menuOpen)showScroll();
 syncPalm(now,frame,pose);
 if(switching){
  const elapsed=now-switching.since;
  if(elapsed>=145&&!switching.changed){outsideSince=null;stage=switching.next;applyStage();if(menuOpen)showScroll();switching.changed=true;}
  if(elapsed>=290){switching=null;tint.visible=false;}
  else{
   tint.material.opacity=Math.min(1,elapsed/145,(290-elapsed)/145);
   tint.position.copy(poseXYZ).add(tempVector.set(0,0,-.18).applyQuaternion(poseRotation)).applyEuler(rig.rotation).add(rig.position);
   tint.quaternion.setFromEuler(rig.rotation).multiply(poseRotation);
  }
  return;
 }
 const inputs=session.inputSources;
 let handAim=null,systemAim=null,controllerAim=null,continuousRay=false,continuousAim=null;
 candidates.clear();
 for(const input of inputs){
  const ray=readTarget(frame,input,reference);
  if(!ray)continue;
  const hit=aimRay(ray.transform.position,ray.transform.orientation);
  if(input.targetRayMode==='gaze'){continuousRay=true;continuousAim??=hit;}
  if(hit?.id){
   candidates.set(input,hit);
   if(input.targetRayMode==='gaze'||input.targetRayMode==='transient-pointer')systemAim??=hit;
   else if(input.hand)handAim??=hit;
   else controllerAim??=hit;
  }
 }
 const headAim=aimRay(pose.position,pose.orientation);
 tracked.clear();liveHand=false;
 for(const input of inputs){
  if(!input.hand||input.targetRayMode!=='tracked-pointer'||typeof frame.getJointPose!=='function')continue;
  const key=input.handedness==='none'?input:input.handedness;
  tracked.add(key);
  const joint=name=>{
   const space=input.hand.get(name);
   try{return space ? frame.getJointPose(space,reference)?.transform.position : null;}catch{return null;}
  };
  const thumb=joint('thumb-tip'),finger=joint('index-finger-tip'),wrist=joint('wrist'),knuckle=joint('index-finger-metacarpal');
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  const palm=wrist&&knuckle?distance(wrist,knuckle):0;
  const ratio=thumb&&finger&&palm>.015?distance(thumb,finger)/palm:NaN;
  if(Number.isFinite(ratio))liveHand=true;
  const [state,pressed]=stepPinch(handStates.get(key),ratio,now);
  // Only mark a press when the pinch resolves to a deliberate target.
  if(pressed&&!hasPendingNative(input,now)){
   const target=systemAim||candidates.get(input)||headAim;
   if(!selectControl(target?.id,now))state.handledAt=handStates.get(key)?.handledAt??-Infinity;
  }
  handStates.set(key,state);
 }
 for(const [key,state] of handStates)if(!tracked.has(key)&&now-(state.handledAt??-Infinity)>750)handStates.delete(key);
 if(switching||exitPending)return;
 const usingController=!liveHand&&!trackedHands&&controllerAim;
 const selected=systemAim||handAim||usingController||headAim;
 const aim=continuousRay?continuousAim:headAim; // A standard WebXR gaze ray is not raw eye data.
 if(menuOpen){
  if(aim)outsideSince=null;else outsideSince??=now;
  if(outsideSince!==null&&now-outsideSince>=1000){hideMenu();return;}
 }
 if(selected?.id){
  pointer.visible=menuOpen;pointer.position.copy(selected.point).addScaledVector(tempVector.set(0,0,1).applyEuler(scroll.rotation),.003);
  pointer.rotation.copy(scroll.rotation);
 }else pointer.visible=false;
 if(!aim?.id||aim.id!==dwellLatch)dwellLatch=null;
 if(aim?.id&&aim.id!==dwellLatch){
  if(aim.id!==dwellTarget){dwellStarted=now;dwellTarget=aim.id;}
  dwellStarted??=now;
  const progress=dwell(now,dwellStarted);
  aimTimer.mesh.visible=true;
  aimTimer.mesh.position.copy(aim.point).addScaledVector(tempVector.set(0,0,1).applyEuler((menuOpen?scroll:seal.mesh).rotation),.018);
  aimTimer.mesh.rotation.copy((menuOpen?scroll:seal.mesh).rotation);paintRing(aimTimer,progress);
  if(menuOpen)setScrollHover(aim.id,progress);
  if(progress===1&&selectControl(aim.id,now)){dwellLatch=aim.id;aimTimer.mesh.visible=false;}
 }else{
  aimTimer.mesh.visible=false;dwellStarted=null;dwellTarget=null;if(menuOpen)setScrollHover(selected?.id??null);
 }
}
function readTarget(frame,input,reference){
 try{return input?.targetRaySpace&&frame?.getPose(input.targetRaySpace,reference);}catch{return null;}
}
function hasPendingNative(input,now){
 const own=pendingNative.get(input);
 if(own?.id&&now-own.time<900)return true;
 for(const [source,start] of pendingNative){
  if(now-start.time>900){pendingNative.delete(source);continue;}
  if(source.targetRayMode==='transient-pointer'&&start.id)return true;
 }
 return false;
}
function changeMode(mode){
 outsideSince=null;xrMode=mode;motion=null;document.body.dataset.xrMode=mode;refreshScroll();
}
function updateScenic(){
 const f=Math.min(waypoints.length-1,Math.max(0,t*L.fps)), i=Math.floor(f);
 scenic.copy(waypoints[i]).lerp(waypoints[Math.min(i+1,waypoints.length-1)],f-i).multiplyScalar(compression);
 oldStance.copy(rig.position);rig.position.copy(scenic);
 if(scrollAnchored||seal.mesh.visible){travel.copy(rig.position).sub(oldStance);if(scrollAnchored)scroll.position.add(travel);if(seal.mesh.visible){seal.mesh.position.add(travel);seal.mesh.updateMatrixWorld(true);}}
}
function updateBudget(){
 if(lastBudget.distanceToSquared(rig.position)<1.3)return;
 lastBudget.copy(rig.position);
 const center=scenic.copy(rig.position).divideScalar(compression);
 const ranked=cards.filter(c=>!c.p.colossus).map(c=>({
  c,score:Math.max(c.p.width,c.p.height)/Math.max(150,c.base.distanceTo(center))
 })).sort((a,b)=>b.score-a.score).slice(0,lowCost?131:179);
 const visible=new Set(ranked.map(x=>x.c));
 const near=new Set(ranked.slice(0,lowCost?20:35).map(x=>x.c));
 for(const c of cards){
  c.mesh.visible=!!c.p.colossus||visible.has(c);
  if(c.mesh.visible)c.mesh.geometry=volumes.get(c.p.painting,c.p.colossus||near.has(c)?'near':'far');
 }
}
function applyStage() {
 t=stages[stage]; document.body.dataset.viewpoint=String(stage+1);filmCamera(t);
 facing.setFromQuaternion(camera.quaternion,'YXZ');
 rig.rotation.y=facing.y;updateScenic();scrollAnchored=false;refreshScroll();updateBudget();
}
function updateXRMode(now,dt){
 if(xrMode==='play'){
  // Translate along the original route; do not inject its changing roll/yaw into the headset.
  t=Math.min(END,t+dt);updateScenic();
  if(t>=END)changeMode('view');
 }
 if(motion){
  const a=Math.min(1,Math.max(0,(now-motion.since)/560));
  oldStance.copy(rig.position);
  rig.position.copy(motion.from).lerp(motion.to,ss(a));
  if(scrollAnchored||seal.mesh.visible){travel.copy(rig.position).sub(oldStance);if(scrollAnchored)scroll.position.add(travel);if(seal.mesh.visible){seal.mesh.position.add(travel);seal.mesh.updateMatrixWorld(true);}}
  if(a===1)motion=null;
 }
 if(scrollAnchored)scroll.updateMatrixWorld(true);
 updateBudget();
}
function finishXR(){
 if(meter){reportXR={...meter.report(),refreshRate,lowCost};meter=null;}
 U.xrEconomy.value=false;
 session=null; pending=false;hideMenu();palm.reset();seal.mesh.visible=false;palmTimer.mesh.visible=false;dwellLatch=null;noHandsSince=null;delete document.body.dataset.xrControls;delete document.body.dataset.xrMode; delete document.body.dataset.viewpoint;pendingNative.clear();motion=null;liveHand=false; scroll.visible=false; pointer.visible=false; tint.visible=false; switching=null; exitPending=false; dwellStarted=null; hover=null; dwellBucket=0; lastSelect=-Infinity; handStates.clear(); world.scale.setScalar(1); U.worldScale.value=1;
 for(const c of cards)c.mesh.visible=true;
 if(beforeXR){
  ({t,playing,free,yaw,pitch}=beforeXR);
  camera.position.copy(beforeXR.position);camera.quaternion.copy(beforeXR.orientation);
  camera.fov=beforeXR.fov;camera.updateProjectionMatrix();beforeXR=null;
 }
 last=null; requestAnimationFrame(resize); statusKey=loadingError?'fault':available?'ready':'unsupported';ui();
}
$('vr').onclick=async()=>{
 if(session){await session.end().catch(()=>{});return;}
 if(!available||pending)return;
 pending=true; statusKey='entering'; ui();
 try{
  // Request session synchronously from the click to preserve transient activation.
  const requested=navigator.xr.requestSession('immersive-vr',{optionalFeatures:['hand-tracking']});
  const s=await requested; session=s; s.addEventListener('end',finishXR,{once:true});
  const visible=()=>session===s&&!document.hidden&&s.visibilityState!=='hidden'&&s.visibilityState!=='visible-blurred';
  s.addEventListener('selectstart',event=>{
   const ref=renderer.xr.getReferenceSpace(),input=event.inputSource;
   if(!visible()||!ref||(!scrollAnchored&&!seal.mesh.visible))return;
   const ray=readTarget(event.frame,input,ref);
   const id=ray?aimRay(ray.transform.position,ray.transform.orientation)?.id:null;
   pendingNative.set(input,{id,time:performance.now()});
  });
  s.addEventListener('select',event=>{
   const input=event.inputSource, now=performance.now();
   const key=input.handedness==='none'?input:input.handedness;
   const start=pendingNative.get(input);pendingNative.delete(input);
   if(!visible()||(!scrollAnchored&&!seal.mesh.visible))return;
   const system=input.targetRayMode==='transient-pointer'||input.targetRayMode==='gaze';
   if(!system&&!input.hand&&input.targetRayMode==='tracked-pointer'&&(liveHand||trackedHands))return;
   if(input.hand&&nativeHandSelectIsDuplicate(handStates.get(key),now))return;
   if(system&&Array.from(handStates.values()).some(state=>now-(state.handledAt??-Infinity)<450))return;
   const reference=renderer.xr.getReferenceSpace();
   if(!reference)return;
   const ray=readTarget(event.frame,input,reference);
   const id=ray?aimRay(ray.transform.position,ray.transform.orientation)?.id:null;
   const recorded=now-(start?.time??-Infinity)<1400 ? start : null;
   if(recorded?.id&&id&&id!==recorded.id)return;
   // A system transient ray may retire by select; only use a target actually hit at selectstart.
   const target=id||(!ray&&system?recorded?.id:null);
   if(selectControl(target,now)&&input.hand)handStates.set(key,{armed:false,closed:true,handledAt:now,trackedAt:now});
  });
  s.addEventListener('visibilitychange',()=>{
   dwellStarted=null;dwellTarget=null;dwellLatch=null;outsideSince=null;last=null;handStates.clear();pendingNative.clear();motion=null;liveHand=false;palm.reset();palmTimer.mesh.visible=false;aimTimer.mesh.visible=false;meter?.interrupt();
   if(!visible()&&xrMode==='play')changeMode('view');
  });
  s.addEventListener('inputsourceschange',()=>{dwellStarted=null;});
  beforeXR={t,playing,free,yaw,pitch,position:camera.position.clone(),orientation:camera.quaternion.clone(),fov:camera.fov};
  playing=false;free=false;keys.clear();stage=0;lastBudget.set(Infinity,Infinity,Infinity);changeMode('view');applyStage();
  world.scale.setScalar(compression);U.worldScale.value=compression;U.xrEconomy.value=lowCost;hideMenu();
  await renderer.xr.setSession(s); if(session!==s)return;
  last=null;pending=false;statusKey='active';ui();
  refreshRate=Number.isFinite(s.frameRate)?s.frameRate:null;
  if(profileXR){meter=createXRFrameMeter();reportXR=null;}
  const supported=Array.from(s.supportedFrameRates??[]).find(hz=>Math.abs(hz-90)<.5);
  if(typeof s.updateTargetFrameRate==='function' && supported!==undefined) {
   Promise.resolve().then(()=>s.updateTargetFrameRate(supported)).then(()=>{if(session===s)refreshRate=Number.isFinite(s.frameRate)?s.frameRate:null;}).catch(()=>{});
  }
 }catch{
  if(session)await session.end().catch(()=>{}); if(session)finishXR();
  pending=false;statusKey='denied';ui();
 }
};
document.addEventListener('visibilitychange',()=>{last=null;keys.clear();meter?.interrupt();if(document.hidden&&session){palm.reset();pendingNative.clear();palmTimer.mesh.visible=false;aimTimer.mesh.visible=false;dwellStarted=null;dwellTarget=null;dwellLatch=null;outsideSince=null;motion=null;if(xrMode==='play')changeMode('view');}});
renderer.setAnimationLoop((now,xrFrame)=>{
 if(!ready&&!session)return;
 const dt=last===null?0:Math.min(.08,Math.max(0,(now-last)/1000));last=now;
 if(!session&&!playing&&!free&&!dirty)return;
 dirty=false;
 if(session&&xrFrame){
  const pose=xrFrame.getViewerPose(renderer.xr.getReferenceSpace());
  if(!pose){meter?.interrupt();dwellStarted=null;dwellTarget=null;dwellLatch=null;outsideSince=null;handStates.clear();pendingNative.clear();motion=null;last=null;palm.reset();palmTimer.mesh.visible=false;aimTimer.mesh.visible=false;if(xrMode==='play')changeMode('view');return;}
  const inTransition=!!switching;
  if(document.hidden||session?.visibilityState==='hidden'||session?.visibilityState==='visible-blurred'){meter?.interrupt();last=null;return;}
  updateXRMode(now,dt);pollControls(now,xrFrame,pose.transform);
  if(inTransition||switching)meter?.interrupt();else meter?.record(now);
  const p=pose.transform.position;
  rawHead.set(p.x,p.y,p.z).applyEuler(rig.rotation).add(rig.position);
  midpoint.copy(rawHead).divideScalar(compression);
 } else {
  if(playing){t=Math.min(END,t+dt);if(t>=END)play(false);}
  if(!free) filmCamera(t);
  else{
   camera.quaternion.setFromEuler(new THREE.Euler(pitch,yaw,0,'YXZ'));
   const sp=(keys.has('ShiftLeft')||keys.has('ShiftRight')?2400:600)*dt;
   camera.getWorldDirection(fwd);right.crossVectors(fwd,camera.up).normalize();
   camera.position.addScaledVector(fwd,sp*(Number(keys.has('KeyW'))-Number(keys.has('KeyS'))));
   camera.position.addScaledVector(right,sp*(Number(keys.has('KeyD'))-Number(keys.has('KeyA'))));
   camera.position.y=Math.max(L.cloud_sea_top_m+30,camera.position.y+sp*(Number(keys.has('KeyE'))-Number(keys.has('KeyQ'))));
  }
  midpoint.copy(camera.position);
 }
 if(session&&!xrFrame)return;
 if(!session){$('seek').value=t;$('time').textContent=t.toFixed(1)+' s';}
 if(t!==appliedWorld){setWorld(t);appliedWorld=t;}U.camPos.value.copy(midpoint);skyBox.position.copy(midpoint);
 // Fixed precomputed mountain transforms; never follow camera or headset heading.

 moon.rotation.y=halo.rotation.y=Math.atan2(midpoint.x-moon.position.x,midpoint.z-moon.position.z);
 sea.position.x=midpoint.x;sea.position.z=midpoint.z;
 renderer.render(scene,session&&xrFrame?xrCamera:camera);
});
THREE.DefaultLoadingManager.onError=()=>{loadingError=true;statusKey='fault';ui();};
THREE.DefaultLoadingManager.onLoad=()=>{ready=!loadingError;dirty=true;for(const id of ['play','seek','fly'])$(id).disabled=!ready;statusKey=loadingError?'fault':available?'ready':'unsupported';ui();};
if (isSecureContext && navigator.xr) navigator.xr.isSessionSupported('immersive-vr').then(ok=>{available=ok;if(ready)statusKey=ok?'ready':'unsupported';ui();},()=>{});
const qt = new URLSearchParams(location.search).get('t');if(qt!==null&&Number.isFinite(Number(qt)))t=THREE.MathUtils.clamp(Number(qt),0,END);
$('seek').max=END;ui();
