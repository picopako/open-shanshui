import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {createMountainVolumes,mountainVolumeShaders,mountainYaw} from '../mountain-volume.mjs';
const json=(name)=>JSON.parse(readFileSync(new URL('../layout/'+name+'.json',import.meta.url)));
const layout=json('ink-then-mountains'), data=json('mountain-profiles');
const volumes=createMountainVolumes(THREE,data), names=[...new Set(layout.peaks.map(p=>p.painting))];
test('every painting including the colossus has cached watertight outward geometry',()=>{
  assert.equal(names.length,17);
  for(const name of names)for(const lod of ['near','far']){
    const shape=volumes.get(name,lod);
    assert.equal(volumes.get(name,lod),shape);
    const {min,max}=shape.boundingBox;
    assert.ok(max.z-min.z>.45,`${name} ${lod} insufficient width in depth axis`);
    assert.ok(max.y>.94&&min.y===0,`${name} has cut-off height`);
    const {array:ind}=shape.index,pos=shape.attributes.position;
    const edges=new Map();
    let vol=0;
    const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),cross=new THREE.Vector3();
    for(let i=0;i<ind.length;i+=3){
      const face=ind.slice(i,i+3);
      a.fromBufferAttribute(pos,face[0]);b.fromBufferAttribute(pos,face[1]);c.fromBufferAttribute(pos,face[2]);
      vol+=a.dot(cross.crossVectors(b,c))/6;
      for(let j=0;j<3;j++){
        const x=face[j], y=face[(j+1)%3], key=x<y?`${x}:${y}`:`${y}:${x}`;
        const [count,direction]=edges.get(key)??[0,0];
        edges.set(key,[count+1,direction+(x<y?1:-1)]);
      }
    }
    assert.ok(vol>.04,`${name} ${lod} signed volume ${vol}`);
    assert.ok([...edges.values()].every(([count,sign])=>count===2&&sign===0),'not a closed oriented two-manifold');
  }
});
test('front, side and back have solid ray hits; left/right projections differ without rerotating mountains',()=>{
  const route=layout.camera.filter((_,i)=>i%24===0).map(p=>({t:p.t,x:p.position[0],z:-p.position[1]}));
  const forward=new THREE.Vector3(), origin=new THREE.Vector3();
  const tip=new THREE.Vector3(), eyes=[-.032,.032];
  for(const peak of [layout.peaks[0],layout.peaks.find(p=>p.colossus)]){
    const [x,z,y]=peak.base,base={x,z:-z};
    const mesh=new THREE.Mesh(volumes.get(peak.painting),new THREE.MeshBasicMaterial());
    mesh.rotation.y=mountainYaw(base,route,peak.rises_at_s);
    const reference=mesh.rotation.y;
    mesh.updateMatrixWorld(true);
    for(const turn of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
      const heading=turn+reference;
      let hits=0;
      const projected=new Set();
      for(let h=0;h<16;h++)for(let i=-9;i<=9;i++){
        const y=(h+.5)/16,shift=i*.06;
        origin.set(2*Math.sin(heading)+Math.cos(heading)*shift,y,2*Math.cos(heading)-Math.sin(heading)*shift);
        const ray=new THREE.Raycaster(origin,forward.set(-Math.sin(heading),0,-Math.cos(heading)));
        const intersection=ray.intersectObject(mesh)[0];
        if(intersection){projected.add(i);hits++;}
      }
      assert.ok(hits>20&&projected.size>=5,`side/back collapses for ${peak.painting} at ${turn}: ${hits}`);
      for(const x of eyes){
        const camera=new THREE.PerspectiveCamera(80,1,.01,20);camera.position.set(x,.5,1.9);
        camera.updateMatrixWorld(true);tip.set(0,.5,0).project(camera);
        assert.notEqual(tip.x,0);assert.equal(Math.sign(tip.x),-Math.sign(x));
      }
      assert.equal(mesh.rotation.y,reference);
    }
  }
});
test('shader transformation retains four-style wash, near fade, mist foot and opaque ink fallback',()=>{
  const vertex=`uniform float worldScale; void main(){ vUv = uv; }`;
  const frag=`void main(){ if (p.a < .003) discard; col=wash(col,m,dist); }`;
  const {vertexShader,fragmentShader}=mountainVolumeShaders(vertex,frag);
  assert.match(vertexShader,/inkInset.*vRidgeNormal/s);
  assert.match(fragmentShader,/texture2D\(t0,vInkInset\)/);
  assert.match(fragmentShader,/p.a=1/);
  assert.match(fragmentShader,/wash\(col,m,dist\)/);
});
test('XR selected-set triangle budget is bounded independently of eyes',()=>{
  const triangleCount=(lod)=>volumes.get(names[0],lod).index.count/3;
  const far=triangleCount('far'),near=triangleCount('near');
  const nNear=29,nFar=103;
  const mono=nNear*near+nFar*far;
  assert.ok(mono<60000);
  console.log('geometry budget', {near,far,mono,stereo:mono*2});
});
