import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { MediaLink } from '../src/media-link.js';
import { PlaybackEngine } from '../src/engine.js';
import { SimulatedDevice } from '../src/api.js';
import { compileWorkspace, defaultTools } from '../src/experiment-workspace.js';
import { DEFAULT_EXPERIMENT } from '../src/experimental.js';
import { clone } from '../src/patterns.js';
class Video extends EventTarget {
  constructor(){super();this.paused=true;this.duration=60;this.src='blob:fixture';this.time=0;this.playbackRate=1;}
  get currentTime(){return this.time;}
  set currentTime(t){this.time=t;this.dispatchEvent(new Event('seeking'));queueMicrotask(()=>this.dispatchEvent(new Event('seeked')));}
  async play(){if(this.failure)throw Error('Playback denied');if(this.pending)await this.pending;this.paused=false;}
  pause(){const changed=!this.paused;this.paused=true;if(changed)this.dispatchEvent(new Event('pause'));}
}
async function setup(){let time=0;const engine=new PlaybackEngine({interval:1,now:()=>time});await engine.attach(new SimulatedDevice({delay:0}));const video=new Video(),errors=[],media=new MediaLink({video,engine,onError:e=>errors.push(e.message)});const pattern=compileWorkspace({...clone(DEFAULT_EXPERIMENT),duration:30000},defaultTools());return {engine,video,media,pattern,errors,tick:delta=>{time+=delta;engine.tick(time);}};}
const settle=()=>sleep(20);
test('linked playback follows media time, not accumulated wall time or rate twice',async()=>{const {engine,video,media,pattern,tick}=await setup();engine.rate=2;await media.start(pattern,{start:0,end:30,offset:200});video.time=4;tick(50);assert.equal(engine.position,4200);assert.equal(video.playbackRate,2);await engine.stop();media.dispose();});
test('Quick set freezes both clocks, holds speed and resumes them on release',async()=>{const {engine,video,media,pattern,tick}=await setup();await media.start(pattern,{start:0,end:30,offset:0});video.time=3;tick(50);engine.toggleQuickSet(11);assert.equal(video.paused,true);assert.equal(engine.quickSetSpeed,11);tick(100);assert.equal(engine.position,3000);engine.toggleQuickSet(11);await settle();assert.equal(video.paused,false);assert.equal(media.suspended,false);await engine.stop();media.dispose();});
test('normal pause and buffering stop manual motor output and require Play',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});engine.setValue('speed',70);video.pause();await settle();assert.equal(engine.playing,false);assert.equal(engine.desired.speed,0);assert.equal(media.active,false);await media.start(pattern,{start:0,end:30,offset:0});video.dispatchEvent(new Event('waiting'));await settle();assert.equal(engine.playing,false);assert.equal(video.paused,true);media.dispose();});
test('user seek stops playback and clears obsolete work without replaying crossed events',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});video.currentTime=20;await settle();assert.equal(engine.playing,false);assert.equal(engine.desired.speed,0);assert.equal(video.currentTime,20);await media.start(pattern,{start:0,end:30,offset:0});assert.equal(engine.position,20000);await engine.stop();media.dispose();});
test('failed or cancelled media start never starts device output later',async()=>{const {engine,video,media,pattern}=await setup();video.failure=true;await assert.rejects(media.start(pattern,{start:0,end:30,offset:0}),/denied/);assert.equal(engine.playing,false);video.failure=false;let release;video.pending=new Promise(r=>release=r);const start=media.start(pattern,{start:0,end:30,offset:0});await engine.stop();release();await start;assert.equal(engine.playing,false);assert.equal(video.paused,true);assert.equal(engine.externalClock,null);media.dispose();});
test('disconnect clears media ownership and cannot resume through Quick set release',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});engine.toggleQuickSet(11);engine.connectionLost(Error('offline'));media.quickEnd();await settle();assert.equal(video.paused,true);assert.equal(media.active,false);assert.equal(engine.externalClock,null);media.dispose();});
test('Apply retains time and manual track ownership; invalid candidates leave output unchanged',async()=>{const {engine,pattern,tick}=await setup();engine.load(pattern);engine.start();tick(100);engine.setValue('speed',33);const next=clone(pattern);next.duration=15000;for(const track of Object.values(next.tracks))for(const p of track){p.at/=2;for(const side of ['in','out'])if(p[side])p[side].at/=2;}engine.updateExperiment(next);assert.equal(engine.position,100);assert.equal(engine.desired.speed,33);assert.equal(engine.owners.speed,'manual');const old=engine.pattern;const bad=clone(next);bad.tracks.speed[0].value=Infinity;assert.throws(()=>engine.updateExperiment(bad));assert.equal(engine.pattern,old);await engine.stop();});

test('nonzero media startup retains its startup command allowance',async()=>{const engine=new PlaybackEngine({interval:20});await engine.attach(new SimulatedDevice({delay:0}));const pattern=compileWorkspace(clone(DEFAULT_EXPERIMENT),defaultTools());engine.load(pattern);engine.start(35);await sleep(100);assert.equal(engine.playing,true);assert.equal(engine.commandMetrics.length,3);await engine.stop();});
test('linked loop uses one internal seek, whereas an explicit Stop cancels resume',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});video.time=30;assert.equal(media.read(),null);await settle();assert.equal(video.currentTime,0);assert.equal(video.paused,false);assert.equal(engine.playing,true);engine.toggleQuickSet(11);await engine.stop();media.quickEnd();await settle();assert.equal(video.paused,true);assert.equal(engine.playing,false);media.dispose();});

test('connection changes cancel a pending media start without later motion',async()=>{const {engine,video,media,pattern}=await setup();let release;video.pending=new Promise(r=>release=r);const start=media.start(pattern,{start:0,end:30,offset:0});await engine.attach(new SimulatedDevice({delay:0}));release();await start;assert.equal(engine.playing,false);assert.equal(video.paused,true);assert.equal(engine.externalClock,null);media.dispose();});
test('built-in playback releases the linked clock and pauses its video',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});await engine.playBuiltin(0);assert.equal(media.active,false);assert.equal(video.paused,true);assert.equal(engine.externalClock,null);assert.equal(engine.builtin,0);await engine.stop();media.dispose();});
test('shortened Apply follows Loop and otherwise stops at the new end',async()=>{for(const loop of [true,false]){const {engine,pattern}=await setup();engine.loop=loop;engine.load(pattern);engine.start();engine.position=25000;const next=clone(pattern);next.duration=15000;for(const points of Object.values(next.tracks))for(const p of points){p.at/=2;for(const side of ['in','out'])if(p[side])p[side].at/=2;}engine.updateExperiment(next);await settle();assert.equal(engine.position,loop?10000:15000);assert.equal(engine.playing,loop);await engine.stop();}});

test('Stop wins over a pending Quick set video resume',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});engine.toggleQuickSet(11);let release;video.pending=new Promise(r=>release=r);engine.toggleQuickSet(11);await engine.stop();release();await settle();assert.equal(video.paused,true);assert.equal(engine.playing,false);media.dispose();});
test('native video end loops even though media is already paused',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});video.time=30;video.paused=true;video.dispatchEvent(new Event('pause'));video.dispatchEvent(new Event('ended'));await settle();assert.equal(engine.playing,true);assert.equal(video.currentTime,0);assert.equal(video.paused,false);await engine.stop();media.dispose();});

test('native video Play cannot advance a latched Quick set clock',async()=>{const {engine,video,media,pattern}=await setup();await media.start(pattern,{start:0,end:30,offset:0});engine.toggleQuickSet(11);await video.play();video.dispatchEvent(new Event('play'));await settle();assert.equal(video.paused,true);assert.equal(engine.quickSetSpeed,11);await engine.stop();media.dispose();});
test('switching Quick set presets preserves the original linked-video resume state',async()=>{const {engine,video,media,pattern,tick}=await setup();await media.start(pattern,{start:0,end:30,offset:0});video.time=3;tick(50);engine.selectQuickSet(1,11);engine.selectQuickSet(2,25);assert.equal(video.paused,true);assert.equal(engine.position,3000);engine.selectQuickSet(2,25);await settle();assert.equal(video.paused,false);await engine.stop();media.dispose();});
test('Stop and Release cancel a pending cursor seek', async () => {
  for (const release of [false,true]) {
    const { engine, media, pattern, video } = await setup();
    let finish;
    media.seek = () => new Promise(resolve => { finish = resolve; });
    const pending = media.start(pattern,{start:0,end:30,offset:0},4);
    await engine.stop(release);
    finish(); await pending;
    assert.equal(engine.playing,false);
    assert.equal(video.paused,true);
    assert.equal(engine.desired.speed,0);
    media.dispose();
  }
});
test('a stale seek cannot start playback after disconnect or interrupt a newer Play', async () => {
  for (const disconnect of [true,false]) {
    const { engine, media, pattern, video } = await setup();
    const settings = {start:0,end:30,offset:0};
    let finish;
    media.seek = () => new Promise(resolve => { finish = resolve; });
    const pending = media.start(pattern,settings,4);
    if (disconnect) engine.connectionLost(Error('offline'));
    else { await engine.stop(); await media.start(pattern,settings); }
    finish(); await pending;
    assert.equal(engine.playing,!disconnect);
    assert.equal(video.paused,disconnect);
    if (!disconnect) await engine.stop();
    media.dispose();
  }
});
