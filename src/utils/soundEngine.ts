import type { AudioTrack } from '../types/tribu';

/**
 * Hybrid Andean Soundscape & Custom Playlist Engine (Web Audio API + HTMLAudioElement)
 * - When the admin uploads 1 to 3 songs, plays them through a Web Audio AnalyserNode
 *   so the live canvas spectrum dances to the actual music, with seamless next/prev switching.
 * - When no custom songs are configured, plays the procedural Andean páramo soundscape
 *   (filtered wind texture modulated by cursor X/Y + 76 BPM bombo + D-minor pentatonic quena).
 */

const PENTATONIC_HZ = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33]; // D4, F4, G4, A4, C5, D5

export interface SoundEngineState {
  playing: boolean;
  volume: number;
  tracks: AudioTrack[];
  currentTrackIndex: number;
  mode: 'custom' | 'procedural';
}

type SoundStateListener = (state: SoundEngineState) => void;

class AndeanSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array | null = null;
  private beatTimer: number | null = null;

  // Custom audio playlist support (up to 3 uploaded songs)
  private tracks: AudioTrack[] = [];
  private currentTrackIndex = 0;
  private audioEl: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;

  private playing = false;
  private mode: 'custom' | 'procedural' = 'procedural';
  private volume = 0.55;
  private step = 0;
  private pointerX = 0.5;
  private pointerY = 0.5;
  private listeners = new Set<SoundStateListener>();

  subscribe(listener: SoundStateListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SoundEngineState {
    return {
      playing: this.playing,
      volume: this.volume,
      tracks: this.tracks,
      currentTrackIndex: this.currentTrackIndex,
      mode: this.mode,
    };
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getVolume(): number {
    return this.volume;
  }

  getTracks(): AudioTrack[] {
    return this.tracks;
  }

  getCurrentTrackIndex(): number {
    return this.currentTrackIndex;
  }

  getCurrentTrack(): AudioTrack | null {
    if (this.tracks.length === 0) return null;
    return this.tracks[this.currentTrackIndex % this.tracks.length] || null;
  }

  setTracks(nextTracks: AudioTrack[]): void {
    const cleaned = Array.isArray(nextTracks) ? nextTracks.filter((t) => Boolean(t?.url)) : [];
    const prevTrack = this.getCurrentTrack();
    const prevMode = this.mode;
    this.tracks = cleaned;

    if (cleaned.length === 0) {
      this.currentTrackIndex = 0;
      if (this.playing && prevMode === 'custom') {
        this.stop();
        void this.start();
        return;
      }
      this.emit();
      return;
    }

    // Preserve active track index if the same song is still present
    if (prevTrack) {
      const sameIdx = cleaned.findIndex((t) => t.id === prevTrack.id || t.url === prevTrack.url);
      this.currentTrackIndex = sameIdx >= 0 ? sameIdx : 0;
    } else {
      this.currentTrackIndex = 0;
    }

    // If playing procedural and admin just uploaded songs, switch cleanly to custom song
    if (this.playing && prevMode === 'procedural') {
      this.stop();
      void this.start();
      return;
    }

    // If playing custom and the active song URL changed/was removed, play the new current track
    if (this.playing && prevMode === 'custom') {
      const nextCurrent = this.getCurrentTrack();
      if (!prevTrack || !nextCurrent || prevTrack.url !== nextCurrent.url) {
        void this.playCustomTrackAt(this.currentTrackIndex);
        return;
      }
    }

    this.emit();
  }

  setVolume(next: number): void {
    this.volume = Math.max(0, Math.min(1, next));
    if (this.masterGain && this.ctx) {
      const gainScale = this.mode === 'custom' ? 0.95 : 0.45;
      this.masterGain.gain.setTargetAtTime(this.volume * gainScale, this.ctx.currentTime, 0.08);
    }
    if (this.audioEl && !this.mediaSource) {
      this.audioEl.volume = this.volume;
    }
    this.emit();
  }

  setPointer(nx: number, ny: number): void {
    this.pointerX = Math.max(0, Math.min(1, nx));
    this.pointerY = Math.max(0, Math.min(1, ny));
    if (this.windFilter && this.ctx && this.playing && this.mode === 'procedural') {
      const cutoff = 260 + this.pointerX * 920;
      const q = 0.8 + (1 - this.pointerY) * 2.4;
      this.windFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.12);
      this.windFilter.Q.setTargetAtTime(q, this.ctx.currentTime, 0.12);
    }
  }

  getEnergy(): { bass: number; mid: number } {
    if (!this.playing || !this.analyser || !this.freqData) {
      return { bass: 0, mid: 0 };
    }
    this.analyser.getByteFrequencyData(this.freqData as Uint8Array<ArrayBuffer>);
    let bassSum = 0;
    for (let i = 0; i < 6; i++) bassSum += this.freqData[i];
    let midSum = 0;
    for (let i = 6; i < 24; i++) midSum += this.freqData[i];
    return {
      bass: bassSum / (6 * 255),
      mid: midSum / (18 * 255),
    };
  }

  getBins(count: number): number[] {
    if (!this.playing || !this.analyser || !this.freqData) {
      return Array(count).fill(0);
    }
    this.analyser.getByteFrequencyData(this.freqData as Uint8Array<ArrayBuffer>);
    const out: number[] = [];
    const stride = Math.max(1, Math.floor(this.freqData.length / count));
    for (let i = 0; i < count; i++) {
      out.push((this.freqData[i * stride] || 0) / 255);
    }
    return out;
  }

  async toggle(): Promise<boolean> {
    if (this.playing) {
      this.stop();
      return false;
    }
    await this.start();
    return this.playing;
  }

  async selectTrack(index: number): Promise<void> {
    if (this.tracks.length === 0) return;
    const normalized = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;
    this.currentTrackIndex = normalized;
    if (this.playing) {
      await this.playCustomTrackAt(normalized);
    } else {
      await this.start();
    }
  }

  async nextTrack(): Promise<void> {
    if (this.tracks.length <= 1) return;
    await this.selectTrack(this.currentTrackIndex + 1);
  }

  async prevTrack(): Promise<void> {
    if (this.tracks.length <= 1) return;
    await this.selectTrack(this.currentTrackIndex - 1);
  }

  async start(): Promise<void> {
    if (this.playing) return;
    if (this.tracks.length > 0) {
      await this.playCustomTrackAt(this.currentTrackIndex);
      return;
    }
    await this.startProcedural();
  }

  private cleanupAudioNodes(): void {
    if (this.beatTimer !== null) {
      window.clearInterval(this.beatTimer);
      this.beatTimer = null;
    }
    if (this.audioEl) {
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.mediaSource = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.windFilter = null;
    this.analyser = null;
    this.freqData = null;
  }

  private async playCustomTrackAt(index: number, triedUrls?: Set<string>): Promise<void> {
    const total = this.tracks.length;
    if (total === 0) {
      await this.startProcedural();
      return;
    }
    const normalizedIdx = ((index % total) + total) % total;
    const track = this.tracks[normalizedIdx];
    const attempted = triedUrls ?? new Set<string>();
    if (!track || !track.url || attempted.has(track.url)) {
      await this.startProcedural();
      return;
    }
    attempted.add(track.url);

    this.cleanupAudioNodes();
    this.currentTrackIndex = normalizedIdx;
    this.mode = 'custom';

    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.src = track.url;
    audio.preload = 'auto';
    audio.loop = total === 1;

    let fellBack = false;
    const fallbackToNextOrProcedural = () => {
      if (fellBack) return;
      fellBack = true;
      const nextIdx = (normalizedIdx + 1) % total;
      if (total > 1 && attempted.size < total) {
        void this.playCustomTrackAt(nextIdx, attempted);
      } else {
        void this.startProcedural();
      }
    };

    audio.onended = () => {
      if (!this.playing) return;
      if (this.tracks.length > 1) {
        void this.playCustomTrackAt((this.currentTrackIndex + 1) % this.tracks.length);
      }
    };

    audio.onerror = () => {
      if (this.audioEl !== audio) return;
      fallbackToNextOrProcedural();
    };

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (AudioCtx) {
      try {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const source = ctx.createMediaElementSource(audio);
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(Math.max(0.02, this.volume * 0.95), ctx.currentTime);

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.84;

        source.connect(masterGain);
        masterGain.connect(analyser);
        analyser.connect(ctx.destination);

        this.ctx = ctx;
        this.mediaSource = source;
        this.masterGain = masterGain;
        this.analyser = analyser;
        this.freqData = new Uint8Array(analyser.frequencyBinCount);
      } catch {
        // Fallback to direct HTMLAudioElement volume if WebAudio media source fails
        audio.volume = this.volume;
      }
    } else {
      audio.volume = this.volume;
    }

    this.audioEl = audio;
    try {
      await audio.play();
      if (!fellBack) {
        this.playing = true;
      }
    } catch (err) {
      const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      if (errName === 'NotAllowedError') {
        this.cleanupAudioNodes();
        this.playing = false;
      } else {
        fallbackToNextOrProcedural();
        return;
      }
    }
    this.emit();
  }

  private async startProcedural(): Promise<void> {
    this.cleanupAudioNodes();
    this.mode = 'procedural';
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(
      Math.max(0.02, this.volume * 0.45),
      ctx.currentTime + 0.6
    );

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.84;

    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    // Páramo wind noise layer
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2) * 0.45;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 1.4;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.24;

    noiseSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    noiseSrc.start();

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.windFilter = windFilter;
    this.analyser = analyser;
    this.freqData = new Uint8Array(analyser.frequencyBinCount);
    this.playing = true;
    this.step = 0;

    // 76 BPM pulse (~394ms per eighth note)
    const tick = () => {
      if (!this.playing || !this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const s = this.step % 16;

      // Warm bombo heartbeat on 0, 6, 8
      if (s === 0 || s === 6 || s === 8) {
        this.triggerBombo(now, s === 0 ? 0.34 : 0.22);
      }

      // Soft Andean quena pentatonic harmonic note
      if (s === 0 || s === 4 || s === 10 || s === 13) {
        const noteIndex = Math.floor(this.pointerX * (PENTATONIC_HZ.length - 1));
        const offset = s === 0 ? 0 : s === 4 ? 2 : s === 10 ? 3 : 1;
        const freq = PENTATONIC_HZ[(noteIndex + offset) % PENTATONIC_HZ.length];
        this.triggerQuena(now, freq);
      }

      this.step += 1;
    };

    tick();
    this.beatTimer = window.setInterval(tick, 394);
    this.emit();
  }

  private triggerBombo(time: number, level: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(102, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.19);
    gain.gain.setValueAtTime(level, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.3);
  }

  private triggerQuena(time: number, freq: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const harmonic = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    harmonic.type = 'sine';
    harmonic.frequency.setValueAtTime(freq * 2, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900 + (1 - this.pointerY) * 1200, time);

    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.11, time + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 1.15);

    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.25;

    osc.connect(filter);
    harmonic.connect(harmGain);
    harmGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(time);
    harmonic.start(time);
    osc.stop(time + 1.2);
    harmonic.stop(time + 1.2);
  }

  stop(): void {
    this.playing = false;
    this.cleanupAudioNodes();
    this.emit();
  }
}

export const soundEngine = new AndeanSoundEngine();
