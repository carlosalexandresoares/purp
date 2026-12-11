function setDownload(platform, ready) {
  const link = document.getElementById(`download-${platform}`);
  if (!link) return;
  if (ready) {
    link.href = `/downloads/${platform}`;
    link.download = platform === 'android' ? 'Purp-Android-teste.apk' : 'Purp-Windows-Setup.exe';
    link.classList.remove('unavailable');
    link.removeAttribute('aria-disabled');
    link.textContent = platform === 'android' ? 'Baixar para Android' : 'Baixar para Windows';
  } else {
    link.removeAttribute('href');
    link.removeAttribute('download');
    link.classList.add('unavailable');
    link.setAttribute('aria-disabled', 'true');
    link.textContent = 'Download indisponível';
  }
}

fetch('/api/downloads', { cache: 'no-store' })
  .then(response => {
    if (!response.ok) throw new Error('Não foi possível verificar os downloads.');
    return response.json();
  })
  .then(({ android, windows }) => {
    setDownload('android', android === true);
    setDownload('windows', windows === true);
  })
  .catch(() => {
    setDownload('android', false);
    setDownload('windows', false);
  });

// iPhone/iPad: o Purp é instalado pela opção "Adicionar à Tela de Início" (PWA).
(function iosInstall() {
  const link = document.getElementById('download-ios');
  const hint = document.getElementById('ios-hint');
  if (!link || !hint) return;
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  if (installed) {
    link.textContent = 'Purp já instalado';
    hint.textContent = 'Você está usando o Purp instalado na Tela de Início.';
  } else if (isIos && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) {
    hint.textContent = 'Neste navegador a opção pode não aparecer: abra este endereço no Safari para instalar.';
  } else if (isIos) {
    link.textContent = 'Como instalar no iPhone';
    link.href = '#';
    link.addEventListener('click', event => { event.preventDefault(); link.textContent = 'Agora: Compartilhar → Adicionar à Tela de Início'; });
  }
})();
