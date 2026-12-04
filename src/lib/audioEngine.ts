/** WebAudio playback engine: one buffer, one source, precise clock + capture stream. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private captureNode: MediaStreamAudioDestinationNode | null = null;
  private buffer: AudioBuffer | null = null;
  private src: AudioBufferSourceNode | null = null;
  private startCtxTime = 0;
  private pos = 0;

  playing = false;
  duration = 0;
  peaks: Float32Array | null = null;
  peaksPerSecond = 60;
  fileName = '';
  onEnded: (() => void) | null = null;

  private ensure(): AudioContext {
    if (!this.ctx) {
      const Ctor: typeof AudioContext =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      this.gain = this.ctx.createGain();
      this.captureNode = this.ctx.createMediaStreamDestination();
      this.gain.connect(this.ctx.destination);
      this.gain.connect(this.captureNode);
    }
    return this.ctx;
  }

  get hasAudio(): boolean {
    return this.buffer != null;
  }

  get currentTime(): number {
    if (!this.ctx) return this.pos;
    if (!this.playing) return this.pos;
    return Math.min(this.duration, this.pos + (this.ctx.currentTime - this.startCtxTime));
  }

  async load(file: File): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
    const data = await file.arrayBuffer();
    const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, (e) => reject(e ?? new Error('Cannot decode audio')));
      if (p && typeof (p as Promise<AudioBuffer>).then === 'function') {
        (p as unknown as Promise<AudioBuffer>).then(resolve).catch(reject);
      }
    });
    this.pause();
    this.buffer = buffer;
    this.duration = buffer.duration;
    this.fileName = file.name;
    this.pos = 0;
    this.peaks = computePeaks(buffer, this.peaksPerSecond);
  }

  setVolume(v: number): void {
    this.ensure();
    if (this.gain) this.gain.gain.value = Math.max(0, Math.min(1, v));
  }

  play(): void {
    if (!this.buffer) return;
    const ctx = this.ensure();
    if (ctx.state === 'suspended') void ctx.resume();
    // Restart from the top when the previous run played to the end.
    if (this.pos >= this.duration - 0.01) this.pos = 0;
    this.killSource();
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gain!);
    src.onended = () => {
      // A source that was killed by a seek / pause fires onended later: ignore it,
      // otherwise scrubbing while playing would snap the playhead to the end.
      if (this.src !== src) return;
      this.src = null;
      this.playing = false;
      this.pos = this.duration;
      this.onEnded?.();
    };
    this.startCtxTime = ctx.currentTime;
    try {
      src.start(0, this.pos);
    } catch {
      return;
    }
    this.src = src;
    this.playing = true;
  }

  pause(): void {
    if (this.playing) this.pos = this.currentTime;
    this.playing = false;
    this.killSource();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(t: number): void {
    const target = Math.max(0, Math.min(this.duration || 0, t));
    const wasPlaying = this.playing;
    this.playing = false;
    this.killSource();
    this.pos = target;
    if (wasPlaying) this.play();
  }

  private killSource(): void {
    if (this.src) {
      const dead = this.src;
      this.src = null;
      try {
        dead.stop();
      } catch {
        /* already stopped */
      }
      dead.disconnect();
    }
  }

  /** Audio track used by the video exporter. */
  captureStream(): MediaStream {
    this.ensure();
    return this.captureNode!.stream;
  }

  dispose(): void {
    this.pause();
    void this.ctx?.close();
    this.ctx = null;
  }
}

export function computePeaks(buffer: AudioBuffer, binsPerSecond = 60): Float32Array {
  const bins = Math.max(1, Math.ceil(buffer.duration * binsPerSecond));
  const out = new Float32Array(bins);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  const perBin = Math.max(1, Math.floor(buffer.length / bins));
  for (let i = 0; i < bins; i++) {
    const from = i * perBin;
    const to = Math.min(buffer.length, from + perBin);
    let peak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let j = from; j < to; j += 2) {
        const v = data[j] < 0 ? -data[j] : data[j];
        if (v > peak) peak = v;
      }
    }
    out[i] = peak;
  }
  return out;
}
