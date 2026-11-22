/**
 * Audible + desktop alerts for the panel. Browsers only allow audio after a user
 * gesture, so the AudioContext is created lazily on the first click (see unlockAudio).
 */

import orderAlertUrl from '../assets/order-alert.mp3';

const SOUND_KEY = 'panel_sound';

let ctx = null;

// ----------------------------------------------------------------------------- can we make sound?
//
// Browsers refuse sound until someone has tapped/clicked the page, and iPhone/iPad Safari also wants
// each audio element started once from a tap. `audioReady` tracks whether the ringtone can play, so
// the panel can ask staff to tap once instead of silently missing the next order.

function isIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function initialAudioReady() {
  try {
    // Came in through the login form (a click): desktop/Android browsers already allow sound.
    return Boolean(navigator.userActivation?.hasBeenActive) && !isIOS();
  } catch {
    return false;
  }
}

let audioReady = typeof window === 'undefined' ? true : initialAudioReady();
const listeners = new Set();

function emit() {
  listeners.forEach((l) => l());
}

function setAudioReady(on) {
  if (audioReady === on) return;
  audioReady = on;
  emit();
}

/** For useSyncExternalStore: fires when sound gets allowed/blocked or muted/unmuted. */
export function subscribeAlertState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isAudioReady() {
  return audioReady;
}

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
  // Muting silences a ringing order at once; unmuting resumes it if orders are still waiting.
  if (!on) pauseOrderAudio();
  else if (ringWanted) playOrderAudio(true);
  emit();
}

/**
 * Call from a tap/click/key press. Wakes the tone AudioContext, and either rings straight away (orders
 * are already waiting) or silently "primes" the ringtone so later rings are allowed without a tap.
 */
export function unlockAudio() {
  if (typeof window === 'undefined') return;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (Ctor) {
    try {
      if (!ctx) ctx = new Ctor();
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') void ctx.resume();
    } catch {
      // AudioContext unavailable: the ringtone below still works
    }
  }
  const audio = getOrderAudio();
  if (!audio) return;
  if (ringWanted && isSoundEnabled() && (blockedByAutoplay || audio.paused)) {
    // The browser refused to ring before this tap; ring now that it allows audio.
    playOrderAudio(true);
  } else if (!primed) {
    primeOrderAudio(audio);
  }
}

/** Orders are waiting but the ring stopped (phone locked, tab in the background on iOS): start again. */
export function resumeRingIfNeeded() {
  if (ringWanted && orderAudio?.paused) playOrderAudio(true);
}

// ----------------------------------------------------------------------------- order ringtone
//
// New orders ring with the restaurant ringtone, looping until every new order is accepted.
// PanelShell calls setOrderRinging() from the live board, so the ring stops as soon as an order
// leaves "new" (accepted or cancelled), from this screen or any other device.

let orderAudio = null;
let ringWanted = false; // board has orders waiting to be accepted
let blockedByAutoplay = false; // play() was refused until the user interacts with the page
let onceTimer = null;
let primed = false; // the ringtone has been started once from a tap (needed on iOS)
let priming = false; // that silent start is in progress

function getOrderAudio() {
  if (typeof window === 'undefined') return null;
  if (!orderAudio) {
    orderAudio = new Audio(orderAlertUrl);
    orderAudio.preload = 'auto';
    try {
      orderAudio.load();
    } catch {
      // ignore: it loads on first play instead
    }
  }
  return orderAudio;
}

/** Start the ringtone muted and stop it at once, inside a tap, so the browser lets it ring later. */
function primeOrderAudio(audio) {
  if (!audio.paused) {
    primed = true;
    return;
  }
  primed = true;
  priming = true;
  audio.muted = true;
  let started;
  try {
    started = audio.play();
  } catch {
    started = null;
  }
  const finish = (ok, err) => {
    if (priming) {
      // Nothing real asked to ring meanwhile: stop the silent start.
      priming = false;
      audio.pause();
      audio.currentTime = 0;
    }
    audio.muted = false;
    if (ok) {
      blockedByAutoplay = false;
      setAudioReady(true);
    } else if (err?.name === 'NotAllowedError') {
      primed = false; // try again on the next tap
      setAudioReady(false);
    }
  };
  if (started && typeof started.then === 'function') {
    started.then(() => finish(true)).catch((err) => finish(false, err));
  } else {
    finish(true);
  }
}

function playOrderAudio(loop) {
  const audio = getOrderAudio();
  if (!audio || !isSoundEnabled()) return;
  clearTimeout(onceTimer);
  audio.loop = loop;
  audio.volume = 1;
  if (priming) {
    // The silent priming start is running: turn it into the real ring from the top.
    priming = false;
    audio.muted = false;
    audio.currentTime = 0;
  }
  audio.muted = false;
  if (!audio.paused) return; // already ringing: keep playing, don't restart the track
  let started;
  try {
    started = audio.play();
  } catch {
    return;
  }
  if (started && typeof started.then === 'function') {
    started
      .then(() => {
        blockedByAutoplay = false;
        primed = true;
        setAudioReady(true);
        // Accepted while play() was still starting: don't keep ringing.
        if (loop && !ringWanted) pauseOrderAudio();
      })
      .catch((err) => {
        if (err?.name === 'NotAllowedError') {
          blockedByAutoplay = true;
          primed = false;
          setAudioReady(false);
        }
      });
  }
}

function pauseOrderAudio() {
  clearTimeout(onceTimer);
  if (!orderAudio || priming) return; // priming stops itself
  orderAudio.pause();
  orderAudio.currentTime = 0;
  orderAudio.loop = false;
}

/** Ring (looping) while `on` is true; stop the moment it turns false. */
export function setOrderRinging(on) {
  ringWanted = Boolean(on);
  if (ringWanted) playOrderAudio(true);
  else if (orderAudio?.loop) pauseOrderAudio(); // a one-off ring (e.g. awaiting payment) plays out
}

/**
 * The first few seconds of the (28-second) ringtone: the sound-toggle preview, and an order that
 * is still awaiting payment. If an order starts waiting meanwhile, the ring takes over and loops.
 */
function playOrderOnce(ms) {
  if (ringWanted) {
    playOrderAudio(true);
    return;
  }
  playOrderAudio(false);
  onceTimer = setTimeout(() => {
    if (!ringWanted) pauseOrderAudio();
  }, ms);
}

// Distinct patterns so staff can tell what happened without looking.
// (New orders use the ringtone above, not a tone pattern.)
const PATTERNS = {
  payment: [
    { freq: 1046, at: 0, dur: 0.15 },
    { freq: 1046, at: 0.2, dur: 0.15 },
  ],
  // Falling three-note figure, longer than the others: a guest is unhappy right now.
  complaint: [
    { freq: 784, at: 0, dur: 0.22 },
    { freq: 622, at: 0.26, dur: 0.22 },
    { freq: 494, at: 0.52, dur: 0.4 },
  ],
  call: [
    { freq: 660, at: 0, dur: 0.25 },
    { freq: 520, at: 0.3, dur: 0.35 },
  ],
};

/**
 * `order` plays the restaurant ringtone: once on arrival, then PanelShell keeps it looping while
 * the order waits to be accepted. `preview` is the short sample used by the sound toggles.
 * Other kinds keep their short synthesized tones.
 */
export function playAlert(kind) {
  if (kind === 'preview') {
    playOrderOnce(3500);
    return;
  }
  if (kind === 'order') {
    // A "new" order is picked up by the board right after this and keeps the ring looping.
    playOrderOnce(6000);
    return;
  }
  if (!ctx || !isSoundEnabled()) return;
  const now = ctx.currentTime;
  const tones = PATTERNS[kind];
  if (!tones) return;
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

