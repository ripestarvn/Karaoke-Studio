// Electron shell: runs the same UI as the browser build, fully offline.
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const devUrl = process.env.VITE_DEV_SERVER;

/** ffmpeg-static ships the encoder next to node_modules; it lives outside app.asar when packaged. */
function ffmpegPath() {
  try {
    const resolved = require('ffmpeg-static');
    if (typeof resolved !== 'string') return null;
    const binary = resolved.replace('app.asar', 'app.asar.unpacked');
    return fs.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

/** Frame jobs keyed by id; one ffmpeg process encodes one video. */
const jobs = new Map();
let nextJobId = 1;

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (value && value.type === 'Buffer' && Array.isArray(value.data)) return Buffer.from(value.data);
  return null;
}

function removeTemp(file) {
  if (!file) return;
  try {
    fs.unlinkSync(file);
  } catch {
    /* already gone */
  }
}

/** Windows ships its General MIDI DLS soundfont next to the drivers. */
function soundfontPath() {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const candidates = [
    path.join(root, 'System32', 'drivers', 'gm.dls'),
    path.join(root, 'System32', 'gm.dls'),
  ];
  return candidates.find((file) => fs.existsSync(file)) || null;
}

/** The soundfont the user picked in an earlier session, if it still exists. */
const soundfontSettingsFile = () => path.join(app.getPath('userData'), 'soundfont.json');

function readSoundfontSettings() {
  try {
    return JSON.parse(fs.readFileSync(soundfontSettingsFile(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeSoundfontSettings(patch) {
  try {
    const next = { ...readSoundfontSettings(), ...patch };
    fs.mkdirSync(path.dirname(soundfontSettingsFile()), { recursive: true });
    fs.writeFileSync(soundfontSettingsFile(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* a lost setting only costs one file dialog */
  }
}

/** A saved custom bank when it is readable, else the Windows General MIDI bank. */
function activeSoundfont() {
  const saved = readSoundfontSettings().file;
  if (saved && fs.existsSync(saved)) return { file: saved, custom: true };
  const system = soundfontPath();
  return system ? { file: system, custom: false } : null;
}

ipcMain.handle('soundfont:load', () => {
  const active = activeSoundfont();
  if (!active) return { ok: false, error: 'No MIDI soundfont was found on this machine.' };
  try {
    return {
      ok: true,
      name: path.basename(active.file),
      path: active.file,
      custom: active.custom,
      data: fs.readFileSync(active.file),
    };
  } catch (e) {
    return { ok: false, error: `Cannot read ${active.file}: ${e.message}` };
  }
});

ipcMain.handle('soundfont:info', () => {
  const active = activeSoundfont();
  return active
    ? { ok: true, name: path.basename(active.file), path: active.file, custom: active.custom }
    : { ok: false, name: '' };
});

ipcMain.handle('soundfont:choose', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Select a MIDI soundfont',
    properties: ['openFile'],
    filters: [{ name: 'Soundfont', extensions: ['sf2', 'dls'] }],
  });
  if (canceled || !filePaths[0]) return { ok: false, canceled: true };
  const file = filePaths[0];
  try {
    const stat = fs.statSync(file);
    if (stat.size > 512 * 1024 * 1024) {
      return { ok: false, error: 'That soundfont is larger than 512 MB.' };
    }
    const data = fs.readFileSync(file);
    const head = data.toString('latin1', 0, 12);
    if (!(head.startsWith('RIFF') && (head.includes('sfbk') || head.includes('DLS ')))) {
      return { ok: false, error: 'That file is not a SoundFont 2 or DLS bank.' };
    }
    writeSoundfontSettings({ file });
    return { ok: true, name: path.basename(file), path: file, custom: true, data };
  } catch (e) {
    return { ok: false, error: `Cannot read that soundfont: ${e.message}` };
  }
});

ipcMain.handle('soundfont:reset', () => {
  writeSoundfontSettings({ file: '' });
  const system = soundfontPath();
  if (!system) return { ok: false, error: 'The Windows MIDI soundfont (gm.dls) was not found on this machine.' };
  try {
    return { ok: true, name: path.basename(system), path: system, custom: false, data: fs.readFileSync(system) };
  } catch (e) {
    return { ok: false, error: `Cannot read ${system}: ${e.message}` };
  }
});

/* ---------------------------------------------------------------- fonts */

let installedFonts = null;

ipcMain.handle('fonts:list', () => {
  try {
    if (!installedFonts) installedFonts = require('./fonts.cjs').listInstalledFonts();
    return { ok: true, fonts: installedFonts };
  } catch (e) {
    return { ok: false, fonts: [], error: e.message };
  }
});

/* --------------------------------------------------------------- YouTube */

/**
 * YouTube's player refuses pages without a real HTTP(S) origin. The renderer
 * loads from file:// (origin "null"), so the preview is wrapped in one small
 * loopback page: that page sends a Referer and can pass a matching ?origin=
 * parameter, which is what the player checks (errors 153 and 152 otherwise).
 */
let embedHostPromise = null;

function embedHost() {
  if (embedHostPromise) return embedHostPromise;
  embedHostPromise = new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const host = `http://${req.headers.host || ''}`;
      const match = /^\/youtube\/([A-Za-z0-9_-]{11})$/.exec(String(req.url || '').split('?')[0]);
      if (req.method !== 'GET' || !match || !/^127\.0\.0\.1:/.test(req.headers.host || '')) {
        res.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
        res.end('Not found');
        return;
      }
      const id = match[1];
      const src = `https://www.youtube.com/embed/${id}?rel=0&origin=${encodeURIComponent(host)}`;
      const html = `<!doctype html><html><head><meta charset="utf-8">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;height:100%;background:#000}iframe{border:0;display:block;width:100%;height:100%}</style>
</head><body><iframe src="${src}" title="YouTube preview"
allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen
referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-src https://www.youtube.com https://www.youtube-nocookie.com",
      });
      res.end(html);
    });
    server.once('error', (err) => {
      embedHostPromise = null;
      reject(err);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ origin: `http://127.0.0.1:${port}` });
    });
  });
  return embedHostPromise;
}

ipcMain.handle('embed:origin', async () => {
  try {
    const { origin } = await embedHost();
    return { ok: true, origin };
  } catch (e) {
    return { ok: false, error: `Cannot start the preview server: ${e.message}` };
  }
});

/** Find an executable on PATH (Windows resolves PATHEXT, since spawn needs the real file). */
function findExecutable(name) {
  const dirs = String(process.env.PATH || '').split(path.delimiter);
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

const ytdlpSettingsFile = () => path.join(app.getPath('userData'), 'ytdlp.json');

function readYtdlpSettings() {
  try {
    return JSON.parse(fs.readFileSync(ytdlpSettingsFile(), 'utf8')) || {};
  } catch {
    return {};
  }
}

/**
 * yt-dlp wants ffmpeg, and some of its post processors also look for ffprobe
 * beside it. A normal ffmpeg install ships both; ffmpeg-static only has ffmpeg.
 */
function ffmpegLocation() {
  const onPath = findExecutable('ffmpeg');
  if (onPath) {
    const probe = path.join(path.dirname(onPath), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    if (fs.existsSync(probe)) return path.dirname(onPath);
  }
  return ffmpegPath() || onPath || '';
}

function writeYtdlpSettings(patch) {
  try {
    const next = { ...readYtdlpSettings(), ...patch };
    fs.mkdirSync(path.dirname(ytdlpSettingsFile()), { recursive: true });
    fs.writeFileSync(ytdlpSettingsFile(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* a missing settings file only costs the remembered path */
  }
}

/**
 * Locate yt-dlp. Users install it with pip (Scripts\yt-dlp.exe), with the
 * standalone .exe on PATH, or point at it once in the browse dialog.
 */
function detectYtdlp() {
  const saved = readYtdlpSettings().ytdlp;
  if (saved && fs.existsSync(saved)) return saved;
  const onPath = findExecutable('yt-dlp');
  if (onPath) return onPath;
  const home = process.env.USERPROFILE || os.homedir();
  const roots = [
    path.join(home, 'AppData', 'Local', 'Programs', 'Python'),
    path.join(home, 'AppData', 'Roaming', 'Python'),
    'C:\\Python313',
    'C:\\Python312',
    'C:\\Python311',
    'C:\\Python310',
  ];
  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      const dirs = [root];
      for (const entry of fs.readdirSync(root)) dirs.push(path.join(root, entry));
      for (const dir of dirs) {
        for (const candidate of [path.join(dir, 'Scripts', 'yt-dlp.exe'), path.join(dir, 'yt-dlp.exe')]) {
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    } catch {
      /* unreadable folder */
    }
  }
  return null;
}

const stripAnsi = (text) => String(text || '').replace(/\x1b\[[0-9;]*m/g, '');

/** yt-dlp prints warnings on stderr; the actionable part is the last ERROR line. */
function ytdlpError(text) {
  const lines = stripAnsi(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const error = [...lines].reverse().find((line) => /ERROR:/i.test(line));
  return (error || lines[lines.length - 1] || 'yt-dlp failed.').replace(/^ERROR:\s*/i, '');
}

function runYtdlp(args) {
  return new Promise((resolve) => {
    const binary = detectYtdlp();
    if (!binary) {
      resolve({ code: -1, stdout: '', stderr: 'yt-dlp was not found on this computer.' });
      return;
    }
    const proc = spawn(binary, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-16000);
    });
    proc.on('error', (err) => resolve({ code: -1, stdout, stderr: String(err.message) }));
    proc.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

ipcMain.handle('ytdlp:probe', () => {
  const binary = detectYtdlp();
  return {
    available: !!binary,
    binary: binary || '',
    ffmpeg: ffmpegLocation(),
    downloads: app.getPath('downloads'),
  };
});

ipcMain.handle('ytdlp:choose', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Select yt-dlp.exe',
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'yt-dlp', extensions: ['exe'] }] : [],
  });
  if (canceled || !filePaths[0]) return { ok: false, canceled: true };
  writeYtdlpSettings({ ytdlp: filePaths[0] });
  return { ok: true, binary: filePaths[0] };
});

ipcMain.handle('ytdlp:search', async (_event, opts) => {
  const text = String(opts?.query || '').trim();
  if (!text) return { ok: false, error: 'Type a search or paste a YouTube link.' };
  if (!detectYtdlp()) return { ok: false, error: 'yt-dlp was not found on this computer.' };
  const count = Math.max(1, Math.min(40, Number(opts?.count) || 15));
  const target = /^https?:\/\//i.test(text) ? text : `ytsearch${count}:${text}`;
  const result = await runYtdlp([
    '--ignore-config',
    '--no-warnings',
    '--flat-playlist',
    '--skip-download',
    '--socket-timeout',
    '20',
    '--dump-json',
    target,
  ]);
  if (result.code !== 0) return { ok: false, error: ytdlpError(result.stderr) };
  const items = [];
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try {
      const entry = JSON.parse(line);
      const id = String(entry.id || '');
      if (id.length !== 11) continue;
      items.push({
        id,
        title: String(entry.title || id),
        channel: String(entry.channel || entry.uploader || ''),
        duration: Number(entry.duration) || 0,
        views: Number(entry.view_count) || 0,
        thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      });
    } catch {
      /* a non-JSON banner line */
    }
  }
  if (!items.length) return { ok: false, error: 'No results. Check the link or try another search.' };
  return { ok: true, items };
});

const downloads = new Map();
let nextDownloadId = 1;

ipcMain.handle('ytdlp:download', async (event, opts) => {
  const binary = detectYtdlp();
  if (!binary) return { ok: false, error: 'yt-dlp was not found on this computer.' };
  const url = String(opts?.url || '');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Open a YouTube video first.' };
  const mode = opts?.mode === 'video' ? 'video' : 'audio';
  const format = String(opts?.format || (mode === 'video' ? 'mp4' : 'mp3'))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const height = Math.max(144, Math.min(2160, Number(opts?.height) || 1080));
  const ffmpeg = ffmpegLocation();
  if (!ffmpeg) return { ok: false, error: 'ffmpeg is needed to convert downloads and was not found.' };

  const dir = app.getPath('downloads');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* already there */
  }
  const token = `karaoke-${Date.now().toString(36)}`;
  const listFile = path.join(os.tmpdir(), `${token}.txt`);
  const args = [
    '--ignore-config',
    '--no-warnings',
    '--newline',
    '--no-playlist',
    '--windows-filenames',
    '--ffmpeg-location',
    ffmpeg,
    '-o',
    path.join(dir, `${token} %(title).120s.%(ext)s`),
    '--print-to-file',
    'after_move:filepath',
    listFile,
  ];
  if (mode === 'audio') {
    args.push('-f', 'bestaudio/best', '-x', '--audio-format', format);
    if (['mp3', 'm4a', 'ogg', 'opus'].includes(format)) args.push('--audio-quality', '0');
  } else {
    args.push('-f', `bv*[height<=${height}]+ba/b[height<=${height}]/bv*+ba/b`);
    args.push('--merge-output-format', format === 'webm' ? 'webm' : format === 'mkv' ? 'mkv' : 'mp4');
  }
  args.push(url);

  const jobId = String(nextDownloadId++);
  const job = { proc: null, canceled: false, sender: event.sender };
  downloads.set(jobId, job);
  const proc = spawn(binary, args, { windowsHide: true });
  job.proc = proc;

  let stdout = '';
  let stderr = '';
  const send = (percent, status) => {
    if (!job.sender.isDestroyed()) job.sender.send('ytdlp:progress', { jobId, percent, status });
  };
  const handle = (line) => {
    const text = stripAnsi(line).trim();
    if (!text) return;
    const match = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(text);
    if (match) {
      send(Math.round(Number(match[1])), 'Downloading…');
      return;
    }
    if (/\[(?:ExtractAudio|Merger|VideoConvertor|Metadata|FixupM3u8)\]/.test(text)) {
      send(-1, 'Converting…');
    }
  };
  const drain = (chunk, whole) => {
    const parts = (whole + chunk.toString()).split(/\r?\n|\r/);
    const tail = parts.pop() || '';
    if (tail.length < 4000) for (const line of parts) handle(line);
    return tail;
  };
  let outTail = '';
  let errTail = '';
  proc.stdout.on('data', (chunk) => {
    outTail = drain(chunk, outTail);
    stdout += chunk.toString();
  });
  proc.stderr.on('data', (chunk) => {
    errTail = drain(chunk, errTail);
    stderr = (stderr + chunk.toString()).slice(-16000);
  });

  const finish = (code) => {
    if (outTail) handle(outTail);
    if (errTail) handle(errTail);
    downloads.delete(jobId);
    let file = '';
    try {
      if (fs.existsSync(listFile)) {
        const lines = fs.readFileSync(listFile, 'utf8')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        file = lines[lines.length - 1] || '';
        fs.unlinkSync(listFile);
      }
    } catch {
      /* fall back to scanning the folder */
    }
    if (job.canceled) {
      try {
        for (const name of fs.readdirSync(dir)) {
          if (name.startsWith(`${token} `)) fs.unlinkSync(path.join(dir, name));
        }
      } catch {
        /* nothing to clean */
      }
    } else if (!file || !fs.existsSync(file)) {
      try {
        file =
          fs
            .readdirSync(dir)
            .map((name) => path.join(dir, name))
            .find((name) => path.basename(name).startsWith(`${token} `) && !/\.part$/.test(name)) || '';
      } catch {
        /* keep empty */
      }
    }
    const ok = code === 0 && !job.canceled && !!file;
    if (!job.sender.isDestroyed()) {
      job.sender.send('ytdlp:done',
        ok
          ? { jobId, ok: true, path: file, name: path.basename(file) }
          : {
              jobId,
              ok: false,
              error: job.canceled ? 'Download cancelled.' : ytdlpError(stderr) || 'Download failed.',
            },
      );
    }
  };
  proc.on('error', (err) => {
    stderr += String(err.message);
    finish(-1);
  });
  proc.on('close', (code) => finish(code ?? -1));
  return { ok: true, jobId };
});

ipcMain.handle('ytdlp:cancel', (_event, jobId) => {
  const job = downloads.get(String(jobId));
  if (!job || !job.proc) return { ok: false };
  job.canceled = true;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(job.proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      job.proc.kill('SIGKILL');
    }
  } catch {
    /* already exited */
  }
  return { ok: true };
});

/** Read a downloaded file back into the editor as base64 (it never leaves this machine). */
ipcMain.handle('ytdlp:read', async (_event, file) => {
  const target = String(file || '');
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'That file is no longer on disk.' };
  try {
    const stat = fs.statSync(target);
    if (stat.size > 512 * 1024 * 1024) return { ok: false, error: 'That file is too large to load into the editor.' };
    const ext = path.extname(target).slice(1).toLowerCase();
    const mime =
      {
        mp3: 'audio/mpeg',
        m4a: 'audio/mp4',
        wav: 'audio/wav',
        ogg: 'audio/ogg',
        opus: 'audio/ogg',
        flac: 'audio/flac',
        mp4: 'video/mp4',
        webm: 'video/webm',
        mkv: 'video/x-matroska',
        avi: 'video/x-msvideo',
      }[ext] || 'application/octet-stream';
    return { ok: true, name: path.basename(target), mime, data: fs.readFileSync(target).toString('base64') };
  } catch (e) {
    return { ok: false, error: `Cannot read that file: ${e.message}` };
  }
});

ipcMain.handle('ytdlp:reveal', async (_event, file) => {
  try {
    if (file && fs.existsSync(file)) shell.showItemInFolder(file);
    else shell.openPath(app.getPath('downloads'));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

/* --------------------------------------------------------------- stems */

/**
 * Stem separation with the MDX-Net models that ship with Ultimate Vocal
 * Remover. The models stay where the user installed them; nothing is bundled.
 */
const stemSettingsFile = () => path.join(app.getPath('userData'), 'stems.json');

function readStemSettings() {
  try {
    return JSON.parse(fs.readFileSync(stemSettingsFile(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeStemSettings(patch) {
  try {
    const next = { ...readStemSettings(), ...patch };
    fs.mkdirSync(path.dirname(stemSettingsFile()), { recursive: true });
    fs.writeFileSync(stemSettingsFile(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* a lost setting only costs one file dialog */
  }
}

function localAppRoots() {
  const local = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || os.homedir(), 'AppData', 'Local');
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    { root: local, prefix: ['Programs'] },
    { root: programFiles, prefix: [] },
    { root: programFilesX86, prefix: [] },
  ];
}

/** UVR 5 and UVR 6 install folders, default locations on Windows. */
function uvrInstallDirs() {
  const names = ['Ultimate Vocal Remover 6', 'Ultimate Vocal Remover'];
  const dirs = [];
  for (const { root, prefix } of localAppRoots()) {
    for (const name of names) dirs.push(path.join(root, ...prefix, name));
  }
  return dirs;
}

function stemModelDirs() {
  return uvrInstallDirs().map((dir) => path.join(dir, 'models', 'MDX_Net_Models'));
}

/** UVR 6's command line tool, next to UVR.exe. Empty when UVR 6 is not installed. */
function findUvrCli() {
  const saved = readStemSettings().uvrCli;
  if (saved && fs.existsSync(saved)) return saved;
  for (const dir of uvrInstallDirs()) {
    const cli = path.join(dir, 'UVR_CLI.exe');
    if (fs.existsSync(cli)) return cli;
  }
  return '';
}

/** Run UVR_CLI.exe and collect its output. */
function runCli(cli, args, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let proc;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    };
    try {
      proc = spawn(cli, args, { windowsHide: true });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: e.message });
      return;
    }
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        /* already gone */
      }
      finish(-1);
    }, timeoutMs);
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      stderr = err.message;
      finish(-1);
    });
    proc.on('close', (code) => finish(code ?? -1));
  });
}

/** Read the model list that `UVR_CLI list-models` prints, grouped by architecture. */
function parseCliModels(text) {
  const models = [];
  const methods = { 'VR Arc': 'vr', 'MDX-Net': 'mdx', Demucs: 'demucs' };
  let method = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^(.+?)\s*\(\d+\)\s*:$/);
    if (head) {
      method = methods[head[1].trim()] || '';
      continue;
    }
    if (!method) continue;
    if (/\[needs setup\]/i.test(line)) continue;
    const name = line.replace(/\s*\[known\]\s*$/i, '').trim();
    if (name) models.push({ method, name });
  }
  return models;
}

/** Ask UVR 6 which models it can run. */
async function probeUvr6() {
  const cli = findUvrCli();
  if (!cli) return { cli: '', models: [], error: '' };
  const result = await runCli(cli, ['list-models']);
  if (result.code !== 0) {
    return { cli, models: [], error: (result.stderr || result.stdout).trim().slice(0, 400) || 'UVR_CLI.exe did not list its models.' };
  }
  return { cli, models: parseCliModels(result.stdout), error: '' };
}

function stemModule() {
  try {
    return require('./stems/mdx.cjs');
  } catch (e) {
    return { error: `Stem separation is unavailable in this build: ${e.message}` };
  }
}

/** Every .onnx model this build can run, from UVR's model folders. */
function findStemModels() {
  const stems = stemModule();
  const models = [];
  const dirs = [];
  for (const dir of stemModelDirs()) {
    try {
      if (!fs.existsSync(dir)) continue;
      dirs.push(dir);
      for (const name of fs.readdirSync(dir)) {
        if (!/\.onnx$/i.test(name)) continue;
        const file = path.join(dir, name);
        if (!stems.isSupportedModel || !stems.isSupportedModel(file)) continue;
        models.push({ file, name: stems.modelLabel(file) });
      }
    } catch {
      /* unreadable folder */
    }
  }
  models.sort((a, b) => a.name.localeCompare(b.name));
  const saved = readStemSettings().customModel;
  if (saved && fs.existsSync(saved) && !models.some((m) => m.file === saved) && stems.isSupportedModel?.(saved)) {
    models.push({ file: saved, name: stems.modelLabel(saved) });
  }
  return { models, dirs, error: stems.error || '', ffmpeg: ffmpegPath() };
}

ipcMain.handle('stems:probe', async () => {
  const { models, dirs, error, ffmpeg } = findStemModels();
  const uvr6 = await probeUvr6();
  return { ok: !error, models, dirs, error, ffmpeg: !!ffmpeg, uvr6 };
});

ipcMain.handle('stems:choose-cli', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Select UVR 6 command line (UVR_CLI.exe)',
    properties: ['openFile'],
    filters: [{ name: 'UVR 6 command line', extensions: ['exe'] }],
  });
  if (canceled || !filePaths[0]) return { ok: false, canceled: true };
  writeStemSettings({ uvrCli: filePaths[0] });
  const uvr6 = await probeUvr6();
  if (!uvr6.models.length) {
    return { ok: false, cli: filePaths[0], uvr6, error: uvr6.error || 'That file did not list any UVR 6 models.' };
  }
  return { ok: true, cli: filePaths[0], uvr6 };
});

ipcMain.handle('stems:choose', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Select an MDX-Net model (.onnx)',
    properties: ['openFile'],
    filters: [{ name: 'MDX-Net model', extensions: ['onnx'] }],
  });
  if (canceled || !filePaths[0]) return { ok: false, canceled: true };
  const stems = stemModule();
  if (stems.error) return { ok: false, error: stems.error };
  if (!stems.isSupportedModel(filePaths[0])) {
    return { ok: false, error: 'This build has settings for UVR-MDX-NET Inst HQ 5 and UVR-MDX-NET Karaoke 2 only.' };
  }
  writeStemSettings({ customModel: filePaths[0] });
  return { ok: true, models: findStemModels().models, file: filePaths[0] };
});

const stemJobs = new Map();
let nextStemJobId = 1;

/** Decode any audio to 44.1 kHz stereo float samples with ffmpeg. */
function decodeAudioFile(binary, file) {
  return new Promise((resolve, reject) => {
    const proc = spawn(binary, ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', '44100', 'pipe:1'], {
      windowsHide: true,
    });
    const chunks = [];
    let stderr = '';
    proc.stdout.on('data', (chunk) => chunks.push(chunk));
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    proc.on('error', (error) => reject(new Error(error.message)));
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}.`));
        return;
      }
      const raw = Buffer.concat(chunks);
      const all = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
      const frames = Math.floor(all.length / 2);
      const left = new Float32Array(frames);
      const right = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        left[i] = all[2 * i];
        right[i] = all[2 * i + 1];
      }
      resolve({ left, right });
    });
  });
}

/** Encode a stem to MP3 next to the other downloads. */
function encodeStem(binary, stem, outFile) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      binary,
      ['-y', '-v', 'error', '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '320k', outFile],
      { windowsHide: true },
    );
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    proc.on('error', (error) => reject(new Error(error.message)));
    proc.on('close', (code) => {
      if (code === 0) resolve(outFile);
      else reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}.`));
    });
    const frames = stem.left.length;
    const buffer = Buffer.alloc(frames * 8);
    const view = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
    for (let i = 0; i < frames; i++) {
      view[2 * i] = stem.left[i];
      view[2 * i + 1] = stem.right[i];
    }
    proc.stdin.on('error', () => {
      /* reported through the exit code */
    });
    proc.stdin.end(buffer);
  });
}

ipcMain.handle('stems:start', async (event, opts) => {
  const stems = stemModule();
  if (stems.error) return { ok: false, error: stems.error };
  const binary = ffmpegPath();
  if (!binary) return { ok: false, error: 'This build has no ffmpeg binary.' };
  const modelFile = String(opts?.modelFile || '');
  const uvr = opts?.uvr && opts.uvr.model ? { method: String(opts.uvr.method || 'mdx'), model: String(opts.uvr.model) } : null;
  if (uvr) {
    const cli = findUvrCli();
    if (!cli || !fs.existsSync(cli)) return { ok: false, error: 'UVR 6 command line (UVR_CLI.exe) was not found.' };
  } else {
    if (!modelFile || !fs.existsSync(modelFile)) return { ok: false, error: 'Pick a separator model first.' };
    if (!stems.isSupportedModel(modelFile)) return { ok: false, error: 'That model is not supported by this build.' };
  }

  const dataUrl = String(opts?.audio || '');
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return { ok: false, error: 'Load an audio track first.' };
  const inputName = String(opts?.name || 'audio.mp3');
  const ext = (path.extname(inputName) || '.mp3').replace(/[^.a-z0-9]/gi, '');
  const token = `karaoke-stems-${Date.now().toString(36)}`;
  const tempFile = path.join(os.tmpdir(), `${token}${ext}`);
  try {
    fs.writeFileSync(tempFile, Buffer.from(dataUrl.slice(comma + 1), 'base64'));
  } catch (e) {
    return { ok: false, error: `Cannot read that audio: ${e.message}` };
  }

  const jobId = String(nextStemJobId++);
  const job = { canceled: false };
  stemJobs.set(jobId, job);
  const send = (channel, payload) => {
    if (!event.sender.isDestroyed()) event.sender.send(channel, payload);
  };

  let outDir = '';
  void (async () => {
    try {
      if (uvr) {
        const cli = findUvrCli();
        if (!cli || !fs.existsSync(cli)) throw new Error('UVR 6 command line (UVR_CLI.exe) was not found.');
        outDir = path.join(os.tmpdir(), `${token}-out`);
        fs.mkdirSync(outDir, { recursive: true });
        const label = `UVR 6 · ${uvr.model}`;
        const args = [
          'separate', '--method', uvr.method, '--model', uvr.model,
          '--defaults', '--format', 'MP3', '--set', 'mp3_bit_set=320k',
          '--output', outDir, tempFile,
        ];
        send('stems:progress', { jobId, percent: 5, stage: `Separating with ${label}…` });
        await new Promise((resolve, reject) => {
          const proc = spawn(cli, args, { windowsHide: true });
          job.proc = proc;
          let percent = 8;
          let stderr = '';
          let pending = '';
          const onLine = (line) => {
            const text = line.trim();
            if (!text) return;
            const m = text.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
            if (m) percent = Math.min(92, Math.max(percent, Math.round(Number(m[1]) * 0.85) + 5));
            else if (percent < 88) percent += 1;
            send('stems:progress', { jobId, percent, stage: `${label}: ${text.slice(0, 90)}` });
          };
          proc.stdout.on('data', (chunk) => {
            pending += chunk.toString();
            const lines = pending.split(/\r?\n/);
            pending = lines.pop() || '';
            lines.forEach(onLine);
          });
          proc.stderr.on('data', (chunk) => {
            stderr = (stderr + chunk.toString()).slice(-4000);
          });
          proc.on('error', (err) => {
            job.proc = null;
            reject(new Error(err.message));
          });
          proc.on('close', (code) => {
            job.proc = null;
            if (job.canceled) {
              reject(Object.assign(new Error('Cancelled.'), { cancelled: true }));
              return;
            }
            if (code === 0) resolve();
            else reject(new Error(stderr.trim() || `UVR_CLI exited with code ${code}.`));
          });
        });

        send('stems:progress', { jobId, percent: 97, stage: 'Saving stems…' });
        const dir = app.getPath('downloads');
        fs.mkdirSync(dir, { recursive: true });
        const base = path.basename(inputName, path.extname(inputName)).replace(/[\\/:*?"<>|]+/g, '-');
        const produced = fs.readdirSync(outDir);
        const files = [];
        for (const target of [
          { stem: 'instrumental', label: 'Instrumental' },
          { stem: 'vocals', label: 'Vocals' },
        ]) {
          const match = produced.find((n) => new RegExp(`\\(${target.label}\\)\\.mp3$`, 'i').test(n));
          if (!match) continue;
          const file = path.join(dir, `${token} ${base} (${target.label}).mp3`);
          fs.copyFileSync(path.join(outDir, match), file);
          files.push({
            stem: target.stem,
            name: path.basename(file),
            path: file,
            mime: 'audio/mpeg',
            data: fs.readFileSync(file).toString('base64'),
          });
        }
        if (!files.length) throw new Error('UVR_CLI finished but no MP3 stems were found.');
        send('stems:done', { jobId, ok: true, model: label, files });
        return;
      }

      send('stems:progress', { jobId, percent: 2, stage: 'Reading audio…' });
      const audio = await decodeAudioFile(binary, tempFile);
      if (!audio.left.length) throw new Error('That file has no audio at 44.1 kHz.');

      send('stems:progress', { jobId, percent: 5, stage: `Separating with ${stems.modelLabel(modelFile)}…` });
      const result = await stems.separate({
        left: audio.left,
        right: audio.right,
        modelPath: modelFile,
        isCancelled: () => job.canceled,
        onProgress: (fraction) =>
          send('stems:progress', {
            jobId,
            percent: 5 + Math.round(fraction * 90),
            stage: `Separating with ${stems.modelLabel(modelFile)}…`,
          }),
      });

      send('stems:progress', { jobId, percent: 97, stage: 'Saving stems…' });
      const dir = app.getPath('downloads');
      fs.mkdirSync(dir, { recursive: true });
      const base = path.basename(inputName, path.extname(inputName)).replace(/[\\/:*?"<>|]+/g, '-');
      const targets = [
        { stem: 'instrumental', label: 'Instrumental', audio: result.instrumental },
        { stem: 'vocals', label: 'Vocals', audio: result.vocals },
      ];
      const files = [];
      for (const target of targets) {
        const file = path.join(dir, `${token} ${base} (${target.label}).mp3`);
        await encodeStem(binary, target.audio, file);
        files.push({
          stem: target.stem,
          name: path.basename(file),
          path: file,
          mime: 'audio/mpeg',
          data: fs.readFileSync(file).toString('base64'),
        });
      }
      send('stems:done', { jobId, ok: true, model: stems.modelLabel(modelFile), files });
    } catch (error) {
      send('stems:done', {
        jobId,
        ok: false,
        canceled: !!(error && error.cancelled),
        error: job.canceled ? 'Separation cancelled.' : error.message || 'Separation failed.',
      });
    } finally {
      stemJobs.delete(jobId);
      removeTemp(tempFile);
      if (outDir) {
        try {
          fs.rmSync(outDir, { recursive: true, force: true });
        } catch {
          /* already gone */
        }
      }
    }
  })();

  return { ok: true, jobId };
});

ipcMain.handle('stems:cancel', (_event, jobId) => {
  const job = stemJobs.get(String(jobId));
  if (job) {
    job.canceled = true;
    try {
      job.proc?.kill();
    } catch {
      /* already gone */
    }
  }
  return { ok: !!job };
});

ipcMain.handle('render:probe', () => {
  const binary = ffmpegPath();
  return binary ? { available: true, binary } : { available: false, reason: 'ffmpeg binary missing' };
});

ipcMain.handle('render:start', async (event, opts) => {
  const binary = ffmpegPath();
  if (!binary) return { ok: false, error: 'This build has no ffmpeg binary.' };

  const width = Math.max(16, Math.round(Number(opts?.width) || 1920));
  const height = Math.max(16, Math.round(Number(opts?.height) || 1080));
  const fps = Math.max(1, Math.min(120, Math.round(Number(opts?.fps) || 30)));
  const suggested = String(opts?.suggestedName || 'karaoke').replace(/[\\/:*?"<>|]+/g, '-');

  const FORMATS = {
    mp4: { name: 'MP4 video', ext: 'mp4' },
    mov: { name: 'QuickTime movie', ext: 'mov' },
    mkv: { name: 'Matroska video', ext: 'mkv' },
    webm: { name: 'WebM video', ext: 'webm' },
  };
  const formatKey = Object.prototype.hasOwnProperty.call(FORMATS, String(opts?.format || '').toLowerCase())
    ? String(opts.format).toLowerCase()
    : 'mp4';
  const format = FORMATS[formatKey];

  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Save karaoke video',
    defaultPath: path.join(app.getPath('videos'), `${suggested}.${format.ext}`),
    filters: [{ name: format.name, extensions: [format.ext] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };

  const id = String(nextJobId++);
  const audioFile = opts?.audio
    ? path.join(os.tmpdir(), `karaoke-audio-${Date.now()}-${id}.${String(opts.audioExt || 'bin').replace(/[^a-z0-9]/gi, '')}`)
    : null;
  if (audioFile) {
    try {
      fs.writeFileSync(audioFile, Buffer.from(String(opts.audio), 'base64'));
    } catch (e) {
      return { ok: false, error: `Cannot write audio: ${e.message}` };
    }
  }

  // Frames arrive as raw RGBA: the renderer only has to read pixels, and ffmpeg
  // does the colour conversion on its own thread.
  const args = [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pixel_format',
    'rgba',
    '-video_size',
    `${width}x${height}`,
    '-framerate',
    String(fps),
    '-i',
    'pipe:0',
  ];
  const frameBytes = width * height * 4;
  if (audioFile) args.push('-i', audioFile);
  if (formatKey === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-pix_fmt', 'yuv420p');
    if (audioFile) args.push('-c:a', 'libopus', '-b:a', '192k', '-shortest');
  } else {
    args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p');
    if (audioFile) args.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
    if (formatKey !== 'mkv') args.push('-movflags', '+faststart');
  }
  args.push(filePath);

  const proc = spawn(binary, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  const job = { proc, filePath, audioFile, frameBytes, stderr: '', canceled: false };
  jobs.set(id, job);

  proc.stderr.on('data', (chunk) => {
    job.stderr = (job.stderr + chunk.toString()).slice(-4000);
  });
  job.exited = new Promise((resolve) => {
    proc.on('close', (code) => resolve(code ?? -1));
    proc.on('error', (err) => {
      job.stderr += String(err.message);
      resolve(-1);
    });
  });
  proc.stdin.on('error', () => {
    /* reported through the exit code and stderr */
  });

  return { ok: true, jobId: id };
});

ipcMain.handle('render:frame', async (_event, jobId, frame) => {
  const job = jobs.get(String(jobId));
  if (!job) return { ok: false, error: 'Render job is gone.' };
  const buffer = toBuffer(frame);
  if (!buffer) return { ok: false, error: 'Frame was not a pixel buffer.' };
  if (buffer.length !== job.frameBytes) return { ok: false, error: 'Frame has the wrong size.' };
  if (job.proc.exitCode !== null) return { ok: false, error: job.stderr || 'ffmpeg stopped.' };
  // Respect backpressure so a slow encoder does not balloon memory.
  const writable = job.proc.stdin.write(buffer);
  if (!writable) {
    await new Promise((resolve) => {
      const done = () => {
        job.proc.stdin.off('drain', done);
        job.proc.stdin.off('close', done);
        resolve();
      };
      job.proc.stdin.once('drain', done);
      job.proc.stdin.once('close', done);
    });
  }
  return { ok: true };
});

ipcMain.handle('render:finish', async (_event, jobId) => {
  const job = jobs.get(String(jobId));
  if (!job) return { ok: false, error: 'Render job is gone.' };
  jobs.delete(String(jobId));
  try {
    job.proc.stdin.end();
  } catch {
    /* already closed */
  }
  const code = await job.exited;
  removeTemp(job.audioFile);
  if (job.canceled) return { ok: false, canceled: true };
  if (code !== 0) {
    removeTemp(job.filePath);
    return { ok: false, error: job.stderr.trim() || `ffmpeg exited with code ${code}.` };
  }
  return { ok: true, path: job.filePath };
});

ipcMain.handle('render:cancel', async (_event, jobId) => {
  const job = jobs.get(String(jobId));
  if (!job) return { ok: false };
  job.canceled = true;
  jobs.delete(String(jobId));
  try {
    job.proc.stdin.end();
  } catch {
    /* ignore */
  }
  try {
    job.proc.kill();
  } catch {
    /* ignore */
  }
  await job.exited;
  removeTemp(job.audioFile);
  removeTemp(job.filePath);
  return { ok: true };
});

/* ---------------------------------------------------------------- saves */

/**
 * Save files live in a fixed folder under the app data, so they survive a
 * restart, a sleep and an app update. autosave.karaoke.json is the crash
 * recovery draft; every Ctrl+S also writes <title>.karaoke.json next to it.
 */
const savesDir = () => path.join(app.getPath('userData'), 'saves');
const draftSaveFile = () => path.join(savesDir(), 'autosave.karaoke.json');

/** Write through a temp file, so a power cut never leaves half a save file. */
async function writeAtomic(file, text) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.promises.writeFile(tmp, text, 'utf8');
  await fs.promises.rename(tmp, file);
}

ipcMain.handle('save:writeDraft', async (_event, text) => {
  try {
    await writeAtomic(draftSaveFile(), String(text ?? ''));
    return { ok: true, path: draftSaveFile() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('save:readDraft', async () => {
  try {
    return { ok: true, path: draftSaveFile(), text: await fs.promises.readFile(draftSaveFile(), 'utf8') };
  } catch {
    return { ok: false, path: draftSaveFile() };
  }
});

ipcMain.handle('save:clearDraft', async () => {
  try {
    await fs.promises.unlink(draftSaveFile());
  } catch {
    /* no draft file: nothing to clear */
  }
  return { ok: true };
});

ipcMain.handle('save:writeProject', async (_event, title, text) => {
  try {
    const base =
      String(title || 'project')
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
        .trim()
        .slice(0, 80) || 'project';
    const file = path.join(savesDir(), `${base}.karaoke.json`);
    await writeAtomic(file, String(text ?? ''));
    return { ok: true, path: file };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('save:reveal', async () => {
  try {
    await fs.promises.mkdir(savesDir(), { recursive: true });
    await shell.openPath(savesDir());
    return { ok: true, path: savesDir() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1560,
    height: 980,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#232326',
    title: 'Karaoke Studio',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  Menu.setApplicationMenu(null);

  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  // YouTube's embedded player refuses file:// pages with player error 153
  // because they send no HTTP Referer, and rejects a stamped Referer that does
  // not match the page origin (error 152). Only fill in a missing one; the
  // loopback preview page supplies its own matching Referer. Downloads stay
  // ad-free: they come from yt-dlp, not the embed.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://*.googlevideo.com/*'] },
    (details, callback) => {
      const headers = details.requestHeaders;
      const hasReferer = Object.keys(headers).some((name) => name.toLowerCase() === 'referer' && headers[name]);
      if (!hasReferer) headers['Referer'] = 'https://www.youtube.com/';
      callback({ requestHeaders: details.requestHeaders });
    },
  );
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
