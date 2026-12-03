// src/audio.js
// Erosion-reactive Web Audio synth + dual-track BGM crossfade (Main <-> Boss) + mobile Haptics.

export const AudioFX = {
  ctx: null,
  enabled: true,
  volume: 0.7,
  bgmEnabled: true,
  bgmVolume: 0.45,
  hapticsEnabled: true,
  externalSfx: {},
  bgmTracks: { main: null, boss: null },
  activeTrack: 'main',
  _unlocked: false,
  _bgmTargetRate: 1.0,
  _fadeTimer: null,

  setConfig(enabled, volume, bgmEnabled = this.bgmEnabled, bgmVolume = this.bgmVolume, hapticsEnabled = this.hapticsEnabled) {
    this.enabled = enabled !== false;
    this.volume = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0.7));
    this.bgmEnabled = bgmEnabled !== false;
    this.bgmVolume = Math.min(1, Math.max(0, Number.isFinite(bgmVolume) ? bgmVolume : 0.45));
    this.hapticsEnabled = hapticsEnabled !== false;
    this._syncBgmState();
  },

  vibrate(pattern) {
    if (!this.hapticsEnabled) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  },

  _syncBgmState() {
    for (const [key, audio] of Object.entries(this.bgmTracks)) {
      if (!audio) continue;
      if (!this.bgmEnabled) {
        audio.volume = 0;
        if (!audio.paused) audio.pause();
      } else if (key === this.activeTrack) {
        audio.volume = this.bgmVolume;
        if (this._unlocked && audio.paused) audio.play().catch(() => {});
      } else {
        audio.volume = 0;
        if (!audio.paused) audio.pause();
      }
    }
  },

  setBgmTrack(trackName = 'main') {
    const nextKey = this.bgmTracks[trackName] ? trackName : 'main';
    if (nextKey === this.activeTrack) return;
    const prevAudio = this.bgmTracks[this.activeTrack];
    const nextAudio = this.bgmTracks[nextKey];
    this.activeTrack = nextKey;

    if (!this.bgmEnabled || !this._unlocked || !nextAudio) return;

    if (this._fadeTimer) clearInterval(this._fadeTimer);
    nextAudio.volume = 0;
    try { nextAudio.playbackRate = this._bgmTargetRate; } catch (_) {}
    nextAudio.play().catch(() => {});

    const steps = 12;
    let step = 0;
    const targetVol = this.bgmVolume;
    const startPrevVol = prevAudio ? prevAudio.volume : 0;

    this._fadeTimer = setInterval(() => {
      step++;
      const t = Math.min(1, step / steps);
      if (nextAudio) nextAudio.volume = Math.min(1, Math.max(0, targetVol * t));
      if (prevAudio) prevAudio.volume = Math.min(1, Math.max(0, startPrevVol * (1 - t)));
      if (step >= steps) {
        clearInterval(this._fadeTimer);
        this._fadeTimer = null;
        if (prevAudio && !prevAudio.paused) prevAudio.pause();
      }
    }, 50);
  },

  setBgmMood(mode = 'normal') {
    const audio = this.bgmTracks[this.activeTrack];
    if (!audio || !this.bgmEnabled) return;
    const rate = mode === 'overdrive' ? 1.06 : mode === 'freeze' ? 0.9 : 1.0;
    if (Math.abs(this._bgmTargetRate - rate) > 0.001) {
      this._bgmTargetRate = rate;
      try { audio.playbackRate = rate; } catch (_) {}
    }
  },

  unlock() {
    this._unlocked = true;
    if (this.enabled) {
      if (!this.ctx && typeof window !== 'undefined') {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    const active = this.bgmTracks[this.activeTrack];
    if (active && this.bgmEnabled && active.paused) {
      active.volume = this.bgmVolume;
      active.play().catch(() => {});
    }
  },

  registerExternalSfx(key, relativeUrl) {
    if (typeof Audio === 'undefined') return;
    this.externalSfx[key] = relativeUrl;
  },

  setExternalBgm(relativeUrl, trackKey = 'main') {
    if (typeof Audio === 'undefined') return;
    if (this.bgmTracks[trackKey]) this.bgmTracks[trackKey].pause();
    const audio = new Audio(relativeUrl);
    audio.loop = true;
    audio.preload = 'none';
    audio.volume = (this.bgmEnabled && trackKey === this.activeTrack) ? this.bgmVolume : 0;
    this.bgmTracks[trackKey] = audio;
  },

  _tryPlayExternal(key) {
    const url = this.externalSfx[key];
    if (!url || typeof Audio === 'undefined') return false;
    try {
      const a = new Audio(url);
      a.volume = this.volume;
      a.play().catch(() => {});
      return true;
    } catch (_) {
      return false;
    }
  },

  playShot(erosion, isCrit, isOverdrive) {
    if (!this.enabled || this.volume <= 0) return;
    if (this._tryPlayExternal('shot')) return;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const baseFreq = Math.max(85, 520 - erosion * 3.4);
    osc.type = erosion > 55 || isOverdrive ? 'sawtooth' : erosion > 20 ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(isCrit ? baseFreq * 1.45 : baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(45, baseFreq * 0.35), now + (isOverdrive ? 0.1 : 0.065));
    const amp = (isCrit ? 0.09 : 0.055) * this.volume;
    gain.gain.setValueAtTime(amp, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isOverdrive ? 0.11 : 0.07));
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  },

  playTap() {
    if (!this.enabled || this.volume <= 0) return;
    if (this._tryPlayExternal('tap')) return;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.05);
    gain.gain.setValueAtTime(0.05 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  },

  playSkill(kind = 'devour') {
    if (!this.enabled || this.volume <= 0) return;
    if (this._tryPlayExternal(`skill_${kind}`)) return;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    if (kind === 'freeze') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.2);
    }
    gain.gain.setValueAtTime(0.11 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);
  },

  playBreak() {
    if (!this.enabled || this.volume <= 0 || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Crisp dual-oscillator armor shatter chime
    for (const [freqStart, freqEnd, type] of [[920, 1480, 'triangle'], [220, 80, 'sawtooth']]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + 0.18);
      gain.gain.setValueAtTime(0.11 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.23);
    }
  },

  playAlert(high = false) {
    if (!this.enabled || this.volume <= 0) return;
    if (this._tryPlayExternal('alert')) return;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(high ? 220 : 120, now);
    osc.frequency.linearRampToValueAtTime(high ? 660 : 58, now + 0.28);
    gain.gain.setValueAtTime(0.11 * this.volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.31);
  }
};
