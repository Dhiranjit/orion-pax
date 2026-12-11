const WORKLET_NAME = 'pcm16k-capture-processor';

const WORKLET_SOURCE = `
class Pcm16kCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.phase = 0;
    this.prevSample = 0;
    this.chunkSize = 1600;
    this.out = new Int16Array(this.chunkSize);
    this.outIdx = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel || channel.length === 0) return true;

    const len = channel.length;
    while (this.phase < len) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const s0 = idx === 0 ? this.prevSample : channel[idx - 1];
      const s1 = channel[idx];
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.out[this.outIdx++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this.outIdx === this.chunkSize) {
        const buffer = this.out.buffer;
        this.port.postMessage(buffer, [buffer]);
        this.out = new Int16Array(this.chunkSize);
        this.outIdx = 0;
      }

      this.phase += this.ratio;
    }

    this.phase -= len;
    this.prevSample = channel[len - 1];
    return true;
  }
}
registerProcessor('${WORKLET_NAME}', Pcm16kCaptureProcessor);
`;

export class AudioInput {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGain: GainNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private active = false;

  async start(onPcmFrame: (pcm16k: ArrayBuffer) => void): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone capture is not supported in this environment.');
    }

    this.active = true;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });

    if (!this.active) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    const ctx = new AudioContext();
    await ctx.resume();

    const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
    const moduleUrl = URL.createObjectURL(blob);
    try {
      await ctx.audioWorklet.addModule(moduleUrl);
    } finally {
      URL.revokeObjectURL(moduleUrl);
    }

    if (!this.active) {
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      return;
    }

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;

    const workletNode = new AudioWorkletNode(ctx, WORKLET_NAME);
    workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      if (this.active && event.data instanceof ArrayBuffer) {
        onPcmFrame(event.data);
      }
    };

    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    source.connect(analyser);
    source.connect(workletNode);
    workletNode.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.stream = stream;
    this.ctx = ctx;
    this.analyser = analyser;
    this.workletNode = workletNode;
    this.silentGain = silentGain;
    this.dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  sampleLevel(): number {
    if (!this.active || !this.analyser || !this.dataArray) return 0;

    this.analyser.getByteTimeDomainData(this.dataArray);
    let sumSq = 0;
    for (let i = 0; i < this.dataArray.length; i++) {
      const centered = (this.dataArray[i] - 128) / 128;
      sumSq += centered * centered;
    }
    const rms = Math.sqrt(sumSq / this.dataArray.length);
    return Math.max(0, Math.min(1, rms * 3.8));
  }

  stop(): void {
    this.active = false;
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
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
