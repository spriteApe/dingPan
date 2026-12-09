import { contextBridge, ipcRenderer } from 'electron';
import type { AppConfig, Quote, BridgeApi } from '../shared/types';

const api: BridgeApi = {
  appName: '盯盘小助手',
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (patch) => ipcRenderer.invoke('config:save', patch),
  addWatch: (input) => ipcRenderer.invoke('watch:add', input),
  removeWatch: (code) => ipcRenderer.invoke('watch:remove', code),
  moveWatch: (code, dir) => ipcRenderer.invoke('watch:move', code, dir),
  reorderWatch: (codes) => ipcRenderer.invoke('watch:reorder', codes),
  togglePin: (code) => ipcRenderer.invoke('watch:pin', code),
  pinToTop: (code) => ipcRenderer.invoke('watch:pin-top', code),
  moveToFront: (code) => ipcRenderer.invoke('watch:to-front', code),
  search: (input) => ipcRenderer.invoke('watch:search', input),
  refreshNow: () => ipcRenderer.send('quotes:refresh'),
  hideWindow: () => ipcRenderer.send('window:hide'),
  quit: () => ipcRenderer.send('app:quit'),
  setSettingsOpen: (open) => ipcRenderer.send('settings:toggle', open),
  onQuotes: (cb) => {
    const h = (_e: unknown, q: Quote[]) => cb(q);
    ipcRenderer.on('quotes:update', h);
    return () => ipcRenderer.removeListener('quotes:update', h);
  },
  onToast: (cb) => {
    const h = (_e: unknown, msg: string) => cb(msg);
    ipcRenderer.on('toast', h);
    return () => ipcRenderer.removeListener('toast', h);
  },
  onConfig: (cb) => {
    const h = (_e: unknown, cfg: AppConfig) => cb(cfg);
    ipcRenderer.on('config:update', h);
    return () => ipcRenderer.removeListener('config:update', h);
  }
};

contextBridge.exposeInMainWorld('api', api);
