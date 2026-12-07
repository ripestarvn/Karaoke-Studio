// Mixed-radix complex FFT (radices 2, 3, 5 inlined) used by the stem separator.
// The MDX-Net models in Ultimate Vocal Remover read 5120- and 7680-point spectra,
// so a power-of-two FFT is not enough; twiddles come from one shared table whose
// length is a multiple of every size we ask for.
'use strict';

/**
 * Twiddle table length: 2^11 * 3^2 * 5 = 92160, a multiple of every STFT size
 * these models use (5120, 6144, 7680) and of all their divisors.
 */
const TABLE = 92160;

const cosTable = new Float64Array(TABLE);
const sinTable = new Float64Array(TABLE);
for (let k = 0; k < TABLE; k++) {
  const angle = (-2 * Math.PI * k) / TABLE;
  cosTable[k] = Math.cos(angle);
  sinTable[k] = Math.sin(angle);
}

const COS_72 = 0.30901699437494745;
const SIN_72 = 0.9510565162951535;
const COS_144 = -0.809016994374948;
const SIN_144 = 0.5877852522924731;
const COS_120 = -0.5;
const SIN_120 = 0.8660254037844387;

function smallestFactor(n) {
  if (n % 2 === 0) return 2;
  if (n % 3 === 0) return 3;
  if (n % 5 === 0) return 5;
  for (let d = 7; d * d <= n; d += 2) {
    if (n % d === 0) return d;
  }
  return n;
}

/**
 * Recursive decimation-in-time core. The source is strided (each child reads
 * every p-th sample) while the destination is contiguous, so no permutation
 * pass is needed afterwards.
 */
function recurse(sre, sim, off, stride, n, dre, dim, doff, tableStep) {
  if (n === 1) {
    dre[doff] = sre[off];
    dim[doff] = sim[off];
    return;
  }
  const p = smallestFactor(n);
  const m = n / p;
  if (p === n && n > 7) {
    throw new Error(`Unsupported FFT length ${n}: no small factors.`);
  }
  for (let j = 0; j < p; j++) {
    recurse(sre, sim, off + j * stride, stride * p, m, dre, dim, doff + j * m, tableStep * p);
  }

  // Twiddle for size n, read from the shared table.
  const step = tableStep;

  for (let k = 0; k < m; k++) {
    // Gather the p sub-results and apply w_n^{j k}.
    let y0r = dre[doff + k];
    let y0i = dim[doff + k];
    let y1r = 0;
    let y1i = 0;
    let y2r = 0;
    let y2i = 0;
    let y3r = 0;
    let y3i = 0;
    let y4r = 0;
    let y4i = 0;
    if (p > 1) {
      const idx = (k * step) % TABLE;
      const c = cosTable[idx];
      const s = sinTable[idx];
      const vr = dre[doff + m + k];
      const vi = dim[doff + m + k];
      y1r = vr * c - vi * s;
      y1i = vr * s + vi * c;
    }
    if (p > 2) {
      const idx = (2 * k * step) % TABLE;
      const c = cosTable[idx];
      const s = sinTable[idx];
      const vr = dre[doff + 2 * m + k];
      const vi = dim[doff + 2 * m + k];
      y2r = vr * c - vi * s;
      y2i = vr * s + vi * c;
    }
    if (p > 3) {
      const idx = (3 * k * step) % TABLE;
      const c = cosTable[idx];
      const s = sinTable[idx];
      const vr = dre[doff + 3 * m + k];
      const vi = dim[doff + 3 * m + k];
      y3r = vr * c - vi * s;
      y3i = vr * s + vi * c;
    }
    if (p > 4) {
      const idx = (4 * k * step) % TABLE;
      const c = cosTable[idx];
      const s = sinTable[idx];
      const vr = dre[doff + 4 * m + k];
      const vi = dim[doff + 4 * m + k];
      y4r = vr * c - vi * s;
      y4i = vr * s + vi * c;
    }

    if (p === 2) {
      dre[doff + k] = y0r + y1r;
      dim[doff + k] = y0i + y1i;
      dre[doff + m + k] = y0r - y1r;
      dim[doff + m + k] = y0i - y1i;
    } else if (p === 3) {
      const ar = y1r + y2r;
      const ai = y1i + y2i;
      const br = y1r - y2r;
      const bi = y1i - y2i;
      dre[doff + k] = y0r + ar;
      dim[doff + k] = y0i + ai;
      const tr = y0r + COS_120 * ar;
      const ti = y0i + COS_120 * ai;
      // X1 = t - i * sin120 * b, X2 = t + i * sin120 * b
      dre[doff + m + k] = tr + SIN_120 * bi;
      dim[doff + m + k] = ti - SIN_120 * br;
      dre[doff + 2 * m + k] = tr - SIN_120 * bi;
      dim[doff + 2 * m + k] = ti + SIN_120 * br;
    } else if (p === 4) {
      const t0r = y0r + y2r;
      const t0i = y0i + y2i;
      const t1r = y0r - y2r;
      const t1i = y0i - y2i;
      const t2r = y1r + y3r;
      const t2i = y1i + y3i;
      const t3r = y1r - y3r;
      const t3i = y1i - y3i;
      dre[doff + k] = t0r + t2r;
      dim[doff + k] = t0i + t2i;
      dre[doff + 2 * m + k] = t0r - t2r;
      dim[doff + 2 * m + k] = t0i - t2i;
      // X1 = t1 - i t3, X3 = t1 + i t3
      dre[doff + m + k] = t1r + t3i;
      dim[doff + m + k] = t1i - t3r;
      dre[doff + 3 * m + k] = t1r - t3i;
      dim[doff + 3 * m + k] = t1i + t3r;
    } else if (p === 5) {
      const ar = y1r + y4r;
      const ai = y1i + y4i;
      const br = y1r - y4r;
      const bi = y1i - y4i;
      const cr = y2r + y3r;
      const ci = y2i + y3i;
      const dr = y2r - y3r;
      const di = y2i - y3i;
      dre[doff + k] = y0r + ar + cr;
      dim[doff + k] = y0i + ai + ci;
      const r1r = y0r + COS_72 * ar + COS_144 * cr;
      const r1i = y0i + COS_72 * ai + COS_144 * ci;
      const i1r = SIN_72 * br + SIN_144 * dr;
      const i1i = SIN_72 * bi + SIN_144 * di;
      dre[doff + m + k] = r1r + i1i;
      dim[doff + m + k] = r1i - i1r;
      const r2r = y0r + COS_144 * ar + COS_72 * cr;
      const r2i = y0i + COS_144 * ai + COS_72 * ci;
      const i2r = SIN_144 * br - SIN_72 * dr;
      const i2i = SIN_144 * bi - SIN_72 * di;
      dre[doff + 2 * m + k] = r2r + i2i;
      dim[doff + 2 * m + k] = r2i - i2r;
      dre[doff + 3 * m + k] = r2r - i2i;
      dim[doff + 3 * m + k] = r2i + i2r;
      dre[doff + 4 * m + k] = r1r - i1i;
      dim[doff + 4 * m + k] = r1i + i1r;
    } else {
      // Generic small-radix DFT: only reached by odd model lengths.
      const yRe = new Float64Array(p);
      const yIm = new Float64Array(p);
      yRe[0] = y0r;
      yIm[0] = y0i;
      for (let j = 1; j < p; j++) {
        const idx = (j * k * step) % TABLE;
        const c = cosTable[idx];
        const s = sinTable[idx];
        const vr = dre[doff + j * m + k];
        const vi = dim[doff + j * m + k];
        yRe[j] = vr * c - vi * s;
        yIm[j] = vr * s + vi * c;
      }
      const innerStep = TABLE / p;
      for (let l = 0; l < p; l++) {
        let sr = 0;
        let si = 0;
        for (let j = 0; j < p; j++) {
          const idx = (j * l * innerStep) % TABLE;
          const c = cosTable[idx];
          const s = sinTable[idx];
          sr += yRe[j] * c - yIm[j] * s;
          si += yRe[j] * s + yIm[j] * c;
        }
        dre[doff + l * m + k] = sr;
        dim[doff + l * m + k] = si;
      }
    }
  }
}

/**
 * Forward FFT of a strided complex sequence into `outRe`/`outIm`.
 * `length` must be a divisor of the shared table (2^i 3^j 5^k).
 */
function fftStrided(srcRe, srcIm, offset, stride, length, outRe, outIm) {
  const tableStep = TABLE / length;
  if (!Number.isInteger(tableStep)) {
    throw new Error(`Unsupported FFT length ${length}: not a divisor of ${TABLE}.`);
  }
  recurse(srcRe, srcIm, offset, stride, length, outRe, outIm, 0, tableStep);
}

/** In-place forward FFT for contiguous arrays (used by the inverse transform). */
function fft(re, im, length) {
  const outRe = new Float64Array(length);
  const outIm = new Float64Array(length);
  fftStrided(re, im, 0, 1, length, outRe, outIm);
  re.set(outRe.subarray(0, length));
  im.set(outIm.subarray(0, length));
}

/** In-place inverse FFT: conj -> forward -> conj / n. */
function ifft(re, im, length) {
  for (let i = 0; i < length; i++) im[i] = -im[i];
  fft(re, im, length);
  const scale = 1 / length;
  for (let i = 0; i < length; i++) {
    re[i] *= scale;
    im[i] = -im[i] * scale;
  }
}

module.exports = { fft, ifft, fftStrided, TABLE };
