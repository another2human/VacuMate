// The video is the only clock in linked mode. No output starts until play() resolves.
export class MediaLink {
  constructor({video,engine,onError=()=>{},onInvalidate=()=>{}}) {
    Object.assign(this,{video,engine,onError,onInvalidate});this.active=false;this.suspended=false;this.serial=0;this.internalSeek=false;this.resumeQuick=false;this.stopping=false;
    this.listeners=[];
    const listen=(name,fn)=>{const handler=()=>Promise.resolve().then(fn).catch(onError);video.addEventListener(name,handler);this.listeners.push([name,handler]);};
    listen('pause',()=>{if((this.active||this.starting)&&!this.internalSeek&&engine.quickSetSpeed===null&&!this.suspended){if(this.active&&engine.loop&&video.currentTime>=this.settings.end)this.loop();else this.halt('Video paused.');}});
    listen('play',()=>{if(this.active&&engine.quickSetSpeed!==null)video.pause();});
    listen('waiting',()=>{if(this.active)this.halt('Video buffering. Press Play when ready.');});
    listen('seeking',()=>{if(!this.internalSeek){this.onInvalidate();if(this.active)this.halt('Video seeked. Press Play to restart.');}});
    listen('ended',()=>{if(this.active){if(engine.loop&&engine.quickSetSpeed===null)this.loop();else this.halt('Video ended.');}});
    listen('error',()=>{if(this.active)this.halt('Media error. Select a supported local video and press Play.');});
  }
  dispose(){this.stopped();for(const [event,handler]of this.listeners)this.video.removeEventListener(event,handler);if(this.url)URL.revokeObjectURL(this.url);}
  select(file){if(this.engine.playing||this.engine.stopping||this.engine.recording)throw Error('Stop before changing video.');if(this.url)URL.revokeObjectURL(this.url);this.message='';this.url=URL.createObjectURL(file);this.video.src=this.url;this.onInvalidate();}
  position(){return Math.max(0,(this.video.currentTime-this.settings.start)*1000+this.settings.offset);}
  async seek(time){if(Math.abs(this.video.currentTime-time)<.025)return;this.internalSeek=true;try{await new Promise((resolve,reject)=>{let timer;const done=()=>{clearTimeout(timer);this.video.removeEventListener('seeked',done);resolve();};this.video.addEventListener('seeked',done);timer=setTimeout(()=>{this.video.removeEventListener('seeked',done);reject(Error('Video seek did not finish. Press Play to try again.'));},5000);this.video.currentTime=time;});}finally{this.internalSeek=false;}}
  async start(pattern,settings,cursor){
    if(!this.video.src||!Number.isFinite(this.video.duration))throw Error('Select a local video and wait for its duration to load.');
    if(this.engine.playing||this.engine.stopping||this.engine.recording)throw Error('Stop the current test first.');
    if(!this.engine.connected)throw Error('Connect before starting a linked test.');
    if(settings.start<0||settings.end>this.video.duration+.05||settings.end<=settings.start)throw Error('Choose an interval inside the video.');
    this.engine.checkTiming(pattern);this.message='';this.settings={...settings};const serial=++this.serial;this.suspended=true;this.starting=true;this.engine.transport=this;
    try {
      if (cursor !== undefined) await this.seek(cursor);
      else if (this.video.currentTime < settings.start || this.video.currentTime >= settings.end) await this.seek(settings.start);
      if (serial !== this.serial || this.engine.transport !== this) return;
      this.video.playbackRate = this.engine.rate;
      await this.video.play();
      if (serial !== this.serial) {
        if (!this.active && !this.starting) this.video.pause();
        return;
      }
      this.active = true;
      this.starting = this.suspended = false;
      this.engine.externalClock = () => this.read();
      this.engine.load(pattern);
      this.engine.start(Math.min(pattern.duration - 1, this.position()));
    } catch (error) {
      if (serial !== this.serial) return;
      this.stopped();
      throw error;
    }
  }
  read(){
    if(!this.active||this.suspended)return null;
    if(this.video.currentTime>=this.settings.end){if(this.engine.loop){void this.loop();return null;}return this.engine.pattern.duration;}
    if(this.video.paused){if(this.engine.quickSetSpeed===null)void this.halt('Video paused.');return null;}
    if(this.video.playbackRate!==this.engine.rate)this.video.playbackRate=this.engine.rate;
    return Math.min(this.engine.pattern.duration,this.position());
  }
  quickStart(){if(!this.active)return;this.resumeQuick=!this.video.paused&&!this.suspended;this.suspended=true;this.video.pause();this.onInvalidate();}
  quickEnd(){if(!this.active||!this.resumeQuick)return;this.resumeQuick=false;const serial=this.serial;this.suspended=true;this.video.play().then(()=>{if(this.active&&serial===this.serial)this.suspended=false;else this.video.pause();}).catch(error=>{void this.halt('Video could not resume.');this.onError(error);});}
  async loop(){if(!this.active||this.suspended)return;this.suspended=true;this.video.pause();const serial=this.serial,manual=this.engine.owners.speed==='manual'?this.engine.desired.speed:null;try{await this.engine.suspendExternalOutput();if(serial!==this.serial)return;await this.seek(this.settings.start);if(serial!==this.serial)return;await this.video.play();if(serial===this.serial){this.suspended=false;this.engine.position=this.position();this.engine.startedAt=this.engine.lastTick=this.engine.now();if(manual!==null&&this.engine.owners.speed==='manual')this.engine.setValue('speed',manual,false);this.engine.applyPattern();}else this.video.pause();}catch(e){await this.halt('Loop paused.');this.onError(e);}}
  stopped(){++this.serial;this.active=false;this.starting=false;this.resumeQuick=false;this.suspended=false;this.video.pause();if(this.engine.transport===this){this.engine.transport=null;this.engine.externalClock=null;}this.onInvalidate();}
  async halt(message){if(this.stopping)return;this.stopping=true;this.stopped();try{await this.engine.stop(false);this.message=message;}finally{this.stopping=false;this.onInvalidate();}}
}
