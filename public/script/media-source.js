// Fontes de vídeo do "assistir junto": YouTube (vídeos e lives) e Twitch (canais ao vivo e vídeos).
//
// A fonte é guardada como texto: o ID do YouTube (como sempre foi), "twitch:<canal>" ou
// "twitchvod:<número>". O adaptador da Twitch responde aos mesmos comandos do player do YouTube
// (playVideo, seekTo, getPlayerState...), então a sincronização funciona igual para as duas.

export const PlayerState = Object.freeze({ UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 });

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const TWITCH_CHANNEL = /^[a-z0-9_]{2,25}$/;
// Caminhos da Twitch que não são canais.
const TWITCH_RESERVED = new Set(['videos', 'directory', 'p', 'settings', 'subscriptions', 'inventory', 'wallet',
  'drops', 'downloads', 'jobs', 'search', 'login', 'signup', 'turbo', 'prime', 'store', 'clip', 'clips', 'moderator',
  'popout', 'embed', 'friends', 'messages', 'payments', 'privacy', 'legal', 'team', 'collections', 'following']);

export function validMediaKey(key) {
  return typeof key === 'string' && (YOUTUBE_ID.test(key) ||
    /^twitch:[a-z0-9_]{2,25}$/.test(key) || /^twitchvod:\d{1,12}$/.test(key));
}

export function describeMedia(key) {
  if (typeof key === 'string' && key.startsWith('twitch:')) return { kind: 'twitch', id: key.slice(7), live: true };
  if (typeof key === 'string' && key.startsWith('twitchvod:')) return { kind: 'twitchvod', id: key.slice(10), live: false };
  return { kind: 'youtube', id: key, live: false };
}

export const isTwitch = key => describeMedia(key).kind !== 'youtube';

// Aceita links do YouTube (vídeo, shorts, live, youtu.be) e da Twitch (canal ou /videos/).
export function parseMediaLink(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (YOUTUBE_ID.test(trimmed)) return trimmed;
  let url;
  try { url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`); } catch { return null; }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') return YOUTUBE_ID.test(parts[0] || '') ? parts[0] : null;
  if (host === 'youtube.com' || host === 'music.youtube.com') {
    const id = url.pathname === '/watch' ? url.searchParams.get('v') :
      ['shorts', 'embed', 'live', 'v'].includes(parts[0]) ? parts[1] : null;
    return YOUTUBE_ID.test(id || '') ? id : null;
  }
  if (host === 'twitch.tv' || host === 'player.twitch.tv') {
    if (host === 'player.twitch.tv') {
      const channel = url.searchParams.get('channel')?.toLowerCase();
      const video = url.searchParams.get('video')?.replace(/^v/, '');
      if (video && /^\d{1,12}$/.test(video)) return `twitchvod:${video}`;
      return channel && TWITCH_CHANNEL.test(channel) ? `twitch:${channel}` : null;
    }
    if (parts[0] === 'videos' && /^\d{1,12}$/.test(parts[1] || '')) return `twitchvod:${parts[1]}`;
    // twitch.tv/<canal>/video/<n> também aponta para um vídeo salvo.
    if (parts[1] === 'video' && /^\d{1,12}$/.test(parts[2] || '')) return `twitchvod:${parts[2]}`;
    const channel = (parts[0] || '').toLowerCase();
    if (parts.length === 1 && TWITCH_CHANNEL.test(channel) && !TWITCH_RESERVED.has(channel)) return `twitch:${channel}`;
  }
  return null;
}

// Nome para a playlist quando a fonte não traz título próprio.
export function mediaTitle(key, fallback) {
  const media = describeMedia(key);
  if (media.kind === 'twitch') return `Twitch: ${media.id} (ao vivo)`;
  if (media.kind === 'twitchvod') return `Twitch: vídeo ${media.id}`;
  return fallback;
}

let twitchApi;
export function loadTwitch() {
  if (window.Twitch?.Player) return Promise.resolve();
  if (!twitchApi) twitchApi = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://player.twitch.tv/js/embed/v1.js';
    script.onload = () => window.Twitch?.Player ? resolve() : reject(new Error('Player da Twitch indisponível.'));
    script.onerror = () => { twitchApi = null; reject(new Error('Não foi possível carregar a Twitch.')); };
    document.head.append(script);
  });
  return twitchApi;
}

// Player da Twitch com a mesma "cara" do player do YouTube.
export class TwitchPlayer {
  constructor(mount, { key, autoplay = false, muted = true, startSeconds = 0, events = {} }) {
    this.mount = typeof mount === 'string' ? document.getElementById(mount) : mount;
    this.events = events;
    this.state = PlayerState.UNSTARTED;
    this.key = key;
    this.destroyed = false;
    this.offline = false;
    this.wantPlay = autoplay;
    const media = describeMedia(key);
    const box = document.createElement('div');
    box.className = 'twitch-frame';
    box.style.cssText = 'width:100%;height:100%';
    this.mount.replaceChildren(box);
    this.player = new window.Twitch.Player(box, {
      width: '100%', height: '100%', parent: [location.hostname], autoplay, muted,
      ...(media.kind === 'twitch' ? { channel: media.id } : { video: `v${media.id}`, time: toTwitchTime(startSeconds) }),
    });
    const T = window.Twitch.Player;
    const on = (name, handler) => this.player.addEventListener(name, (...args) => { if (!this.destroyed) handler(...args); });
    on(T.READY, () => {
      const iframe = this.getIframe();
      if (iframe) {
        iframe.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
        iframe.allowFullscreen = true;
      }
      this.events.onReady?.({ target: this });
    });
    on(T.PLAY, () => { if (this.state !== PlayerState.PLAYING) this.setState(PlayerState.BUFFERING); });
    on(T.PLAYING, () => { this.offline = false; this.setState(PlayerState.PLAYING); });
    on(T.PAUSE, () => this.setState(PlayerState.PAUSED));
    on(T.ENDED, () => this.setState(PlayerState.ENDED));
    on(T.OFFLINE, () => { this.offline = true; this.events.onOffline?.(); });
    on(T.ONLINE, () => { this.offline = false; });
  }
  setState(next) {
    if (this.state === next) return;
    this.state = next;
    this.events.onStateChange?.({ data: next, target: this });
  }
  get live() { return describeMedia(this.key).live; }
  getPlayerState() { return this.state; }
  playVideo() { this.wantPlay = true; this.player.play(); }
  pauseVideo() { this.wantPlay = false; this.player.pause(); }
  stopVideo() { this.pauseVideo(); }
  seekTo(seconds) { if (!this.live) this.player.seek(Math.max(0, Number(seconds) || 0)); }
  getCurrentTime() { return Number(this.player.getCurrentTime()) || 0; }
  getDuration() { return this.live ? 0 : Number(this.player.getDuration()) || 0; }
  getVideoData() { return { isLive: this.live, title: '' }; }
  mute() { this.player.setMuted(true); }
  unMute() { this.player.setMuted(false); }
  isMuted() { return Boolean(this.player.getMuted()); }
  setVolume(volume) { this.player.setVolume(Math.min(1, Math.max(0, Number(volume) / 100))); }
  getIframe() { return this.mount.querySelector('iframe'); }
  // Troca de canal ou de vídeo sem recriar o player.
  loadVideoById({ videoId, startSeconds = 0 }, autoplay = true) {
    const media = describeMedia(videoId);
    if (videoId !== this.key) {
      this.key = videoId;
      this.offline = false;
      this.setState(PlayerState.UNSTARTED);
      if (media.kind === 'twitch') this.player.setChannel(media.id);
      else this.player.setVideo(`v${media.id}`, Math.max(0, Number(startSeconds) || 0));
    } else if (!media.live && startSeconds) this.seekTo(startSeconds);
    if (autoplay) this.playVideo(); else this.pauseVideo();
    // Logo depois de trocar de canal a Twitch às vezes ignora o play; tenta de novo.
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.destroyed && this.wantPlay && this.state !== PlayerState.PLAYING) this.player.play();
    }, 2500);
  }
  cueVideoById(options) { this.loadVideoById(options, false); }
  destroy() {
    this.destroyed = true;
    clearTimeout(this.retryTimer);
    try { this.player.pause(); } catch { /* Player já removido. */ }
    this.mount.replaceChildren();
  }
}

function toTwitchTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(total / 3600)}h${Math.floor((total % 3600) / 60)}m${total % 60}s`;
}

// Live do YouTube ou canal da Twitch: todos ficam no "ao vivo", sem pular para a posição de outra pessoa.
export function playerIsLive(player) {
  try { return Boolean(player?.live || player?.getVideoData?.()?.isLive); } catch { return false; }
}

// Leva o player de volta ao ponto ao vivo (depois de uma pausa numa live do YouTube).
export function jumpToLiveEdge(player) {
  if (player instanceof TwitchPlayer) return;
  try {
    const duration = player.getDuration?.();
    if (duration && duration - (player.getCurrentTime?.() || 0) > 8) player.seekTo(duration, true);
  } catch { /* O player continua de onde está. */ }
}
