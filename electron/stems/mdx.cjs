// MDX-Net stem separation, ported from Ultimate Vocal Remover's separate.py:
// same chunking, windowing and compensation, so these models behave here the
// way they do in UVR. Runs through onnxruntime-node in the Electron main process.
'use strict';

const fs = require('fs');
const path = require('path');
const { Stft } = require('./stft.cjs');

/**
 * onnxruntime ships a native binding and DLLs, which cannot run from inside
 * app.asar. Load the unpacked copy when the app is packaged.
 */
function loadOrt() {
  const inAsar = path.join(__dirname, '..', '..', 'node_modules', 'onnxruntime-node');
  const unpacked = inAsar.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  if (unpacked !== inAsar && fs.existsSync(unpacked)) return require(unpacked);
  return require('onnxruntime-node');
}

const ort = loadOrt();

/** UVR uses a fixed 1024-sample hop for every MDX-Net model. */
const HOP = 1024;
/** `overlap_mdx` from UVR's model data. */
const OVERLAP = 0.25;

/**
 * Per-model settings from UVR's model_data.json. `stem` is the stem the network
 * predicts; the other stem is the mix minus that prediction. The frequency and
 * frame counts come from the ONNX graph itself, since UVR ships several builds
 * under one name.
 */
const MODELS = {
  'uvr-mdx-net-inst_hq_5': {
    label: 'UVR-MDX-NET Inst HQ 5',
    nFft: 5120,
    compensate: 1.019,
    stem: 'Instrumental',
  },
  'uvr_mdxnet_kara_2': {
    label: 'UVR-MDX-NET Karaoke 2',
    nFft: 5120,
    compensate: 1.065,
    stem: 'Instrumental',
  },
  'uvr-mdx-net-inst_hq_3': {
    label: 'UVR-MDX-NET Inst HQ 3',
    nFft: 6144,
    compensate: 1.022,
    stem: 'Instrumental',
  },
  'uvr-mdx-net-voc_ft': {
    label: 'UVR-MDX-NET Voc FT',
    nFft: 7680,
    compensate: 1.021,
    stem: 'Vocals',
  },
  'kim_vocal_2': {
    label: 'Kim Vocal 2',
    nFft: 7680,
    compensate: 1.009,
    stem: 'Vocals',
  },
};

/** Models this build understands, in the order the dialog shows them. */
const SUPPORTED = ['uvr-mdx-net-inst_hq_5', 'uvr_mdxnet_kara_2', 'uvr-mdx-net-inst_hq_3', 'kim_vocal_2'];

function keyForFile(file) {
  return path
    .basename(String(file || ''))
    .replace(/\.(onnx|ckpt)$/i, '')
    .toLowerCase();
}

function paramsFor(file) {
  return MODELS[keyForFile(file)] || null;
}

const sessions = new Map();

async function loadModel(modelPath) {
  const params = paramsFor(modelPath);
  if (!params) {
    throw new Error(
      `This separator has no settings for “${path.basename(modelPath)}”. Use UVR-MDX-NET Inst HQ 5 or UVR-MDX-NET Karaoke 2.`,
    );
  }
  const cached = sessions.get(modelPath);
  if (cached) return { session: cached, params };

  if (!fs.existsSync(modelPath)) throw new Error(`Model not found: ${modelPath}`);
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
  });

  // The graph is the authority on the chunk shape: [1, 4, dim_f, dim_t].
  const shape = session.inputMetadata[0]?.shape;
  const dimF = Number(shape?.[2]);
  const dimT = Number(shape?.[3]);
  if (!Number.isFinite(dimF) || !Number.isFinite(dimT)) {
    throw new Error('This model does not declare a fixed input shape, so it cannot be used here.');
  }
  let nFft = params.nFft;
  if (nFft / 2 + 1 < dimF) nFft = 2 * (dimF + 1);

  const resolved = { ...params, nFft, dimF, dimT };
  const entry = { session, params: resolved };
  sessions.set(modelPath, entry);
  return entry;
}

/** np.hanning: symmetric Hann, with zeroes at both ends. */
function hannSymmetric(length) {
  const w = new Float64Array(length);
  if (length === 1) {
    w[0] = 1;
    return w;
  }
  for (let i = 0; i < length; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1));
  return w;
}

/**
 * Separate one stereo signal. Returns the predicted stem plus the residual,
 * both as { left, right } Float32Arrays with the input's length.
 */
async function separate({ left, right, modelPath, onProgress, isCancelled }) {
  const { session, params } = await loadModel(modelPath);
  const { dimF, dimT } = params;
  const stft = new Stft(params.nFft, HOP, dimF);
  const trim = params.nFft / 2;
  const chunkSize = HOP * (dimT - 1);
  const genSize = chunkSize - 2 * trim;
  const padLength = genSize + trim - (left.length % genSize);
  const total = trim + left.length + padLength;

  const mixL = new Float32Array(total);
  const mixR = new Float32Array(total);
  mixL.set(left, trim);
  mixR.set(right, trim);

  const step = Math.max(1, Math.floor((1 - OVERLAP) * chunkSize));
  const resultL = new Float32Array(total);
  const resultR = new Float32Array(total);
  const divider = new Float32Array(total);
  const plane = dimF * dimT;
  const input = new Float32Array(plane * 4);
  const chunkL = new Float32Array(chunkSize);
  const chunkR = new Float32Array(chunkSize);

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const chunkCount = Math.ceil((total - chunkSize) / step) + 1;

  for (let start = 0, index = 0; start < total; start += step, index++) {
    if (isCancelled && isCancelled()) throw Object.assign(new Error('Cancelled.'), { cancelled: true });
    const end = Math.min(start + chunkSize, total);
    const actual = end - start;

    chunkL.fill(0);
    chunkR.fill(0);
    chunkL.set(mixL.subarray(start, end));
    chunkR.set(mixR.subarray(start, end));

    const spec = stft.analyze(chunkL, chunkR);
    input.fill(0);
    for (let f = 0; f < dimT; f++) {
      const srcBase = f * dimF;
      for (let k = 3; k < dimF; k++) {
        const src = srcBase + k;
        const dst = k * dimT + f;
        input[dst] = spec.Lre[src];
        input[plane + dst] = spec.Lim[src];
        input[2 * plane + dst] = spec.Rre[src];
        input[3 * plane + dst] = spec.Rim[src];
      }
    }

    const feeds = { [inputName]: new ort.Tensor('float32', input, [1, 4, dimF, dimT]) };
    const output = await session.run(feeds);
    const data = output[outputName].data;

    const Lre = new Float64Array(plane);
    const Lim = new Float64Array(plane);
    const Rre = new Float64Array(plane);
    const Rim = new Float64Array(plane);
    for (let f = 0; f < dimT; f++) {
      const srcBase = f * dimF;
      for (let k = 0; k < dimF; k++) {
        const dst = k * dimT + f;
        const src = srcBase + k;
        Lre[src] = data[dst];
        Lim[src] = data[plane + dst];
        Rre[src] = data[2 * plane + dst];
        Rim[src] = data[3 * plane + dst];
      }
    }

    const wave = stft.synthesize(Lre, Lim, Rre, Rim, dimT);
    const window = hannSymmetric(actual);
    for (let t = 0; t < actual; t++) {
      const w = window[t];
      resultL[start + t] += wave.left[t] * w;
      resultR[start + t] += wave.right[t] * w;
      divider[start + t] += w;
    }

    if (onProgress) onProgress(Math.min(1, (index + 1) / chunkCount), index + 1, chunkCount);
  }

  const length = left.length;
  const stemL = new Float32Array(length);
  const stemR = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const weight = divider[trim + i];
    const gain = weight > 1e-6 ? 1 / weight : 0;
    stemL[i] = resultL[trim + i] * gain * params.compensate;
    stemR[i] = resultR[trim + i] * gain * params.compensate;
  }

  const otherL = new Float32Array(length);
  const otherR = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    otherL[i] = left[i] - stemL[i];
    otherR[i] = right[i] - stemR[i];
  }

  const predictedIsInstrumental = params.stem === 'Instrumental';
  return {
    stem: params.stem,
    instrumental: predictedIsInstrumental ? { left: stemL, right: stemR } : { left: otherL, right: otherR },
    vocals: predictedIsInstrumental ? { left: otherL, right: otherR } : { left: stemL, right: stemR },
  };
}

/** True when a 2-stem model file can be used by this build. */
function isSupportedModel(file) {
  return !!paramsFor(file);
}

function modelLabel(file) {
  const params = paramsFor(file);
  return params ? params.label : path.basename(String(file || ''));
}

module.exports = { separate, isSupportedModel, modelLabel, paramsFor, SUPPORTED };
