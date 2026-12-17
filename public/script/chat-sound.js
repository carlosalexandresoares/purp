// Som de nova mensagem, compartilhado pelas mensagens privadas e pelas salas.
// Gerado com Web Audio (sem arquivo de áudio). A preferência vale para todo o app.
const SOUND_KEY = 'purp-dm-sound';
let audioContext = null;
let lastSound = 0;

export const soundOn = () => localStorage.getItem(SOUND_KEY) !== 'off';
export function setSound(enabled) { localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off'); }

function unlockAudio() {
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();
  } catch { /* áudio indisponível */ }
}
// Navegadores só liberam o áudio depois de uma interação do usuário. Criar o áudio
// leva um tempo: é feito logo depois do toque (não durante), para o primeiro toque ou
// a primeira letra digitada não travar. Depois de liberado, para de escutar.
const unlockEvents = ['pointerdown', 'keydown', 'touchstart'];
let unlockScheduled = false;
function unlockSoon() {
  if (unlockScheduled) return;
  unlockScheduled = true;
  // Quando o aparelho estiver ocioso (até 1 s depois), ainda dentro do tempo em que o
  // navegador considera o toque válido para liberar o som.
  const later = window.requestIdleCallback ? fn => requestIdleCallback(fn, { timeout: 1000 }) : fn => setTimeout(fn, 50);
  later(() => {
    unlockScheduled = false;
    unlockAudio();
    if (audioContext?.state === 'running') unlockEvents.forEach(event => document.removeEventListener(event, unlockSoon));
  });
}
unlockEvents.forEach(event => document.addEventListener(event, unlockSoon, { passive: true }));

export function playSound(force = false) {
  if (!force && (!soundOn() || Date.now() - lastSound < 1500)) return;
  lastSound = Date.now();
  try {
    unlockAudio();
    const start = audioContext.currentTime + 0.01;
    for (const [frequency, at] of [[988, 0], [1319, 0.1], [1760, 0.2]]) {
      const oscillator = audioContext.createOscillator(); const gain = audioContext.createGain();
      oscillator.type = 'triangle'; oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start + at);
      gain.gain.exponentialRampToValueAtTime(0.25, start + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.3);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(start + at); oscillator.stop(start + at + 0.33);
    }
  } catch { /* áudio indisponível */ }
}
