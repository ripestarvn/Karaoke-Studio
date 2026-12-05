// Bridge between the renderer and the ffmpeg process that lives in the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('karaokeRender', {
  probe: () => ipcRenderer.invoke('render:probe'),
  start: (options) => ipcRenderer.invoke('render:start', options),
  frame: (jobId, png) => ipcRenderer.invoke('render:frame', jobId, png),
  finish: (jobId) => ipcRenderer.invoke('render:finish', jobId),
  cancel: (jobId) => ipcRenderer.invoke('render:cancel', jobId),
});

// The General MIDI soundfont that ships with Windows, read from this machine.
contextBridge.exposeInMainWorld('karaokeSoundfont', {
  load: () => ipcRenderer.invoke('soundfont:load'),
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
