// SfxPlayer: plays every sound in the effect; the gameplay scripts never touch audio.
//   yas_countdown            -> countdown tick (each "Game Starts in N Sec" step)
//   yas_question (first one) -> game start sting
//   yas_phase 'question'     -> thinking loop, starts after a short delay (longer on the first
//                               question so it doesn't sit under the start sting)
//   leaving 'question'       -> thinking loop fades out
//   yas_answer               -> correct or wrong
//   yas_phase 'end'          -> final score
//   yas_phase 'intro'        -> everything stops (restart, replay, recording start)
// Each sound is an Audio Player object whose AudioComponent holds the clip.
// The source files are mastered to -9 dBFS peak because TikTok boosts effect audio ~5 dB.

@component()
export class SfxPlayer extends APJS.BasicScriptComponent {
  // ---- Gameplay Tuning
  @serializeProperty
  @tooltip('Thinking loop volume (0-100)')
  @slider(0, 100, 1)
  loopVolume: number = 70;

  @serializeProperty
  @tooltip('Seconds before the thinking loop starts on the first question, after the start sting (0-3)')
  @slider(0, 3, 0.05)
  loopDelayFirst: number = 1.2;

  @serializeProperty
  @tooltip('Seconds before the thinking loop starts on the other questions (0-2)')
  @slider(0, 2, 0.05)
  loopDelay: number = 0.2;

  @serializeProperty
  @tooltip('Seconds for the thinking loop to fade out when an answer is picked (0.05-1)')
  @slider(0.05, 1, 0.05)
  loopFade: number = 0.15;

  @serializeProperty
  @tooltip('Log every sound played to the console (for checking timing)')
  logPlays: boolean = false;

  // ---- Advanced - Scene Wiring
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: countdown tick') tickObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: game start sting') startObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: correct answer') correctObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: wrong answer') wrongObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: final score') finalObj!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Audio Player: thinking loop') loopObj!: APJS.SceneObject;

  private evCountdown = APJS.EventManager.defineUserEventType('yas_countdown');
  private evQuestion = APJS.EventManager.defineUserEventType('yas_question');
  private evAnswer = APJS.EventManager.defineUserEventType('yas_answer');
  private evPhase = APJS.EventManager.defineUserEventType('yas_phase');

  private ready = false;
  private tick: APJS.AudioComponent | null = null;
  private start: APJS.AudioComponent | null = null;
  private correct: APJS.AudioComponent | null = null;
  private wrong: APJS.AudioComponent | null = null;
  private fin: APJS.AudioComponent | null = null;
  private loop: APJS.AudioComponent | null = null;

  private firstQuestion = false;
  private loopWait = -1;       // seconds until the loop starts, -1 = not scheduled
  private loopOn = false;
  private fadeT = -1;          // seconds into the loop fade-out, -1 = not fading
  private clock = 0;

  onStart(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.on(this.evCountdown, this.onCountdown, this);
    g.on(this.evQuestion, this.onQuestion, this);
    g.on(this.evAnswer, this.onAnswer, this);
    g.on(this.evPhase, this.onPhase, this);
  }

  onDestroy(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.off(this.evCountdown, this.onCountdown, this);
    g.off(this.evQuestion, this.onQuestion, this);
    g.off(this.evAnswer, this.onAnswer, this);
    g.off(this.evPhase, this.onPhase, this);
  }

  private init(): boolean {
    if (this.ready) { return true; }
    if (!this.tickObj || !this.startObj || !this.correctObj || !this.wrongObj || !this.finalObj || !this.loopObj) { return false; }
    this.tick = this.audio(this.tickObj);
    this.start = this.audio(this.startObj);
    this.correct = this.audio(this.correctObj);
    this.wrong = this.audio(this.wrongObj);
    this.fin = this.audio(this.finalObj);
    this.loop = this.audio(this.loopObj);
    this.ready = true;
    return true;
  }

  private audio(o: APJS.SceneObject): APJS.AudioComponent | null {
    return (o.getComponent('AudioComponent') as APJS.AudioComponent) || null;
  }

  // ---------------------------------------------------------------- events
  private onCountdown(): void {
    if (!this.init()) { return; }
    this.play(this.tick, 'tick');
  }

  // yas_question [index, total, questionTexture, indicatorTexture]
  private onQuestion(ev: APJS.IEvent): void {
    if (!this.init()) { return; }
    this.firstQuestion = (ev.args[0] as number) === 0;
    if (this.firstQuestion) { this.play(this.start, 'start'); }
  }

  // yas_answer [pickedTrue, isRight, hasClip]
  private onAnswer(ev: APJS.IEvent): void {
    if (!this.init()) { return; }
    this.stopLoop(true);
    if (ev.args[1] as boolean) { this.play(this.correct, 'correct'); } else { this.play(this.wrong, 'wrong'); }
  }

  private onPhase(ev: APJS.IEvent): void {
    if (!this.init()) { return; }
    const p = ev.args[0] as string;
    if (p === 'question') {
      this.loopWait = this.firstQuestion
        ? this.clamp(this.loopDelayFirst, 0, 3, 1.2)
        : this.clamp(this.loopDelay, 0, 2, 0.2);
      return;
    }
    this.stopLoop(p !== 'intro');
    if (p === 'intro') {
      this.stopAll();
    } else if (p === 'end') {
      this.play(this.fin, 'final');
    }
  }

  // ---------------------------------------------------------------- loop
  onUpdate(dt: number): void {
    if (!this.ready) { return; }
    this.clock += dt;
    if (this.loopWait >= 0) {
      this.loopWait -= dt;
      if (this.loopWait < 0) { this.startLoop(); }
    }
    if (this.fadeT >= 0 && this.loop) {
      this.fadeT += dt;
      const f = this.clamp(this.loopFade, 0.05, 1, 0.15);
      const k = Math.max(0, 1 - this.fadeT / f);
      this.loop.volume = this.clamp(this.loopVolume, 0, 100, 70) * k;
      if (k <= 0) {
        this.loop.stop();
        this.fadeT = -1;
      }
    }
  }

  private startLoop(): void {
    if (!this.loop) { return; }
    this.fadeT = -1;
    this.loop.loopCount = -1;
    this.loop.volume = this.clamp(this.loopVolume, 0, 100, 70);
    this.loop.stop();
    this.loop.play();
    this.loopOn = true;
    this.log('loop', this.loop);
  }

  private stopLoop(fade: boolean): void {
    this.loopWait = -1;
    if (!this.loopOn || !this.loop) { return; }
    this.loopOn = false;
    if (fade) {
      this.fadeT = 0;
    } else {
      this.fadeT = -1;
      this.loop.stop();
    }
  }

  private stopAll(): void {
    const all = [this.tick, this.start, this.correct, this.wrong, this.fin];
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (a) { a.stop(); }
    }
  }

  // ---------------------------------------------------------------- helpers
  private play(a: APJS.AudioComponent | null, name: string): void {
    if (!a) { return; }
    a.stop();   // retrigger from the start
    a.play();
    this.log(name, a);
  }

  private log(name: string, a: APJS.AudioComponent): void {
    if (this.logPlays) {
      console.log('[Sfx] ' + name + ' at ' + this.clock.toFixed(2) + ' s (clip ' + a.duration.toFixed(2) + ' s)');
    }
  }

  private clamp(v: number, lo: number, hi: number, def: number): number {
    if (!Number.isFinite(v)) { return def; }
    return Math.min(hi, Math.max(lo, v));
  }
}
