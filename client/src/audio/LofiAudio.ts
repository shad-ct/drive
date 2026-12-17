export interface LofiTrack {
  title: string;
  bpm: number;
  chords: number[][];
  mp3Url?: string;
}

const PROCEDURAL_TRACKS: LofiTrack[] = [
  {
    title: '01 • Midnight Rhodes',
    bpm: 74,
    chords: [
      [50, 57, 60, 64, 69],
      [43, 53, 59, 64, 69],
      [48, 55, 59, 62, 67],
      [45, 55, 58, 62, 67],
    ],
  },
  {
    title: '02 • Pastel Overpass',
    bpm: 68,
    chords: [
      [41, 52, 57, 60, 67],
      [40, 50, 55, 59, 64],
      [50, 57, 60, 64, 69],
      [48, 55, 59, 64, 67],
    ],
  },
  {
    title: '03 • Synth Rain Drift',
    bpm: 80,
    chords: [
      [45, 55, 59, 60, 64],
      [41, 53, 57, 60, 64],
      [50, 57, 60, 65, 69],
      [40, 52, 56, 60, 62],
    ],
  },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class LofiAudioPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;

  private audioElement: HTMLAudioElement | null = null;
  private tracks: LofiTrack[] = [...PROCEDURAL_TRACKS];
  private trackIndex = 0;
  private playing = false;
  private muted = false;

  private stepTimer: number | null = null;
  private stepCount = 0;
  private onChange?: () => void;

  constructor(onChange?: () => void) {
    this.onChange = onChange;
    void this.tryLoadMp3Manifest();
  }

  private async tryLoadMp3Manifest(): Promise<void> {
    try {
      const res = await fetch('/audio/tracks.json');
      if (!res.ok) return;
      const list = (await res.json()) as Array<{ title: string; url: string }>;
      if (Array.isArray(list) && list.length > 0) {
        const mp3Tracks: LofiTrack[] = list.map((item, i) => ({
          title: item.title || `Track ${i + 1}`,
          bpm: 75,
          chords: PROCEDURAL_TRACKS[i % PROCEDURAL_TRACKS.length].chords,
          mp3Url: item.url,
        }));
        this.tracks = [...mp3Tracks, ...PROCEDURAL_TRACKS];
        this.onChange?.();
      }
    } catch {
      // Procedural lofi synth works out of the box
    }
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.7;
    master.connect(ctx.destination);
    this.masterGain = master;

    const musicBus = ctx.createBiquadFilter();
    musicBus.type = 'lowpass';
    musicBus.frequency.value = 1850;
    musicBus.Q.value = 0.7;

    const mGain = ctx.createGain();
    mGain.gain.value = 0.55;
    musicBus.connect(mGain);
    mGain.connect(master);
    this.musicGain = mGain;

    // Pink-ish noise buffer for road wind + rain ambience
    const noiseLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < noiseLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.25;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.frequency.value = 260;
    wFilter.Q.value = 0.9;

    const wGain = ctx.createGain();
    wGain.gain.value = 0.02;

    noiseSrc.connect(wFilter);
    wFilter.connect(wGain);
    wGain.connect(master);
    noiseSrc.start();

    // Soft rain hiss layer
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1800;
    const rGain = ctx.createGain();
    rGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(rGain);
    rGain.connect(master);
    rainSrc.start();

    this.windFilter = wFilter;
    this.windGain = wGain;
    this.rainGain = rGain;
  }

  public getCurrentTrack(): LofiTrack {
    return this.tracks[this.trackIndex] ?? PROCEDURAL_TRACKS[0];
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  public toggleMute(): void {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : 0.7,
        this.ctx.currentTime,
        0.05
      );
    }
    if (this.audioElement) {
      this.audioElement.muted = this.muted;
    }
    if (!this.playing && !this.muted) {
      this.play();
    }
    this.onChange?.();
  }

  public play(): void {
    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.playing = true;
    this.muted = false;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.7, this.ctx.currentTime, 0.05);
    }

    const track = this.getCurrentTrack();
    if (track.mp3Url) {
      this.startMp3(track.mp3Url);
    } else {
      this.stopMp3();
      this.startProceduralLoop();
    }
    this.onChange?.();
  }

  public pause(): void {
    this.playing = false;
    this.stopProceduralLoop();
    this.stopMp3();
    this.onChange?.();
  }

  public nextTrack(): void {
    this.trackIndex = (this.trackIndex + 1) % this.tracks.length;
    this.stepCount = 0;
    if (this.playing) {
      this.stopProceduralLoop();
      this.stopMp3();
      this.play();
    } else {
      this.play();
    }
    this.onChange?.();
  }

  public updateSpeedAndWeather(speedKmh: number, isRaining: boolean): void {
    if (!this.ctx || !this.windFilter || !this.windGain) return;
    const norm = Math.max(0, Math.min(1, speedKmh / 160));
    const now = this.ctx.currentTime;
    this.windFilter.frequency.setTargetAtTime(160 + norm * 380, now, 0.12);
    this.windGain.gain.setTargetAtTime(
      this.playing ? 0.015 + norm * 0.05 : 0.008 + norm * 0.03,
      now,
      0.12
    );
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(isRaining && !this.muted ? 0.08 : 0, now, 0.4);
    }
  }

  public playCrashSound(): void {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Low thud
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);

    // Metallic crunch noise burst
    const len = Math.floor(ctx.sampleRate * 0.18);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 950;
    const ng = ctx.createGain();
    ng.gain.value = 0.28;
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
  }

  private startMp3(url: string): void {
    if (!this.audioElement) {
      this.audioElement = new Audio();
      this.audioElement.loop = true;
      this.audioElement.volume = 0.55;
    }
    this.audioElement.src = url;
    this.audioElement.muted = this.muted;
    void this.audioElement.play().catch(() => {
      this.startProceduralLoop();
    });
  }

  private stopMp3(): void {
    if (this.audioElement) {
      this.audioElement.pause();
    }
  }

  private startProceduralLoop(): void {
    this.stopProceduralLoop();
    const track = this.getCurrentTrack();
    const stepMs = (60 / track.bpm / 2) * 1000;
    this.triggerStep();
    this.stepTimer = window.setInterval(() => {
      this.triggerStep();
    }, stepMs);
  }

  private stopProceduralLoop(): void {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
  }

  private triggerStep(): void {
    if (!this.ctx || !this.musicGain || !this.playing) return;
    const ctx = this.ctx;
    const track = this.getCurrentTrack();
    const now = ctx.currentTime;
    const stepInBar = this.stepCount % 8;
    const chordIdx = Math.floor(this.stepCount / 8) % track.chords.length;
    const chord = track.chords[chordIdx];

    if (stepInBar === 0) {
      const dur = (60 / track.bpm) * 3.8;
      chord.forEach((midi, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.value = midiToFreq(midi);
        osc.detune.value = (Math.random() - 0.5) * 9;

        const startAt = now + idx * 0.025;
        const peak = idx === 0 ? 0.14 : 0.075;
        g.gain.setValueAtTime(0.0001, startAt);
        g.gain.linearRampToValueAtTime(peak, startAt + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

        osc.connect(g);
        g.connect(this.musicGain!);
        osc.start(startAt);
        osc.stop(startAt + dur + 0.05);
      });
    }

    if (stepInBar === 0 || stepInBar === 5) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(44, now + 0.11);
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }

    if (stepInBar % 2 === 1) {
      const hatLen = Math.floor(ctx.sampleRate * 0.045);
      const buf = ctx.createBuffer(1, hatLen, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < hatLen; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (hatLen * 0.3));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5000;
      const g = ctx.createGain();
      g.gain.value = 0.045;
      src.connect(hp);
      hp.connect(g);
      g.connect(this.musicGain);
      src.start(now);
    }

    if (stepInBar === 3 || stepInBar === 6) {
      if (Math.random() < 0.72) {
        const note =
          chord[2 + Math.floor(Math.random() * Math.max(1, chord.length - 2))];
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = midiToFreq(note + 12);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.05, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        osc.connect(g);
        g.connect(this.musicGain);
        osc.start(now);
        osc.stop(now + 0.65);
      }
    }

    this.stepCount += 1;
  }

  public dispose(): void {
    this.stopProceduralLoop();
    this.stopMp3();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
