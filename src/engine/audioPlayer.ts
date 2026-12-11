const OUTPUT_SAMPLE_RATE = 24000;

export class AudioPlayer {
  private ctx: AudioContext | null = null;
  private inputGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private ringOsc: OscillatorNode | null = null;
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
      const { input, analyser, ringOsc } = this.buildVoiceChain(ctx);

      this.ctx = ctx;
      this.inputGain = input;
      this.analyser = analyser;
      this.ringOsc = ringOsc;
      this.dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    return this.ctx;
  }

  /**
   * Generates a short stereo metallic-chamber impulse response (~0.7s)
   * with strong early metallic reflections and smooth decay.
   */
  private createReverbImpulse(ctx: AudioContext, durationSec = 0.7, decay = 3.0): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const earlyTaps = ch === 0 ? [0.011, 0.023, 0.041, 0.063] : [0.013, 0.029, 0.047, 0.071];
      for (let k = 0; k < earlyTaps.length; k++) {
        const idx = Math.floor(earlyTaps[k] * ctx.sampleRate);
        if (idx < length) {
          data[idx] += 0.65 * Math.pow(0.68, k);
        }
      }
    }

    return impulse;
  }

  /**
   * Soft asymmetric saturation curve to add subtle metallic harmonic grit to the wet alloy bus.
   */
  private createMetallicDriveCurve(drive = 3.2): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
    }
    return curve;
  }

  /**
   * Builds a Prime-style Cybertronian vocal DSP chain:
   * 1. Dry path: deep chest bass weight + crisp articulation so every word stays clear.
   * 2. Titanium comb bank: 3 short prime-ratio feedback delays + harmonic saturation for alloy ring.
   * 3. Cybertronian throat ring-mod: 68 Hz sine amplitude modulation on vocal formants (zero hum on silence).
   * 4. Stereo metallic chamber reverb -> broadcast compressor -> AnalyserNode -> speakers.
   */
  private buildVoiceChain(ctx: AudioContext): {
    input: GainNode;
    analyser: AnalyserNode;
    ringOsc: OscillatorNode;
  } {
    const input = ctx.createGain();
    input.gain.value = 1.0;

    const masterBus = ctx.createGain();
    masterBus.gain.value = 1.0;

    // 1. Dry vocal path: deep Prime bass + chest weight + articulation presence
    const highPass = ctx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 45;

    const subChest = ctx.createBiquadFilter();
    subChest.type = 'peaking';
    subChest.frequency.value = 95;
    subChest.Q.value = 0.9;
    subChest.gain.value = 3.6;

    const chestShelf = ctx.createBiquadFilter();
    chestShelf.type = 'lowshelf';
    chestShelf.frequency.value = 155;
    chestShelf.gain.value = 6.5;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2950;
    presence.Q.value = 1.1;
    presence.gain.value = 2.8;

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.74;

    input.connect(highPass);
    highPass.connect(subChest);
    subChest.connect(chestShelf);
    chestShelf.connect(presence);
    presence.connect(dryGain);
    dryGain.connect(masterBus);

    // 2. Titanium comb-filter resonator bank (unmistakable metallic chassis ring)
    const metalPre = ctx.createBiquadFilter();
    metalPre.type = 'bandpass';
    metalPre.frequency.value = 1650;
    metalPre.Q.value = 0.85;

    const metalDrive = ctx.createWaveShaper();
    metalDrive.curve = this.createMetallicDriveCurve(3.6);
    metalDrive.oversample = '2x';

    const metalMix = ctx.createGain();
    metalMix.gain.value = 0.42;

    const combSpecs: [number, number][] = [
      [0.0043, 0.62],
      [0.0071, 0.59],
      [0.0113, 0.54],
    ];

    input.connect(metalPre);
    metalPre.connect(metalDrive);

    for (const [delaySec, feedback] of combSpecs) {
      const delay = ctx.createDelay(0.05);
      delay.delayTime.value = delaySec;
      const fb = ctx.createGain();
      fb.gain.value = feedback;
      delay.connect(fb);
      fb.connect(delay);

      metalDrive.connect(delay);
      delay.connect(metalMix);
    }

    const metalSheen = ctx.createBiquadFilter();
    metalSheen.type = 'highshelf';
    metalSheen.frequency.value = 2200;
    metalSheen.gain.value = 4.0;

    metalMix.connect(metalSheen);
    metalSheen.connect(masterBus);

    // 3. Cybertronian vocal-diaphragm ring modulator (64 Hz sidebands, silent when idle)
    const ringBand = ctx.createBiquadFilter();
    ringBand.type = 'bandpass';
    ringBand.frequency.value = 1200;
    ringBand.Q.value = 0.7;

    const ringModGain = ctx.createGain();
    ringModGain.gain.value = 0;

    const ringOsc = ctx.createOscillator();
    ringOsc.type = 'sine';
    ringOsc.frequency.value = 64;
    ringOsc.connect(ringModGain.gain);
    ringOsc.start();

    const ringOut = ctx.createGain();
    ringOut.gain.value = 0.38;

    input.connect(ringBand);
    ringBand.connect(ringModGain);
    ringModGain.connect(ringOut);
    ringOut.connect(masterBus);

    // 4. Stereo metallic chamber reverberence (filtered so deep bass stays punchy)
    const reverbHighPass = ctx.createBiquadFilter();
    reverbHighPass.type = 'highpass';
    reverbHighPass.frequency.value = 170;

    const reverbLowPass = ctx.createBiquadFilter();
    reverbLowPass.type = 'lowpass';
    reverbLowPass.frequency.value = 4200;

    const convolver = ctx.createConvolver();
    convolver.normalize = true;
    convolver.buffer = this.createReverbImpulse(ctx, 0.74, 2.9);

    const reverbMix = ctx.createGain();
    reverbMix.gain.value = 0.32;

    // Feed both dry voice and metallic sheen into the chamber reverb
    input.connect(reverbHighPass);
    metalSheen.connect(reverbHighPass);
    reverbHighPass.connect(reverbLowPass);
    reverbLowPass.connect(convolver);
    convolver.connect(reverbMix);
    reverbMix.connect(masterBus);

    // 5. Master broadcast compressor + live RMS analyser for OrbitalCore
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -15;
    compressor.knee.value = 12;
    compressor.ratio.value = 4.0;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.13;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;

    masterBus.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(ctx.destination);

    return { input, analyser, ringOsc };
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
    source.connect(this.inputGain!);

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
    if (this.ringOsc) {
      try {
        this.ringOsc.stop();
      } catch {
        // Already stopped
      }
      this.ringOsc.disconnect();
      this.ringOsc = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.inputGain = null;
    this.analyser = null;
    this.dataArray = null;
  }
}
