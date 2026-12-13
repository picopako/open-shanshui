// Closed shared ridge meshes derived from the MIT OpenShanshui ink paintings.
// Both eyes see the same fixed-world profile, not per-eye/view-facing layers.
const TAU=Math.PI*2;
const PRESETS={near:[26,18],far:[13,10]};
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,t)=>{const k=Math.max(0,Math.min(1,(t-a)/(b-a)));return k*k*(3-2*k)};
function sample(rows,y){
  let i=1;
  while(i<rows.length-1&&rows[i][0]<y)i++;
  const a=rows[i-1],b=rows[i],t=Math.max(0,Math.min(1,(y-a[0])/Math.max(1e-6,b[0]-a[0])));
  return [lerp(a[1],b[1],t),lerp(a[2],b[2],t),lerp(a[3],b[3],t)];
}
export function createMountainVolumes(THREE,{profiles}){
  const cache=new Map();
  function get(painting,quality='near'){
    const name=painting+'|'+quality;
    if(cache.has(name))return cache.get(name);
    const rows=profiles[painting]?.rows;
    if(!rows||rows.length<2||!PRESETS[quality])throw Error('Missing mountain profile '+name);
    const [latitude,segments]=PRESETS[quality];
    const xyz=[],uv=[],ink=[],index=[];
    const ymin=rows[0][0], ymax=rows.at(-1)[0];
    const seed=[...painting].reduce((s,c)=>s*7+c.charCodeAt(0),11)*.000017;
    const bottom=sample(rows,ymin), top=sample(rows,ymax);
    function tip(y,middle,paintY){
      const i=xyz.length/3;
      xyz.push(middle-.5,y,0);uv.push(middle,paintY);ink.push(middle,paintY);return i;
    }
    const foot=tip(0,bottom[2],ymin);
    for(let j=0;j<=latitude;j++){
      // Leave more contour detail near the irregular crest.
      const f=j/latitude,y=lerp(ymin,ymax,1-(1-f)**1.22);
      const [left,right,solid]=sample(rows,y);
      const center=(left+right)*.5, width=(right-left)*.5;
      const crown=Math.max(.06,width*2)**.55;
      const axial=.47*crown*(1-.2*f);
      for(let s=0;s<segments;s++){
        const a=TAU*s/segments;
        const side=Math.cos(a),face=Math.sin(a);
        // Asymmetric depth and horizontal strata. The front projection still
        // has the exact left/right envelope of the original paint at this y.
        const crag=1+.145*Math.cos(3*a+seed+f*9)+.085*Math.sin(5*a-f*17);
        const x=center+width*side;
        const z=axial*face*crag+(f*(1-f))*.14*Math.sin(seed+f*7);
        xyz.push(x-.5,y,z);
        // Front retains the same UV lookup; on the sides sample inward enough
        // to avoid the slivers of transparent WebP padding. Back is paper tone.
        const wrap=.5+.31*Math.cos(a-.65);
        const sideBlend=1-smooth(.10,.94,face);
        uv.push(lerp(x,wrap,sideBlend),y);
        ink.push(solid,y);
      }
    }
    const apex=tip(Math.min(1,ymax+.009),top[2],ymax);
    for(let s=0;s<segments;s++){
      const next=(s+1)%segments;
      index.push(foot,1+s,1+next);
      for(let j=0;j<latitude;j++){
        const a=1+j*segments+s,b=1+j*segments+next;
        index.push(a,a+segments,b,b,a+segments,b+segments);
      }
      const a=1+latitude*segments+s,b=1+latitude*segments+next;
      index.push(a,apex,b);
    }
    const geom=new THREE.BufferGeometry();
    geom.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
    geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geom.setAttribute('inkInset',new THREE.Float32BufferAttribute(ink,2));
    geom.setIndex(index);
    geom.computeVertexNormals();geom.computeBoundingBox();geom.computeBoundingSphere();
    cache.set(name,geom);return geom;
  }
  return {get};
}
// Insert only the mountain-specific variations in the existing wash shader.
export function mountainVolumeShaders(vertex, fragment){
  const swap=(src,from,to)=>{
    if(!src.includes(from))throw Error('Volume shader anchor missing: '+from);
    return src.replace(from,to);
  };
  const vars='varying vec2 vInkInset; varying vec3 vRidgeNormal;';
  const vertexShader=swap(
    'attribute vec2 inkInset; '+vars+' '+vertex,
    'vUv = uv;', 'vUv = uv; vInkInset = inkInset; vRidgeNormal = normal;'
  );
  let fragmentShader=vars+' '+fragment;
  fragmentShader=swap(fragmentShader,
    'if (p.a < .003) discard;',
    `if (p.a < .09) {
      // This surface is solid; transparency around the original edges is
      // painting padding, not a hole through the rock.
      vec4 inland = m.z > .5 ? texture2D(t3,vInkInset) : m.y > .5 ? texture2D(t2,vInkInset) : m.x > .5 ? texture2D(t1,vInkInset) : texture2D(t0,vInkInset);
      vec3 paperShade = mix(vec3(.29,.31,.28),vec3(.052,.083,.105),m.z);
      inland.rgb = mix(paperShade, inland.rgb, smoothstep(.01,.2,inland.a));
      p.rgb = mix(inland.rgb, p.rgb, smoothstep(.02,.09,p.a));
    }
    p.a=1.;
    vec3 normalRidge=normalize(vRidgeNormal);
    float sideShade = 1. - smoothstep(.16,.84,normalRidge.z);
    p.rgb *= 1. - sideShade * (.12 + .13 * smoothstep(0.,1.,-normalRidge.x));`);
  return {vertexShader,fragmentShader};
}
// Closest pre-existing point on the authored flight route, sampled offline-like
// at startup, not anywhere near the head pose or render loop.
export function mountainYaw(base,filmRoute,startTime=0){
  let best=Infinity,x=base.x,z=base.z+1;
  for(const p of filmRoute){
    if(p.t<startTime-.15)continue;
    const d=(p.x-base.x)**2+(p.z-base.z)**2;
    if(d<best&&d>10000){best=d;x=p.x;z=p.z;}
  }
  return Math.atan2(x-base.x,z-base.z);
}
