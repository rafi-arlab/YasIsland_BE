// ClipPlayer: plays a question's clip in the rounded frame under the face.
//   yas_clip [videoTexture] -> put the clip on the Video image, pop it in, play it once
//   when the clip ends (Mp4Event.PlayEnd, or its duration as a fallback) -> emits yas_clip_done
//   yas_phase 'question' / 'intro' / 'end' -> stop and hide (during 'swap' it stays on its
//   last frame while the screen fades out)
// The clip texture is only swapped while the Video object is hidden, so there is no flash.
// The frame object carries the rounded MaskRenderer, which clips its children and draws
// nothing itself, so the clip is shown on a child image (pictureObj).

@component()
export class ClipPlayer extends APJS.BasicScriptComponent {
  // ---- Gameplay Tuning
  @serializeProperty
  @tooltip('Seconds for the video frame to pop in (0.05-1)')
  @slider(0.05, 1, 0.05)
  popTime: number = 0.3;

  // ---- Advanced - Scene Wiring
  @serializeSceneObjectFlag @serializeProperty @tooltip('Video frame (rounded MaskRenderer; shown, hidden and popped)') videoObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Image inside the frame that shows the clip (the mask clips it)') pictureObj!: APJS.SceneObject;

  private evClip = APJS.EventManager.defineUserEventType('yas_clip');
  private evClipDone = APJS.EventManager.defineUserEventType('yas_clip_done');
  private evPhase = APJS.EventManager.defineUserEventType('yas_phase');

  private ready = false;
  private img!: APJS.Image;
  private tf!: APJS.ScreenTransform;
  private tex: APJS.Texture | null = null;
  private mp4: APJS.Mp4TextureProvider | null = null;
  private showing = false;
  private playing = false;
  private t = 0;
  private dur = -1;            // seconds, -1 = unknown

  onStart(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.on(this.evClip, this.onClip, this);
    g.on(this.evPhase, this.onPhase, this);
  }

  onDestroy(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.off(this.evClip, this.onClip, this);
    g.off(this.evPhase, this.onPhase, this);
    this.detach();
  }

  private init(): boolean {
    if (this.ready) { return true; }
    if (!this.videoObj || !this.pictureObj) { return false; }
    // a MaskRenderer object only clips its children, so the clip goes on the child image
    this.img = this.pictureObj.getComponent('Image') as APJS.Image;
    this.tf = this.videoObj.getComponent('ScreenTransform') as APJS.ScreenTransform;
    if (!this.img || !this.tf) { return false; }
    this.ready = true;
    return true;
  }

  // yas_clip [videoTexture]
  private onClip(ev: APJS.IEvent): void {
    if (!this.init()) { return; }
    const tex = ev.args[0] as APJS.Texture;
    if (!tex) { this.emit(this.evClipDone, []); return; }
    this.detach();
    this.videoObj.setEnabledInHierarchy(false);
    this.img.texture = tex;
    this.tex = tex;
    try {
      this.mp4 = tex.getControl() as APJS.Mp4TextureProvider;
      APJS.EventManager.getObjectEmitter(tex).on(APJS.Mp4Event.PlayEnd, this.onPlayEnd, this);
      this.mp4.loopCount = 1;
      this.mp4.play();
      const d = this.mp4.duration;
      // APJS docs say microseconds, the EH skill says seconds: accept both
      this.dur = d > 0 ? (d > 1000 ? d / 1000000 : d) : -1;
    } catch (e) {
      console.error('[Clip] play failed: ' + e);
      this.mp4 = null;
      this.dur = -1;
    }
    this.videoObj.setEnabledInHierarchy(true);
    this.showing = true;
    this.playing = true;
    this.t = 0;
    console.log('[Clip] play, duration ' + this.dur.toFixed(2) + ' s');
  }

  private onPlayEnd(): void {
    this.finish('PlayEnd');
  }

  private onPhase(ev: APJS.IEvent): void {
    const p = ev.args[0] as string;
    if (p === 'question' || p === 'intro' || p === 'end') { this.hide(); }
  }

  onUpdate(dt: number): void {
    if (!this.init()) { return; }
    if (this.playing) {
      this.t += dt;
      // fallback when PlayEnd never arrives
      if (this.dur > 0 && this.t > this.dur + 0.5) { this.finish('duration'); }
    }
  }

  onLateUpdate(): void {
    if (!this.ready) { return; }
    // a parent screen being re-enabled must not bring back a hidden video
    if (!this.showing && this.videoObj.enabled) { this.videoObj.setEnabledInHierarchy(false); }
    if (this.showing) {
      const p = Math.min(1, this.t / this.clamp(this.popTime, 0.05, 1, 0.3));
      const s = 0.6 + 0.4 * this.backOut(p);
      this.tf.localScale = new APJS.Vector3f(s, s, 1);
    }
  }

  private finish(why: string): void {
    if (!this.playing) { return; }
    this.playing = false;
    console.log('[Clip] done (' + why + ') at ' + this.t.toFixed(2) + ' s');
    this.emit(this.evClipDone, []);
  }

  private hide(): void {
    this.playing = false;
    this.showing = false;
    if (this.mp4) {
      try { this.mp4.stop(); } catch (e) { /* engine null before first play */ }
    }
    this.detach();
    if (this.ready) { this.videoObj.setEnabledInHierarchy(false); }
  }

  private detach(): void {
    if (this.tex) {
      try { APJS.EventManager.getObjectEmitter(this.tex).off(APJS.Mp4Event.PlayEnd, this.onPlayEnd, this); } catch (e) { /* ignore */ }
    }
    this.tex = null;
  }

  private backOut(p: number): number {
    const s = 1.7;
    const q = p - 1;
    return 1 + (s + 1) * q * q * q + s * q * q;
  }

  private emit(type: APJS.UserEventType, args: any[]): void {
    const ev = APJS.EventManager.createEvent(type);
    ev.args = args;
    APJS.EventManager.getGlobalEmitter().emit(ev);
  }

  private clamp(v: number, lo: number, hi: number, def: number): number {
    if (!Number.isFinite(v)) { return def; }
    return Math.min(hi, Math.max(lo, v));
  }
}
