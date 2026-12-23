// EndCard: the end screen's moving parts.
//   yas_result [score, total] -> score Text shows "score/total"
//   tap on the replay button (while the end screen is up) -> emits yas_replay
// The replay button pulses gently so it reads as tappable.

@component()
export class EndCard extends APJS.BasicScriptComponent {
  // ---- Gameplay Tuning
  @serializeProperty
  @tooltip('How much the replay button pulses (0-0.2)')
  @slider(0, 0.2, 0.01)
  pulse: number = 0.06;

  @serializeProperty
  @tooltip('Seconds after the end screen appears before replay can be tapped (0-2)')
  @slider(0, 2, 0.1)
  tapDelay: number = 0.6;

  // ---- Advanced - Scene Wiring
  @serializeSceneObjectFlag @serializeProperty @tooltip('Score Text ("8/11")') scoreText!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Replay button image') replayBtn!: APJS.SceneObject;

  private evResult = APJS.EventManager.defineUserEventType('yas_result');
  private evPhase = APJS.EventManager.defineUserEventType('yas_phase');
  private evReplay = APJS.EventManager.defineUserEventType('yas_replay');

  private ready = false;
  private text!: APJS.Text;
  private img!: APJS.Image;
  private tf!: APJS.ScreenTransform;
  private active = false;
  private t = 0;
  private pressT = -1;
  private sent = false;

  onStart(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.on(this.evResult, this.onResult, this);
    g.on(this.evPhase, this.onPhase, this);
    g.on(APJS.EventType.Touch, this.onTouch, this);
  }

  onDestroy(): void {
    const g = APJS.EventManager.getGlobalEmitter();
    g.off(this.evResult, this.onResult, this);
    g.off(this.evPhase, this.onPhase, this);
    g.off(APJS.EventType.Touch, this.onTouch, this);
  }

  private init(): boolean {
    if (this.ready) { return true; }
    if (!this.scoreText || !this.replayBtn) { return false; }
    this.text = this.scoreText.getComponent('Text') as APJS.Text;
    this.img = this.replayBtn.getComponent('Image') as APJS.Image;
    this.tf = this.replayBtn.getComponent('ScreenTransform') as APJS.ScreenTransform;
    if (!this.text || !this.img || !this.tf) { return false; }
    this.ready = true;
    return true;
  }

  // yas_result [score, total]
  private onResult(ev: APJS.IEvent): void {
    if (!this.init()) { return; }
    this.text.text = ev.args[0] + '/' + ev.args[1];
  }

  private onPhase(ev: APJS.IEvent): void {
    this.active = (ev.args[0] as string) === 'end';
    this.t = 0;
    this.pressT = -1;
    this.sent = false;
  }

  private onTouch(e: APJS.IEvent): void {
    if (!this.active || this.sent || !this.ready) { return; }
    const touch = e.args[0] as APJS.TouchData;
    if (touch.phase !== APJS.TouchPhase.Began) { return; }
    if (this.t < this.clamp(this.tapDelay, 0, 2, 0.6)) { return; }
    if (!APJS.TouchUtils.isScreenPointOnImage(touch.position, this.img)) { return; }
    this.sent = true;
    this.pressT = 0;
    const ev = APJS.EventManager.createEvent(this.evReplay);
    ev.args = [];
    APJS.EventManager.getGlobalEmitter().emit(ev);
  }

  onUpdate(dt: number): void {
    if (!this.init()) { return; }
    this.t += dt;
    let s = 1 + Math.sin(this.t * Math.PI * 2 * 0.8) * this.clamp(this.pulse, 0, 0.2, 0.06);
    if (this.pressT >= 0) {
      this.pressT += dt;
      s = 1 - 0.15 * Math.max(0, 1 - this.pressT / 0.2);
    }
    this.tf.localScale = new APJS.Vector3f(s, s, 1);
  }

  private clamp(v: number, lo: number, hi: number, def: number): number {
    if (!Number.isFinite(v)) { return def; }
    return Math.min(hi, Math.max(lo, v));
  }
}
