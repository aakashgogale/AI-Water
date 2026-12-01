import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';

/**
 * Speak instead of typing (AI waiter, kiosk). Uses the browser's own speech recognition (Chrome / Android / Edge),
 * Indian English so Hinglish ("ek paneer tikka aur do lassi") comes through as typed text. Hidden where the
 * browser can't do it.
 */
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export function VoiceButton({ onText, disabled, lang = 'en-IN' }) {
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  useEffect(() => () => rec.current?.abort?.(), []);
  if (!Recognition) return null;
  const start = () => {
    const r = new Recognition();
    r.lang = lang;
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const text = Array.from(e.results).map((res) => res[0]?.transcript || '').join(' ').trim();
      if (text) onText(text);
    };
    r.onend = () => setOn(false);
    r.onerror = () => setOn(false);
    rec.current = r;
    setOn(true);
    r.start();
  };
  return (
    <button type="button" disabled={disabled} onClick={() => (on ? rec.current?.stop() : start())} aria-label={on ? 'Stop listening' : 'Speak'}
      className={`flex size-10 shrink-0 items-center justify-center rounded-full ${on ? 'animate-pulse bg-rose-600 text-white' : 'bg-zinc-100 text-zinc-700'} disabled:opacity-40`}>
      {on ? <MicOff className="size-4" /> : <Mic className="size-4" />}
    </button>
  );
}

export default VoiceButton;
