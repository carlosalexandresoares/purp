import { Capacitor, registerPlugin } from '@capacitor/core';

// Netflix, Crunchyroll, HBO Max e Prime Video por cima do palco da sala (ver PurpStreamingPlugin).
// Só a página de cima (a da sala) controla.
if (Capacitor.getPlatform() === 'android' && window === window.top) {
  const plugin = registerPlugin('PurpStreaming');
  const quiet = promise => { promise.catch(() => {}); };
  window.PurpStreaming = Object.freeze({
    mode: 'overlay',
    open: url => plugin.open({ url }),
    sync: order => quiet(plugin.sync({ order: JSON.stringify(order) })),
    setRect: rect => quiet(plugin.setRect(rect)),
    expand: () => quiet(plugin.expand()),
    close: () => quiet(plugin.close()),
    onState: callback => { plugin.addListener('state', event => {
      try { callback({ ...JSON.parse(event.state), frame: event.frame }); } catch { /* Mensagem inválida. */ }
    }); },
    onClosed: callback => { plugin.addListener('closed', () => callback()); },
    onTap: callback => { plugin.addListener('tap', () => callback()); },
  });
}
