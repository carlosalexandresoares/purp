// Roda DENTRO da página do serviço (Netflix, Crunchyroll, HBO Max, Prime Video), colocado lá pelo
// app do Android ou do Windows. Só lê e comanda o player (posição, tocar, pausar): não toca em
// login, senha, cookies nem no conteúdo do vídeo. O apresentador informa a posição; em quem
// assiste, este arquivo mantém o player igual ao dele, desfazendo pausas e saltos locais.
(() => {
  if (window.__purpStream) return;
  const host = location.hostname;
  const service = /(^|\.)netflix\.com$/.test(host) ? 'netflix' : /(^|\.)crunchyroll\.com$/.test(host) ? 'crunchyroll' :
    /(^|\.)(hbomax|max)\.com$/.test(host) ? 'hbo' : /(^|\.)primevideo\.com$/.test(host) ? 'prime' : null;
  if (!service) return;

  const post = message => {
    try {
      const text = JSON.stringify(message);
      if (window.purpStreamBridge?.postMessage) window.purpStreamBridge.postMessage(text);
      else window.purpStreamBinding?.(text);
    } catch { /* O app fechou a janela. */ }
  };
  const visible = element => {
    if (!element) return false;
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility !== 'hidden';
  };
  // O vídeo principal é o maior na tela; prévias do catálogo são mudas e pequenas ou em laço.
  function mainVideo() {
    let best = null, area = 0;
    for (const video of document.querySelectorAll('video')) {
      if (!(video.duration > 0) || video.loop || !visible(video)) continue;
      // No Prime Video o trailer toca na mesma página do título.
      if (service === 'prime' && video.duration < 240) continue;
      const box = video.getBoundingClientRect();
      if (box.width * box.height > area) { best = video; area = box.width * box.height; }
    }
    return best;
  }
  // Na Netflix, mexer direto no <video> derruba o player (erro M7375): usa o controle dela.
  function netflixPlayer() {
    try {
      const api = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const ids = api.getAllPlayerSessionIds();
      const id = ids.find(value => String(value).startsWith('watch')) || ids[0];
      return id ? api.getVideoPlayerBySessionId(id) : null;
    } catch { return null; }
  }
  const AD_MARKS = {
    netflix: '[data-uia="ads-info-container"],[data-uia="ads-info-text"]',
    prime: '.atvwebplayersdk-ad-timer,.atvwebplayersdk-ad-timer-remaining-time,.atvwebplayersdk-ad-timer-countdown',
    hbo: '[data-testid="ad_badge"],[data-testid="player-ux-ad-badge"],[class*="AdBadge"]',
    crunchyroll: '[data-testid="ad-badge"],.bmpui-ui-ads-status,.bmpui-ui-ad-message-label',
  };
  const inAd = () => [...document.querySelectorAll(AD_MARKS[service])].some(visible);

  // Nome do que está tocando. Alguns serviços só mostram junto com os controles: guarda o último visto.
  let label = '';
  let labelPath = '';
  const text = selector => (document.querySelector(selector)?.textContent || '').replace(/\s+/g, ' ').trim();
  function currentLabel() {
    if (labelPath !== location.pathname) { labelPath = location.pathname; label = ''; }
    let found = '';
    if (service === 'netflix') {
      const box = document.querySelector('[data-uia="video-title"]');
      found = [...(box?.children.length ? box.children : box ? [box] : [])].map(part => part.textContent.trim()).filter(Boolean).join(' · ');
    } else if (service === 'prime') {
      found = [text('.atvwebplayersdk-title-text'), text('.atvwebplayersdk-subtitle-text')].filter(Boolean).join(' · ');
    } else {
      found = document.title.replace(/\s*[|\-–•]\s*(?:HBO Max|Max|Crunchyroll|Assista.*|Watch.*)\s*$/i, '').trim();
      if (/^(?:HBO Max|Max|Crunchyroll)$/i.test(found)) found = '';
    }
    if (found) label = found.slice(0, 200);
    return label;
  }

  function player() {
    const video = mainVideo();
    if (!video) return null;
    const native = service === 'netflix' ? netflixPlayer() : null;
    if (service === 'netflix' && !native) return null;
    return {
      video,
      time: () => native ? native.getCurrentTime() / 1000 : video.currentTime,
      duration: () => native ? native.getDuration() / 1000 : Number.isFinite(video.duration) ? video.duration : 0,
      seek: seconds => { if (native) native.seek(Math.round(seconds * 1000)); else video.currentTime = seconds; },
      play: () => native ? native.play() : video.play()?.catch(() => { blocked = true; }),
      pause: () => native ? native.pause() : video.pause(),
    };
  }

  let role = 'idle';
  let target = null; // { playing, time, at } combinado com a sala.
  let blocked = false;
  let lastSeekAt = 0;
  let seekCost = 0.4; // Quanto o player costuma demorar para voltar a tocar depois de um salto.
  let measuring = null;
  let lastSent = '';
  let lastSentAt = 0;

  const targetTime = () => target.time + (target.playing ? (performance.now() - target.at) / 1000 : 0);
  function setRate(video, rate) {
    if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate;
  }

  function follow(current, ad) {
    const { video } = current;
    if (!target || ad) { setRate(video, 1); return; }
    const now = performance.now();
    const wanted = Math.min(Math.max(0, targetTime()), Math.max(0, current.duration() - 1));
    const difference = current.time() - wanted;
    const ready = !video.seeking && video.readyState >= 3;
    if (measuring && ready && !video.paused && now - measuring > 150) {
      seekCost = Math.min(2.5, Math.max(0, seekCost - difference * 0.6));
      measuring = null;
    }
    if (!target.playing) {
      setRate(video, 1);
      if (!video.paused) current.pause();
      else if (Math.abs(difference) > 0.4 && now - lastSeekAt > 1500) { lastSeekAt = now; current.seek(wanted); }
      return;
    }
    if (video.paused) current.play();
    if (!ready) return;
    const gap = Math.abs(difference);
    // Diferença grande: salta. Pequena: acelera ou freia de leve, sem o vídeo engasgar.
    if (gap > 1.5) {
      if (now - lastSeekAt < 4000) return;
      lastSeekAt = now; measuring = now;
      setRate(video, 1);
      current.seek(wanted + seekCost);
    } else if (gap > 0.12) setRate(video, difference > 0 ? (gap > 0.6 ? 0.9 : 0.96) : (gap > 0.6 ? 1.1 : 1.04));
    else if (gap < 0.05) setRate(video, 1);
  }

  function tick() {
    const current = player();
    const top = window === window.top;
    if (!current && !top) return;
    const ad = Boolean(current) && inAd();
    if (current && role === 'viewer') follow(current, ad);
    if (current && !current.video.paused) blocked = false;
    const video = current?.video;
    const state = {
      service, top, url: top ? location.href : '', title: top ? currentLabel() : '',
      hasVideo: Boolean(current), ad, blocked,
      time: current ? current.time() : 0, duration: current ? current.duration() : 0,
      paused: video ? video.paused : true, ended: Boolean(video?.ended),
      stalled: Boolean(video) && (video.seeking || video.readyState < 3),
      gap: current && role === 'viewer' && target ? current.time() - targetTime() : 0,
    };
    // Mudança de estado vai na hora; a posição sozinha, uma vez por segundo.
    const signature = [state.url, state.title, state.hasVideo, ad, blocked, state.paused, state.stalled, state.ended].join('|');
    const now = performance.now();
    if (signature !== lastSent || now - lastSentAt >= 1000) { lastSent = signature; lastSentAt = now; post(state); }
  }

  const receive = message => {
    let data = message;
    try { if (typeof data === 'string') data = JSON.parse(data); } catch { return; }
    if (!data || typeof data !== 'object') return;
    role = data.role === 'viewer' || data.role === 'host' ? data.role : 'idle';
    if (role === 'viewer' && Number.isFinite(data.time)) {
      target = { playing: data.playing === true, time: Math.max(0, data.time), at: performance.now() };
    } else {
      if (target) { const video = mainVideo(); if (video) setRate(video, 1); }
      target = null;
    }
    tick();
  };
  Object.defineProperty(window, '__purpStream', { value: Object.freeze({ receive }) });
  if (window.purpStreamBridge) window.purpStreamBridge.onmessage = event => receive(event.data);

  // Pausar, tocar e saltar são percebidos na hora, sem esperar a próxima checagem.
  for (const name of ['play', 'pause', 'playing', 'seeking', 'seeked', 'waiting', 'ended'])
    document.addEventListener(name, event => { if (event.target?.tagName === 'VIDEO') tick(); }, true);
  setInterval(tick, 250);
  tick();
})();
