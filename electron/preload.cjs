// Bridge between the renderer and the ffmpeg process that lives in the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('karaokeRender', {
  probe: () => ipcRenderer.invoke('render:probe'),
  start: (options) => ipcRenderer.invoke('render:start', options),
  frame: (jobId, png) => ipcRenderer.invoke('render:frame', jobId, png),
  finish: (jobId) => ipcRenderer.invoke('render:finish', jobId),
  cancel: (jobId) => ipcRenderer.invoke('render:cancel', jobId),
});

// Save files on disk: the autosave draft and one file per saved project.
contextBridge.exposeInMainWorld('karaokeDraft', {
  writeDraft: (text) => ipcRenderer.invoke('save:writeDraft', text),
  readDraft: () => ipcRenderer.invoke('save:readDraft'),
  clearDraft: () => ipcRenderer.invoke('save:clearDraft'),
  writeProject: (title, text) => ipcRenderer.invoke('save:writeProject', title, text),
  reveal: () => ipcRenderer.invoke('save:reveal'),
});

// The MIDI soundfont used for rendering: a .sf2 / .dls bank the user picked,
// or the General MIDI bank that ships with Windows.
contextBridge.exposeInMainWorld('karaokeSoundfont', {
  load: () => ipcRenderer.invoke('soundfont:load'),
  info: () => ipcRenderer.invoke('soundfont:info'),
  choose: () => ipcRenderer.invoke('soundfont:choose'),
  reset: () => ipcRenderer.invoke('soundfont:reset'),
});

// Font families installed on this computer, for the font picker.
contextBridge.exposeInMainWorld('karaokeFonts', {
  list: () => ipcRenderer.invoke('fonts:list'),
});

// YouTube: search / browse and download audio or video with yt-dlp.
contextBridge.exposeInMainWorld('karaokeYtdlp', {
  probe: () => ipcRenderer.invoke('ytdlp:probe'),
  embedOrigin: () => ipcRenderer.invoke('embed:origin'),
  choose: () => ipcRenderer.invoke('ytdlp:choose'),
  search: (options) => ipcRenderer.invoke('ytdlp:search', options),
  download: (options) => ipcRenderer.invoke('ytdlp:download', options),
  cancel: (jobId) => ipcRenderer.invoke('ytdlp:cancel', jobId),
  readFile: (file) => ipcRenderer.invoke('ytdlp:read', file),
  reveal: (file) => ipcRenderer.invoke('ytdlp:reveal', file),
  onProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('ytdlp:progress', handler);
    return () => ipcRenderer.removeListener('ytdlp:progress', handler);
  },
  onDone: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('ytdlp:done', handler);
    return () => ipcRenderer.removeListener('ytdlp:done', handler);
  },
});

// Stem separation: MDX-Net models installed by Ultimate Vocal Remover.
contextBridge.exposeInMainWorld('karaokeStems', {
  probe: () => ipcRenderer.invoke('stems:probe'),
  choose: () => ipcRenderer.invoke('stems:choose'),
  chooseCli: () => ipcRenderer.invoke('stems:choose-cli'),
  start: (options) => ipcRenderer.invoke('stems:start', options),
  cancel: (jobId) => ipcRenderer.invoke('stems:cancel', jobId),
  reveal: (file) => ipcRenderer.invoke('ytdlp:reveal', file),
  onProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('stems:progress', handler);
    return () => ipcRenderer.removeListener('stems:progress', handler);
  },
  onDone: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('stems:done', handler);
    return () => ipcRenderer.removeListener('stems:done', handler);
  },
});
