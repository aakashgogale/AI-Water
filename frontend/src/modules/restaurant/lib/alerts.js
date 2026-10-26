/**
 * Audible + desktop alerts for the panel. Browsers only allow audio after a user
 * gesture, so the AudioContext is created lazily on the first click (see unlockAudio).
 */

const SOUND_KEY = 'panel_sound';

let ctx = null;

export function isSoundEnabled() {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on) {
  try {
    localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
}

export function unlockAudio() {
  if (typeof window === 'undefined') return;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
}

// Distinct patterns so staff can tell what happened without looking.
const PATTERNS = {
  order: [
    { freq: 880, at: 0, dur: 0.18 },
    { freq: 1175, at: 0.22, dur: 0.18 },
    { freq: 1568, at: 0.44, dur: 0.3 },
  ],
  payment: [
    { freq: 1046, at: 0, dur: 0.15 },
    { freq: 1046, at: 0.2, dur: 0.15 },
  ],
  call: [
    { freq: 660, at: 0, dur: 0.25 },
    { freq: 520, at: 0.3, dur: 0.35 },
  ],
};

export function playAlert(kind) {
  if (!ctx || !isSoundEnabled()) return;
  const now = ctx.currentTime;
  const tones = PATTERNS[kind] || PATTERNS.order;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = tone.freq;
    gain.gain.setValueAtTime(0.0001, now + tone.at);
    gain.gain.exponentialRampToValueAtTime(0.35, now + tone.at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.at + tone.dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now + tone.at);
    osc.stop(now + tone.at + tone.dur + 0.05);
  }
}

/** Desktop notification when the panel tab is in the background. */
export function notifyDesktop(title, body) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (document.visibilityState === 'visible') return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, { body, tag: `${title}-${body}` });
    } catch {
      // some mobile browsers only allow notifications from a service worker
    }
  }
}

export function requestNotificationPermission() {
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
    void Notification.requestPermission();
  }
}

