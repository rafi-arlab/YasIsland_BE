// YasFlow: owns the game flow. Intro (3-2-1 countdown) -> 11 TRUE/FALSE questions -> end card.
// Holds the answer key, the question / indicator images and the clips, keeps the score and
// broadcasts what happens as events. The other scripts only listen and draw:
//   ScreenFader (screens), AnswerView (question + buttons), ClipPlayer (video), EndCard (score + replay).
// It also swaps the countdown image itself (that is flow timing, not a view).
//
// Events it emits (args):
//   yas_phase    [phase]  'intro' | 'question' | 'answered' | 'clip' | 'swap' | 'end'
//                         ('swap' = the answered question fades out before the next one)
//   yas_question [index, total, questionTexture, indicatorTexture]
//   yas_answer   [pickedTrue, isRight, hasClip]
//   yas_clip     [videoTexture]
//   yas_result   [score, total]
//   yas_countdown [step, steps]  each time the countdown image changes (step 0 = "3 Sec")
// Events it listens to: yas_pick [side] (TiltInput), yas_clip_done (ClipPlayer),
//   yas_replay (EndCard), RecordStart.

@component()
export class YasFlow extends APJS.BasicScriptComponent {
  // ---- Theme & Assets
  @serializeProperty
  @tooltip('Question images, in order')
  questions: APJS.Texture[] = [];

  @serializeProperty
  @tooltip('"Question N of 11" images, same order as the questions')
  indicators: APJS.Texture[] = [];

  @serializeProperty
  @tooltip('Correct answer per question: ticked = TRUE, unticked = FALSE')
  answers: boolean[] = [];

  @serializeProperty
  @tooltip('Video clips (MP4 textures)')
  clips: APJS.Texture[] = [];

  @serializeProperty
  @tooltip('Clip to play after each question: index into Clips, -1 = no clip')
  clipForQuestion: number[] = [];

  @serializeProperty
  @tooltip('Countdown images: "3 Sec", "2 Sec", "1 Sec"')
  countdownTextures: APJS.Texture[] = [];

  // ---- Gameplay Tuning
  @serializeProperty
  @tooltip('Seconds per countdown step (0.5-2)')
  @slider(0.5, 2, 0.1)
  countdownStep: number = 1;

  @serializeProperty
  @tooltip('Seconds the picked answer and tick/cross stay before the clip or next question (0.4-3)')
  @slider(0.4, 3, 0.1)
  feedbackTime: number = 1.2;

  @serializeProperty
  @tooltip('Longest a clip may run before the game moves on anyway (3-20)')
  @slider(3, 20, 0.5)
  clipTimeout: number = 10;

  @serializeProperty
  @tooltip('Seconds a question fades out before the next one (match ScreenFader fade, 0.05-1.5)')
  @slider(0.05, 1.5, 0.05)
  swapTime: number = 0.3;

  // ---- Advanced - Scene Wiring
  @serializeSceneObjectFlag @serializeProperty
  @tooltip('Countdown image object on the start screen')
  countdownObj!: APJS.SceneObject;

  private evPhase = APJS.EventManager.defineUserEventType('yas_phase');
  private evQuestion = APJS.EventManager.defineUserEventType('yas_question');
  private evAnswer = APJS.EventManager.defineUserEventType('yas_answer');
  private evClip = APJS.EventManager.defineUserEventType('yas_clip');
  private evResult = APJS.EventManager.defineUserEventType('yas_result');
  private evCountdown = APJS.EventManager.defineUserEventType('yas_countdown');
  private evPick = APJS.EventManager.defineUserEventType('yas_pick');
  private evClipDone = APJS.EventManager.defineUserEventType('yas_clip_done');
  private evReplay = APJS.EventManager.defineUserEventType('yas_replay');

  private initDone = false;
  private countdownImg: APJS.Image | undefined = undefined;
  private phase = 'none';
  private phaseTime = 0;
  private qIndex = -1;
  private score = 0;
  private shownStep = -1;

  onStart(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.on(this.evPick, this.onPick, this);
    g.on(this.evClipDone, this.onClipDone, this);
    g.on(this.evReplay, this.onReplay, this);
    g.on(APJS.EventType.RecordStart, this.onRecordStart, this);
  }

  onDestroy(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.off(this.evPick, this.onPick, this);
    g.off(this.evClipDone, this.onClipDone, this);
    g.off(this.evReplay, this.onReplay, this);
    g.off(APJS.EventType.RecordStart, this.onRecordStart, this);
  }

  onUpdate(dt: number): void {
    if (!this.initDone) {
      // serialized refs resolve after onStart
      if (this.questions.length === 0 || !this.countdownObj) { return; }
      this.countdownImg = this.countdownObj.getComponent('Image') as APJS.Image;
      this.initDone = true;
      console.log('[Yas] ready: ' + this.total() + ' questions, ' + this.clips.length + ' clips');
      this.restart();
      return;
    }
    this.phaseTime += dt;
    if (this.phase === 'intro') {
      const step = this.clamp(this.countdownStep, 0.5, 2, 1);
      const n = this.countdownTextures.length;
      const k = Math.floor(this.phaseTime / step);
      if (k >= n) { this.nextQuestion(); return; }
      this.showCountdown(k);
    } else if (this.phase === 'answered') {
      if (this.phaseTime >= this.clamp(this.feedbackTime, 0.4, 3, 1.2)) {
        const clip = this.clipOf(this.qIndex);
        if (clip) {
          this.setPhase('clip');
          this.emit(this.evClip, [clip]);
        } else {
          this.setPhase('swap');
        }
      }
    } else if (this.phase === 'clip') {
      if (this.phaseTime >= this.clamp(this.clipTimeout, 3, 20, 10)) {
        console.log('[Yas] clip timeout on Q' + (this.qIndex + 1));
        this.setPhase('swap');
      }
    } else if (this.phase === 'swap') {
      if (this.phaseTime >= this.clamp(this.swapTime, 0.05, 1.5, 0.3)) {
        if (this.qIndex + 1 < this.total()) { this.nextQuestion(); } else { this.showResult(); }
      }
    }
  }

  // ---------------------------------------------------------------- flow
  private restart(): void {
    this.qIndex = -1;
    this.score = 0;
    this.shownStep = -1;
    this.setPhase('intro');
    this.showCountdown(0);
  }

  private nextQuestion(): void {
    this.qIndex++;
    const i = this.qIndex;
    const ind = i < this.indicators.length ? this.indicators[i] : null;
    this.emit(this.evQuestion, [i, this.total(), this.questions[i], ind]);
    this.setPhase('question');
  }

  private resolve(pickedTrue: boolean): void {
    const i = this.qIndex;
    const correct = i < this.answers.length ? this.answers[i] : true;
    const ok = pickedTrue === correct;
    if (ok) { this.score++; }
    const hasClip = this.clipOf(i) !== null;
    console.log('[Yas] Q' + (i + 1) + ' picked ' + (pickedTrue ? 'TRUE' : 'FALSE') + ' (answer ' + (correct ? 'TRUE' : 'FALSE') + ') -> ' + this.score + '/' + this.total() + (hasClip ? ' + clip' : ''));
    this.setPhase('answered');
    this.emit(this.evAnswer, [pickedTrue, ok, hasClip]);
  }

  private showResult(): void {
    this.setPhase('end');
    this.emit(this.evResult, [this.score, this.total()]);
    console.log('[Yas] end: ' + this.score + '/' + this.total());
  }

  private setPhase(p: string): void {
    this.phase = p;
    this.phaseTime = 0;
    this.emit(this.evPhase, [p]);
  }

  private showCountdown(k: number): void {
    if (k === this.shownStep || !this.countdownImg) { return; }
    if (k < 0 || k >= this.countdownTextures.length) { return; }
    this.shownStep = k;
    this.countdownImg.texture = this.countdownTextures[k];
    this.emit(this.evCountdown, [k, this.countdownTextures.length]);
  }

  // ---------------------------------------------------------------- input
  private onPick(ev: APJS.IEvent): void {
    if (this.phase !== 'question') { return; }
    const side = ev.args[0] as string;
    // TRUE is the left button, FALSE the right one
    if (side === 'left') { this.resolve(true); } else if (side === 'right') { this.resolve(false); }
  }

  private onClipDone(): void {
    if (this.phase === 'clip') { this.setPhase('swap'); }
  }

  private onReplay(): void {
    if (this.initDone && this.phase === 'end') { this.restart(); }
  }

  private onRecordStart(): void {
    if (this.initDone) { this.restart(); }
  }

  // ---------------------------------------------------------------- helpers
  private total(): number {
    return this.questions.length;
  }

  private clipOf(i: number): APJS.Texture | null {
    if (i < 0 || i >= this.clipForQuestion.length) { return null; }
    const c = Math.floor(this.clipForQuestion[i]);
    if (!Number.isFinite(c) || c < 0 || c >= this.clips.length) { return null; }
    return this.clips[c] || null;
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
