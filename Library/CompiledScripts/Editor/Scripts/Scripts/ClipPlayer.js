const APJS = globalThis.orion['@orion/orion-sdk/EditorFramework'].APJS;

const {BasicScriptNode} = require('../../BasicScriptNode');
const {
  customNode,
  component,
  input,
  output,
  serializeSceneObjectFlag,
  serializeProperty,
  label, readOnly, slider, spinBox, dropDown,
  textArea, header, showIf, tooltip, separator,
  space, groupBegin, groupEnd, disablePin,
} = require('../../OrionDecorators');

"use strict";
// ClipPlayer: plays a question's clip in the rounded frame under the face.
//   yas_clip [videoTexture] -> put the clip on the Video image, pop it in, play it once
//   when the clip ends (Mp4Event.PlayEnd, or its duration as a fallback) -> emits yas_clip_done
//   yas_phase 'question' / 'intro' / 'end' -> stop and hide (during 'swap' it stays on its
//   last frame while the screen fades out)
// The clip texture is only swapped while the Video object is hidden, so there is no flash.
// The frame object carries the rounded MaskRenderer, which clips its children and draws
// nothing itself, so the clip is shown on a child image (pictureObj).
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ClipPlayer = void 0;
let ClipPlayer = class ClipPlayer extends APJS.BasicScriptComponent {
    constructor() {
        super(...arguments);
        // ---- Gameplay Tuning
        this.popTime = 0.3;
        this.evClip = APJS.EventManager.defineUserEventType('yas_clip');
        this.evClipDone = APJS.EventManager.defineUserEventType('yas_clip_done');
        this.evPhase = APJS.EventManager.defineUserEventType('yas_phase');
        this.ready = false;
        this.tex = null;
        this.mp4 = null;
        this.showing = false;
        this.playing = false;
        this.t = 0;
        this.dur = -1; // seconds, -1 = unknown
    }
    onStart() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.on(this.evClip, this.onClip, this);
        g.on(this.evPhase, this.onPhase, this);
    }
    onDestroy() {
        const g = APJS.EventManager.getGlobalEmitter();
        g.off(this.evClip, this.onClip, this);
        g.off(this.evPhase, this.onPhase, this);
        this.detach();
    }
    init() {
        if (this.ready) {
            return true;
        }
        if (!this.videoObj || !this.pictureObj) {
            return false;
        }
        // a MaskRenderer object only clips its children, so the clip goes on the child image
        this.img = this.pictureObj.getComponent('Image');
        this.tf = this.videoObj.getComponent('ScreenTransform');
        if (!this.img || !this.tf) {
            return false;
        }
        this.ready = true;
        return true;
    }
    // yas_clip [videoTexture]
    onClip(ev) {
        if (!this.init()) {
            return;
        }
        const tex = ev.args[0];
        if (!tex) {
            this.emit(this.evClipDone, []);
            return;
        }
        this.detach();
        this.videoObj.setEnabledInHierarchy(false);
        this.img.texture = tex;
        this.tex = tex;
        try {
            this.mp4 = tex.getControl();
            APJS.EventManager.getObjectEmitter(tex).on(APJS.Mp4Event.PlayEnd, this.onPlayEnd, this);
            this.mp4.loopCount = 1;
            this.mp4.play();
            const d = this.mp4.duration;
            // APJS docs say microseconds, the EH skill says seconds: accept both
            this.dur = d > 0 ? (d > 1000 ? d / 1000000 : d) : -1;
        }
        catch (e) {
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
    onPlayEnd() {
        this.finish('PlayEnd');
    }
    onPhase(ev) {
        const p = ev.args[0];
        if (p === 'question' || p === 'intro' || p === 'end') {
            this.hide();
        }
    }
    onUpdate(dt) {
        if (!this.init()) {
            return;
        }
        if (this.playing) {
            this.t += dt;
            // fallback when PlayEnd never arrives
            if (this.dur > 0 && this.t > this.dur + 0.5) {
                this.finish('duration');
            }
        }
    }
    onLateUpdate() {
        if (!this.ready) {
            return;
        }
        // a parent screen being re-enabled must not bring back a hidden video
        if (!this.showing && this.videoObj.enabled) {
            this.videoObj.setEnabledInHierarchy(false);
        }
        if (this.showing) {
            const p = Math.min(1, this.t / this.clamp(this.popTime, 0.05, 1, 0.3));
            const s = 0.6 + 0.4 * this.backOut(p);
            this.tf.localScale = new APJS.Vector3f(s, s, 1);
        }
    }
    finish(why) {
        if (!this.playing) {
            return;
        }
        this.playing = false;
        console.log('[Clip] done (' + why + ') at ' + this.t.toFixed(2) + ' s');
        this.emit(this.evClipDone, []);
    }
    hide() {
        this.playing = false;
        this.showing = false;
        if (this.mp4) {
            try {
                this.mp4.stop();
            }
            catch (e) { /* engine null before first play */ }
        }
        this.detach();
        if (this.ready) {
            this.videoObj.setEnabledInHierarchy(false);
        }
    }
    detach() {
        if (this.tex) {
            try {
                APJS.EventManager.getObjectEmitter(this.tex).off(APJS.Mp4Event.PlayEnd, this.onPlayEnd, this);
            }
            catch (e) { /* ignore */ }
        }
        this.tex = null;
    }
    backOut(p) {
        const s = 1.7;
        const q = p - 1;
        return 1 + (s + 1) * q * q * q + s * q * q;
    }
    emit(type, args) {
        const ev = APJS.EventManager.createEvent(type);
        ev.args = args;
        APJS.EventManager.getGlobalEmitter().emit(ev);
    }
    clamp(v, lo, hi, def) {
        if (!Number.isFinite(v)) {
            return def;
        }
        return Math.min(hi, Math.max(lo, v));
    }
};
__decorate([
    serializeProperty,
    tooltip('Seconds for the video frame to pop in (0.05-1)'),
    slider(0.05, 1, 0.05)
], ClipPlayer.prototype, "popTime", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Video frame (rounded MaskRenderer; shown, hidden and popped)')
], ClipPlayer.prototype, "videoObj", void 0);
__decorate([
    serializeSceneObjectFlag,
    serializeProperty,
    tooltip('Image inside the frame that shows the clip (the mask clips it)')
], ClipPlayer.prototype, "pictureObj", void 0);
ClipPlayer = __decorate([
    component()
], ClipPlayer);
exports.ClipPlayer = ClipPlayer;
