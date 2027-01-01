import * as THREE from 'three';
import { makeRng } from '../sim/rng';

// One tile in surface-relative coordinates. The GPU bends the painted strata
// with the collision mesh, so a shell never triggers canvas work.
export function cutaway(seed: number): THREE.Texture {
  const rnd = makeRng(seed ^ 0x4dbd);
  const canvas = document.createElement('canvas');
  const w = canvas.width = 1024, h = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f5f5f5';
  c.fillRect(0,0,w,h);
  // sRGB decoding increases the contrast of dark overlays. Keep a light
  // neutral base and soften the marks before multiplying by the strata.
  c.globalAlpha = 0.52;
  const tau = Math.PI*2;
  // Flaking ledges and fault lines in the rock.
  for(let y=14; y<h; y+=8+rnd()*(y<100?9:58)) {
    const phase=rnd()*tau, thickness=2+rnd()*16;
    const seam=(x:number)=>y+Math.sin(x*tau/w*3+phase)*5+Math.cos(x*tau/w*7)*2;
    c.beginPath();
    for(let x=0;x<=w;x+=16)c.lineTo(x,seam(x)+rnd()*1.6);
    for(let x=w;x>=0;x-=16)c.lineTo(x,seam(x)+thickness*(0.45+rnd()));
    c.closePath();
    c.fillStyle='rgba(37,27,29,'+(0.06+rnd()*0.21)+')';
    c.fill();
    c.strokeStyle='#fff4d833';
    c.stroke();
  }
  for(let i=0;i<1800;i++) {
    const x=rnd()*w, y=20+rnd()*(h-20);
    const r=1+rnd()**4*Math.min(44,y*0.19);
    c.beginPath();
    c.moveTo(x-r,y);
    c.lineTo(x-r*0.6,y-r*0.38);
    c.lineTo(x+r*0.7,y-r*0.26);
    c.lineTo(x+r,y);
    c.lineTo(x+r*0.3,y+r*0.36);
    c.closePath();
    c.fillStyle=i%3===0?'#fff4cd77':'rgba(37,27,29,'+(0.06+rnd()*0.38)+')';
    c.fill();
    c.strokeStyle='#56434044';
    c.stroke();
  }
  for(let i=0;i<11000;i++) {
    c.fillStyle=i%2?'#331c1560':'#ffffffcc';
    c.fillRect(rnd()*w,rnd()**2*h,1+rnd()*4,1+rnd()*2);
  }
  // Exposed root fans anchored just below the surface.
  for(let i=0;i<13;i++) {
    let x=rnd()*w, y=5+rnd()*12;
    for(let n=0;n<7;n++) {
      c.lineWidth=3-n*0.39;
      c.strokeStyle='#38212293';
      c.beginPath();
      c.moveTo(x,y);
      x+=rnd()*19-9;
      y+=4+rnd()*9;
      c.lineTo(x,y);
      if(n%2) c.lineTo(x+rnd()*26-13,y+10);
      c.stroke();
    }
  }
  const tile = new THREE.CanvasTexture(canvas);
  tile.colorSpace = THREE.SRGBColorSpace;
  tile.wrapS=THREE.RepeatWrapping;
  return tile;
}

// Filtered repeating noise avoids undefined reversed smoothsteps and loss of
// precision from large sine hashes on mobile GPUs.
export function skyNoise(): THREE.DataTexture {
  const rnd=makeRng(555);
  const data=new Uint8Array(128*128);
  for(let i=0;i<data.length;i++)data[i]=rnd()*256;
  const tex=new THREE.DataTexture(data,128,128,THREE.RedFormat);
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.minFilter=tex.magFilter=THREE.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}

export const skyFragment = `
varying vec2 vUv;
uniform vec3 c0,c1,c2,c3,sun;
uniform vec2 sunPos;
uniform float night, aspect, pan, drift;
uniform sampler2D clouds;
float billow(vec2 p){
  return texture2D(clouds,p).r*.52 + texture2D(clouds,p*2.13).r*.26
       + texture2D(clouds,p*4.37).r*.15 + texture2D(clouds,p*8.1).r*.07;
}
void main(){
  float t=1.-vUv.y;
  vec2 p=vec2(vUv.x*aspect,t);
  vec2 delta=p-vec2(sunPos.x*aspect,sunPos.y);
  float d=length(delta);
  vec3 col=mix(c0,c1,smoothstep(.0,.28,t));
  col=mix(col,c2,smoothstep(.18,.40,t));
  col=mix(col,c3,smoothstep(.31,.52,t));
  float beams=sin(atan(delta.y,delta.x)*24.+.6)*.5+.5;
  beams*=texture2D(clouds,vec2(delta.x/max(.04,delta.y)*.055,.35)).r;
  col+=sun*(.67*exp(-d*12.)+.065*exp(-d*4.)+beams*.16*smoothstep(.02,.14,delta.y))*(1.-.73*night);
  col=mix(col,sun*1.35+.28,1.-smoothstep(.038,.041,d));
  if(night>.5){
    vec2 star=p*102.;
    col+=vec3(step(.987,texture2D(clouds,(floor(star)+.5)/128.).r)
              *(1.-smoothstep(.0,.19,length(fract(star)-.5)))*(1.-smoothstep(.16,.42,t)));
  }
  vec2 q=p*vec2(.045,.14);
  float high=billow(q+vec2(pan+drift,.42));
  float low=billow(q*1.52+vec2(pan*2.3+drift*1.7,.19));
  float mist=smoothstep(.40,.81,high)*smoothstep(.03,.19,t)*(1.-smoothstep(.26,.38,t));
  float bank=low-.17*abs(t-.32)*9.;
  float shade=smoothstep(.38,.75,bank);
  float silver=smoothstep(.33,.59,bank)-shade;
  col=mix(col,mix(c1,sun,.55),mist*.48*(1.-night*.7));
  col=mix(col,mix(c1,c2,.25),shade*.62);
  col+=sun*silver*.51*(1.-night*.78);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;
