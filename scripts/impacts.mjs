// Sample real impacts on the production build even on a slow software GPU.
// Drive animation frames at 20 Hz so screenshots never skip the hit.
import assert from 'node:assert/strict';
import { launch, base, AFTER, TMP } from './browser.mjs';
import { exchange, resume, aim } from './scenarios.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const video = process.argv.includes('--video');
const frames = TMP+'/frames';
mkdirSync(frames,{recursive:true});
const errors=[];
const browser=await launch();
try {
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    const now=performance.now.bind(performance);
    let queue=[], time=0;
    window.requestAnimationFrame=fn=>window.manual?queue.push(fn):raf(fn);
    performance.now=()=>window.manual?time:now();
    window.takeControl=()=>{time=now();window.manual=true;};
    window.advance=()=>{time+=50;const batch=queue;queue=[];batch.forEach(fn=>fn(time));};
  });
  if (video) await page.addInitScript(()=>{
    // Render the game's Web Audio effects on the same clock as the screenshots.
    localStorage.setItem('scorch.settings',JSON.stringify({musicVol:0}));
    window.audioTime=0;
    window.AudioContext=class extends OfflineAudioContext {
      constructor(){super(1,24000*23,24000);window.captureAudio=this;}
      get currentTime(){return window.audioTime;}
      resume(){return Promise.resolve();}
      suspend(){return Promise.resolve();}
    };
  });
  await page.goto(base);
  for(const arena of video?['desert']:['desert','snow','city','canyon','volcano']){
    const {save,shots}=exchange(arena);
    await resume(page,save);
    await page.evaluate(()=>window.takeControl());
    await page.waitForFunction(()=>window.__scorchRenderer.tankViews.size===2,null,{polling:50});
    await page.waitForTimeout(350);
    const initial = await page.locator('.tc-hp').allTextContents();
    const fireAt=video?[44,172]:[12];
    const length=video?460:68;
    const captures=new Set();
    for(let i=0;i<length;i++){
      const shot=fireAt.indexOf(i);
      const aiming=fireAt.indexOf(i+(video?25:10));
      if(aiming>=0) await aim(page,shots[aiming]);
      if(shot>=0) {
        const enabled=await page.evaluate(()=>{
          const fire=document.querySelector('[data-action="fire"]');
          if(fire.disabled)return false;
          fire.click();return true;
        });
        assert.ok(enabled,'Fire was disabled');
      }
      if(video && i===310) await page.keyboard.down('d');
      if(video && i===326) await page.keyboard.up('d');
      if(video && i===339) {
        await page.mouse.move(110,430);
        await page.mouse.down();
      }
      if(video && i>=340 && i<=354) await page.mouse.move(110+(i-339)*17,430-(i-339)*8);
      if(video && i===355) await page.mouse.up();
      if(video && i===365) await page.evaluate(()=>document.querySelector('[data-action="fire"]').click());
      const state=await page.evaluate(()=>{
        if (window.captureAudio) window.audioTime+=0.05;
        window.advance();
        const r=window.__scorchRenderer;
        return {hit:r.impactZoom,flight:r.projViews.size>0, turn:r.lastTurn};
      });
      const capture=async name=>{
        if(captures.has(name))return;
        await page.screenshot({path:`${AFTER}/${arena}-${name}.png`});
        captures.add(name);
      };
      if(!video){
        if(i===10)await capture('before');
        if(state.flight && i>=fireAt[0]+Math.floor(shots[0].seconds*20)-4)await capture('landing');
        if(state.hit>0.55)await capture('blast');
        if(state.hit>0 && state.hit<0.42)await capture('damage');
        if(state.turn===2 && !state.hit)await capture('crater');
      } else {
        await page.screenshot({path:`${frames}/${String(i).padStart(4,'0')}.jpg`,quality:92});
        if(i%40===0)console.log('recorded',i/20,'seconds');
      }
      if(i===(video?94:65) || (video && i===270)){
        const hp=await page.locator('.tc-hp').allTextContents();
        console.log(arena,i,hp,[...captures]);
        assert.ok(Number(hp[1])<Number(initial[1]));
        if(i===270)assert.ok(Number(hp[0])<Number(initial[0]));
      }
    }
    if(!video)assert.equal(captures.size,5);
    else {
      const pcm=await page.evaluate(async()=>{
        const buffer=await window.captureAudio.startRendering();
        const bytes=new Uint8Array(buffer.getChannelData(0).buffer);
        let raw='';
        for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
        return btoa(raw);
      });
      writeFileSync(TMP+'/effects.f32',Buffer.from(pcm,'base64'));
    }
  }
} finally {await browser.close();}
assert.deepEqual(errors,[]);
if(video)for(const length of [15,23])execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','20','-i',frames+'/%04d.jpg','-f','f32le','-ar','24000','-ac','1','-i',TMP+'/effects.f32','-c:a','aac','-b:a','96k','-t',String(length),'-c:v','libx264','-threads','3','-pix_fmt','yuv420p','-crf','17','-movflags','+faststart',AFTER+(length===15?'/two-hits.mp4':'/gameplay.mp4')]);
