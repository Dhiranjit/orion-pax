export type AudioInputMode = 'mic' | 'simulated';

export class MicAnalyser {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private mode: AudioInputMode = 'simulated';
  private active = false;
  private simClock = 0;

  async start(): Promise<AudioInputMode> {
    this.active = true;
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!this.active) {
          stream.getTracks().forEach((t) => t.stop());
          return 'simulated';
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          stream.getTracks().forEach((t) => t.stop());
          this.mode = 'simulated';
          return this.mode;
        }
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        this.stream = stream;
        this.ctx = ctx;
        this.analyser = analyser;
        this.dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        this.mode = 'mic';
        return this.mode;
      }
    } catch {
      // Permission denied or unavailable mic -> fall back cleanly to organic simulation
    }
    this.mode = 'simulated';
    return this.mode;
  }

  sample(dt: number): number {
    if (!this.active) return 0;

    if (this.mode === 'mic' && this.analyser && this.dataArray) {
      this.analyser.getByteTimeDomainData(this.dataArray);
      let sumSq = 0;
      for (let i = 0; i < this.dataArray.length; i++) {
        const centered = (this.dataArray[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / this.dataArray.length);
      return Math.max(0, Math.min(1, rms * 3.8));
    }

    // Organic speech-like envelope for fallback/demo reactivity
    this.simClock += dt;
    const syllable = Math.max(0, Math.sin(this.simClock * 7.2) * 0.55 + Math.sin(this.simClock * 13.7) * 0.35);
    const cadence = 0.5 + 0.5 * Math.sin(this.simClock * 2.1);
    return Math.max(0.06, Math.min(0.95, syllable * cadence + 0.08));
  }

  getMode(): AudioInputMode {
    return this.mode;
  }

  stop(): void {
    this.active = false;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.dataArray = null;
  }
}
