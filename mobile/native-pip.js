import { Capacitor, registerPlugin } from '@capacitor/core';

// Janela flutuante do Android. Só a página de cima (a da sala) controla o vídeo;
// as telas abertas no quadro do mini player não mexem nela.
if (Capacitor.getPlatform() === 'android' && window === window.top) {
  const plugin = registerPlugin('PurpPip');
  const listeners = new Set();
  let available = null;
  plugin.addListener('change', event => {
    for (const listener of listeners) listener({ active: !!event.active, dismissed: !!event.dismissed });
  });
  window.PurpNativePip = {
    setAvailable(enabled) {
      enabled = !!enabled;
      if (enabled === available) return;
      available = enabled;
      plugin.setAvailable({ enabled }).catch(() => {});
    },
    onChange: listener => listeners.add(listener),
  };
}
