// STFT/ISTFT matching torch.stft / torch.istft as Ultimate Vocal Remover calls
// them: periodic Hann window, center=True (reflect padding), hop 1024. The two
// channels are packed into one complex FFT, which halves the work.
'use strict';

const { fft, ifft } = require('./fft.cjs');

function hannPeriodic(length) {
  const w = new Float64Array(length);
  for (let i = 0; i < length; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / length);
  return w;
}

/** numpy 'reflect': x[-1] = x[1], x[len] = x[len-2]. */
function reflectAt(data, index, length) {
  if (index < 0) return data[Math.min(length - 1, -index)];
  if (index >= length) return data[Math.max(0, 2 * length - 2 - index)];
  return data[index];
}

class Stft {
  constructor(nFft, hop, dimF) {
    this.n = nFft;
    this.hop = hop;
    this.dimF = Math.min(dimF, nFft / 2 + 1);
    this.window = hannPeriodic(nFft);
    this.bins = nFft / 2 + 1;
    this.pad = nFft / 2;
    this.frameRe = new Float64Array(nFft);
    this.frameIm = new Float64Array(nFft);
  }

  frameCount(length) {
    return 1 + Math.floor(length / this.hop);
  }

  /**
   * Complex spectra of both channels, cropped to dim_f bins.
   * Returns four Float64Arrays laid out frame-major: [frame * dimF + bin].
   */
  analyze(left, right) {
    const { n, hop, dimF, pad, window } = this;
    const frames = this.frameCount(left.length);
    const size = frames * dimF;
    const Lre = new Float64Array(size);
    const Lim = new Float64Array(size);
    const Rre = new Float64Array(size);
    const Rim = new Float64Array(size);
    const re = this.frameRe;
    const im = this.frameIm;

    for (let f = 0; f < frames; f++) {
      const start = f * hop - pad;
      for (let t = 0; t < n; t++) {
        const idx = start + t;
        const w = window[t];
        re[t] = reflectAt(left, idx, left.length) * w;
        im[t] = reflectAt(right, idx, right.length) * w;
      }
      fft(re, im, n);
      const base = f * dimF;
      for (let k = 0; k < dimF; k++) {
        const ar = re[k];
        const ai = im[k];
        // The spectrum is periodic, so bin 0 pairs with itself.
        const mirror = k === 0 ? 0 : n - k;
        const mr = re[mirror];
        const mi = im[mirror];
        Lre[base + k] = (ar + mr) / 2;
        Lim[base + k] = (ai - mi) / 2;
        Rre[base + k] = (ai + mi) / 2;
        Rim[base + k] = -(ar - mr) / 2;
      }
    }
    return { frames, Lre, Lim, Rre, Rim };
  }

  /** Inverse of analyze(); returns the two channels, (frames-1)*hop samples each. */
  synthesize(Lre, Lim, Rre, Rim, frames) {
    const { n, hop, dimF, window } = this;
    const outLength = Math.max(0, (frames - 1) * hop);
    const total = outLength + n;
    const left = new Float64Array(total);
    const right = new Float64Array(total);
    const weight = new Float64Array(total);
    const re = new Float64Array(n);
    const im = new Float64Array(n);

    for (let f = 0; f < frames; f++) {
      const base = f * dimF;
      re.fill(0);
      im.fill(0);
      // Z[k] = L[k] + i * R[k]. L and R are Hermitian, so the upper half of Z
      // comes from the conjugates, not from Z's own symmetry.
      for (let k = 0; k < dimF; k++) {
        const lr = Lre[base + k];
        const li = Lim[base + k];
        const rr = Rre[base + k];
        const ri = Rim[base + k];
        re[k] = lr - ri;
        im[k] = li + rr;
        if (k > 0 && n - k > k) {
          re[n - k] = lr + ri;
          im[n - k] = rr - li;
        }
      }
      ifft(re, im, n);

      const start = f * hop;
      for (let t = 0; t < n; t++) {
        const w = window[t];
        left[start + t] += re[t] * w;
        right[start + t] += im[t] * w;
        weight[start + t] += w * w;
      }
    }

    const outLeft = new Float32Array(outLength);
    const outRight = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const idx = i + n / 2;
      const w = weight[idx];
      const gain = w > 1e-11 ? 1 / w : 0;
      outLeft[i] = left[idx] * gain;
      outRight[i] = right[idx] * gain;
    }
    return { left: outLeft, right: outRight };
  }
}

module.exports = { Stft, hannPeriodic };
