// ScreenFader: fades whole screens in and out instead of switching them (from TriviaFC).
// It owns which screen group is showing. On every phase change each group
// fades toward its target over `fade` seconds (0.3 s by default):
//   intro                       -> start screen
//   question / answered / clip  -> game screen
//   swap                        -> game screen fades out so the next question can fade in
//   end                         -> end screen
// The fade is applied to the alpha of every Image and Text inside a group, in
// onLateUpdate (after the other scripts), so it always has the final say on alpha.
// Other scripts keep using `opacity` for their own effects; the two multiply.
// Listens: yas_phase.

@component()
export class ScreenFader extends APJS.BasicScriptComponent {
  // ---- Gameplay Tuning
  @serializeProperty
  @tooltip('Seconds for every screen fade in/out (0.05-1.5)')
  @slider(0.05, 1.5, 0.05)
  fade: number = 0.3;

  // ---- Advanced - Scene Wiring
  @serializeSceneObjectFlag @serializeProperty @tooltip('Start screen group') startScreen!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('Question screen group') gameScreen!: APJS.SceneObject;
  @serializeSceneObjectFlag @serializeProperty @tooltip('End screen group') endScreen!: APJS.SceneObject;

  private evPhase = APJS.EventManager.defineUserEventType('yas_phase');
  private ready = false;
  private groups: APJS.SceneObject[] = [];
  private imgs: APJS.Image[][] = [];
  private texts: APJS.Text[][] = [];
  private alpha: number[] = [1, 0, 0];
  private target: number[] = [1, 0, 0];
  private shown: boolean[] = [true, false, false];

  onStart(): void { APJS.EventManager.getGlobalEmitter().on(this.evPhase, this.onPhase, this); }
  onDestroy(): void { APJS.EventManager.getGlobalEmitter().off(this.evPhase, this.onPhase, this); }

  private onPhase(ev: APJS.IEvent): void {
    const p = ev.args[0] as string;
    const playing = p === 'question' || p === 'answered' || p === 'clip';
    this.target = [
      p === 'intro' ? 1 : 0,
      playing ? 1 : 0,
      p === 'end' ? 1 : 0,
    ];
  }

  private init(): boolean {
    if (this.ready) { return true; }
    if (!this.startScreen || !this.gameScreen || !this.endScreen) { return false; }
    this.groups = [this.startScreen, this.gameScreen, this.endScreen];
    for (let g = 0; g < this.groups.length; g++) {
      const im: APJS.Image[] = [];
      const tx: APJS.Text[] = [];
      this.collect(this.groups[g], im, tx);
      this.imgs.push(im);
      this.texts.push(tx);
      this.groups[g].setEnabledInHierarchy(this.shown[g]);
    }
    this.ready = true;
    return true;
  }

  private collect(o: APJS.SceneObject, im: APJS.Image[], tx: APJS.Text[]): void {
    const kids = o.getChildren();
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const a = k.getComponent('Image') as APJS.Image;
      if (a) { im.push(a); }
      const t = k.getComponent('Text') as APJS.Text;
      if (t) { tx.push(t); }
      this.collect(k, im, tx);
    }
  }

  onUpdate(dt: number): void {
    if (!this.init()) { return; }
    const f = Number.isFinite(this.fade) ? Math.min(1.5, Math.max(0.05, this.fade)) : 0.3;
    const step = dt / f;
    for (let g = 0; g < 3; g++) {
      const a = this.alpha[g];
      const t = this.target[g];
      this.alpha[g] = t > a ? Math.min(t, a + step) : Math.max(t, a - step);
      const want = this.alpha[g] > 0.001 || t > 0;
      if (want !== this.shown[g]) {
        this.groups[g].setEnabledInHierarchy(want);
        this.shown[g] = want;
      }
    }
  }

  onLateUpdate(): void {
    if (!this.ready) { return; }
    for (let g = 0; g < 3; g++) {
      if (!this.shown[g]) { continue; }
      const t = this.alpha[g];
      const a = t * t * (3 - 2 * t); // smoothstep for a soft fade
      const im = this.imgs[g];
      for (let i = 0; i < im.length; i++) {
        const c = im[i].color;
        im[i].color = new APJS.Color(c.r, c.g, c.b, a);
      }
      const tx = this.texts[g];
      for (let i = 0; i < tx.length; i++) {
        const c = tx[i].color;
        tx[i].color = new APJS.Color(c.r, c.g, c.b, a);
      }
    }
  }
}
