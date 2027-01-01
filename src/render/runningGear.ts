import * as THREE from 'three';
import { TANK_CLASSES } from '../sim/tanks';
import type { Tank } from '../sim/game';
import type { Terrain } from '../sim/terrain';

// One draw call for both loops. Distances are in the GLBs' 50-unit tread frame.
const count = 36, run = 39, radius = 4.85;
const bend = Math.PI*radius, length = 2*(run+bend);
export class RunningGear {
  private pivot = new THREE.Object3D();
  private shoes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.68,1.15,7.9),
    new THREE.MeshStandardMaterial({color:'#534d48', metalness:0.42, roughness:0.61}),2*count);
  private shade = new THREE.Mesh(new THREE.PlaneGeometry(1,1,24,1),
    new THREE.MeshBasicMaterial({transparent:true,depthWrite:false,vertexColors:true,side:THREE.DoubleSide}));
  private travel = 0;
  private prev = NaN;
  private lastTilt = NaN;
  private facing = 0;

  constructor(group:THREE.Group) {
    this.shoes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shoes.frustumCulled=this.shade.frustumCulled=false;
    group.add(this.shoes,this.shade);
    const rgba=new Float32Array(50*4);
    for(let i=0;i<25;i++) rgba[i*4+3]=0.77*(1-((i-12)/12)**4);
    this.shade.geometry.setAttribute('color',new THREE.BufferAttribute(rgba,4));
  }

  update(t:Tank, soil:Terrain, dx:number) {
    const size=TANK_CLASSES[t.cls].size;
    const m=Math.tan(t.tilt)*t.facing;
    const c=Math.cos(t.tilt);
    const s=Math.sin(t.tilt)*t.facing;
    this.travel+=t.facing*dx/size;
    if(!dx && this.prev===t.y && !soil.loose && this.lastTilt===t.tilt && this.facing===t.facing) return;
    this.prev=t.y;
    this.lastTilt=t.tilt;
    this.facing=t.facing;
    const pos=this.shade.geometry.attributes.position;
    for(let i=0;i<25;i++) {
      const x=(i-12)*2.4;
      const y=(t.y-soil.y(t.x+x*size*t.facing))/size;
      pos.setXYZ(i,x,y+0.2,1.3);
      pos.setXYZ(i+25,x,y-6,1.3);
    }
    pos.needsUpdate=true;
    this.shade.material.opacity=Math.max(0,1-(soil.y(t.x)-t.y)/60);
    const p=this.pivot;
    for(let i=0;i<count;i++) {
      const u=THREE.MathUtils.euclideanModulo(length*i/count-this.travel,length);
      let x, y, angle;
      if(u<run) {x=u-run/2; y=0.62; angle=0;}
      else if(u<run+bend){
        angle=(u-run)/radius;
        x=run/2+radius*Math.sin(angle); y=5.47-radius*Math.cos(angle);
      } else if(u<2*run+bend) {x=run/2-(u-run-bend);y=10.32;angle=Math.PI;}
      else {
        angle=Math.PI+(u-2*run-bend)/radius;
        x=-run/2+radius*Math.sin(angle); y=5.47-radius*Math.cos(angle);
      }
      const local=x*c+y*s;
      const ground=(t.y-soil.y(t.x+local*size*t.facing))/size;
      const sag=t.fallVy===null && y<3 ? Math.min(2.4, Math.max(0,-local*m-ground)) : 0;
      p.rotation.z=angle-t.tilt*t.facing;
      p.position.set(local,Math.max(ground+0.62,y*c-x*s-sag),14.9);
      p.updateMatrix();
      this.shoes.setMatrixAt(i,p.matrix);
      p.position.z=-14.9;
      p.updateMatrix();
      this.shoes.setMatrixAt(i+count,p.matrix);
    }
    this.shoes.instanceMatrix.needsUpdate=true;
  }

  dispose() {
    this.shoes.dispose();
    this.shoes.geometry.dispose();
    this.shoes.material.dispose();
    this.shade.geometry.dispose();
    this.shade.material.dispose();
  }
}
