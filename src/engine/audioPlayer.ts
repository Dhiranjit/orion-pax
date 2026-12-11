const OUTPUT_SAMPLE_RATE = 24000;

export class AudioPlayer {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private onPlaybackEnd?: () => void;

  constructor(onPlaybackEnd?: () => void) {
    this.onPlaybackEnd = onPlaybackEnd;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext();
      const gain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.65;

      gain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.gain = gain;
      this.analyser = analyser;
      this.dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    return this.ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  enqueue(pcm24k: ArrayBuffer): void {
    const sampleCount = Math.floor(pcm24k.byteLength / 2);
    if (sampleCount === 0) return;

    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const view = new DataView(pcm24k);
    const floats = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      floats[i] = view.getInt16(i * 2, true) / 32768;
    }

    const buffer = ctx.createBuffer(1, sampleCount, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(floats, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.gain!);

    const startAt = Math.max(ctx.currentTime + 0.015, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      if (this.activeSources.size === 0) {
        this.nextStartTime = 0;
        this.onPlaybackEnd?.();
      }
    };

    source.start(startAt);
  }

  flush(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Source may have already finished before stop
      }
      source.disconnect();
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  sampleLevel(): number {
    if (!this.analyser || !this.dataArray || this.activeSources.size === 0) return 0;

    this.analyser.getByteTimeDomainData(this.dataArray);
    let sumSq = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      const centered = (this.dataArray[i] - 128) / 128;
      sumSq += centered * centered;
    }
    const rms = Math.sqrt(sumSq / this.dataArray.length);
    return Math.max(0, Math.min(1, rms * 4.2));
  }

  dispose(): void {
    this.flush();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.gain = null;
    this.analyser = null;
    this.dataArray = null;
  }
}
