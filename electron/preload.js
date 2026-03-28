import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electron', {
  // Dialog operations
  openFolder: () => ipcRenderer.invoke('dialog:openFolder'),
  selectSaveLocation: () => ipcRenderer.invoke('dialog:selectSaveLocation'),
  
  // Database operations
  saveAnnotation: (data) => ipcRenderer.invoke('db:saveAnnotation', data),
  getAnnotations: (path) => ipcRenderer.invoke('db:getAnnotations', path),
  updateAnnotation: (data) => ipcRenderer.invoke('db:updateAnnotation', data),
  deleteAnnotation: (data) => ipcRenderer.invoke('db:deleteAnnotation', data),
  getAllImages: () => ipcRenderer.invoke('db:getAllImages'),
  
  // File operations
  readImage: (path) => ipcRenderer.invoke('file:readImage', path),
  writeFile: (filePath, base64Data) => ipcRenderer.invoke('file:writeFile', { filePath, base64Data }),
  subsetCJKFont: (text) => ipcRenderer.invoke('font:subsetCJKFont', { text }),
  
  // App info
  isElectron: true
});
