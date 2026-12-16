const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima da janela "Compartilhar tela": lista as fontes e devolve a escolha.
contextBridge.exposeInMainWorld('purpPicker', Object.freeze({
  sources: () => ipcRenderer.invoke('purp:picker-sources'),
  choose(index, audio) {
    if (Number.isInteger(index)) ipcRenderer.send('purp:picker-choice', { index, audio: audio === true });
  },
  cancel: () => ipcRenderer.send('purp:picker-choice', null),
}));
