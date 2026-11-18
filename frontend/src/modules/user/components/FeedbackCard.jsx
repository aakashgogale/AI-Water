import React, { useMemo, useState } from 'react';
import { Star, ThumbsDown, ThumbsUp, ExternalLink, CheckCircle2 } from 'lucide-react';
import { userApiService } from '../services/userApiService';

// Keys must match the server's lists (backend/app/modules/feedback/service.py).
const NEGATIVE_TAGS = [
  ['cold', 'Food was cold'],
  ['slow', 'Took too long'],
  ['taste', "Didn't taste right"],
  ['portion', 'Small portion'],
  ['wrong_item', 'Wrong or missing item'],
  ['service', 'Service'],
  ['hygiene', 'Cleanliness'],
  ['price', 'Bill or price'],
];
const POSITIVE_TAGS = [
  ['tasty', 'Tasty food'],
  ['quick', 'Quick service'],
  ['staff', 'Friendly staff'],
  ['ambience', 'Nice place'],
  ['value', 'Good value'],
];
const STAR_WORDS = ['', 'Very bad', 'Not good', 'Okay', 'Good', 'Loved it'];

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
        active ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300'
      }`}
    >
      {children}
    </button>
  );
}

const toggle = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/**
 * "How was your meal?" on a served order. Low ratings go privately to the restaurant (optionally calling the
 * manager to the table); happy guests are then offered the restaurant's Google review page.
 */
export function FeedbackCard({ order, onRated }) {
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [tags, setTags] = useState([]);
  const [dishes, setDishes] = useState([]);
  const [comment, setComment] = useState('');
  const [wantsManager, setWantsManager] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const negative = rating > 0 && rating <= 3;
  const dishOptions = useMemo(() => {
    const seen = new Map();
    (order.items || []).forEach((i) => i.itemId && !seen.has(i.itemId) && seen.set(i.itemId, i.name));
    return [...seen.entries()];
  }, [order.items]);

  const submit = async () => {
    setSending(true);
    setError('');
    try {
      const res = await userApiService.submitFeedback(order, {
        rating,
        tags,
        comment,
        likedItemIds: negative ? [] : dishes,
        dislikedItemIds: negative ? dishes : [],
        wantsManager: negative && wantsManager,
      });
      setResult(res);
      onRated?.();
    } catch (err) {
      setError(err.message || 'Could not send your rating. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (result) {
    return (
      <div className="rounded-xl bg-zinc-50 p-3.5 space-y-2.5">
        <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          {result.sentiment === 'negative' ? "We're sorry, and thank you for telling us." : 'Thank you for rating your meal!'}
        </p>
        {result.sentiment === 'negative' && (
          <p className="text-[11px] text-zinc-600">
            {result.manager_called
              ? 'The manager has been told and is coming to your table.'
              : 'The restaurant has been told right away and will make it right.'}
          </p>
        )}
        {result.google_review_url && (
          <>
            <p className="text-[11px] text-zinc-600">Would you share this on Google? It helps a small restaurant a lot and takes 20 seconds.</p>
            <a
              href={result.google_review_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => userApiService.googleReviewOpened(order)}
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-zinc-800"
            >
              Post a review on Google <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </>
        )}
      </div>
    );
  }

  const shown = hover || rating;
  return (
    <div className="rounded-xl border border-zinc-200 p-3.5 space-y-3">
      <div className="text-center space-y-1.5">
        <p className="text-xs font-bold text-zinc-900">How was your meal?</p>
        <div className="flex justify-center gap-1.5" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
              onMouseEnter={() => setHover(n)}
              onClick={() => {
                if ((n <= 3) !== negative || !rating) {
                  setTags([]);
                  setDishes([]);
                }
                setRating(n);
              }}
              className="p-0.5 cursor-pointer"
            >
              <Star
                className={`w-8 h-8 transition-colors ${n <= shown ? (shown <= 3 ? 'fill-rose-500 text-rose-500' : 'fill-amber-400 text-amber-400') : 'text-zinc-300'}`}
              />
            </button>
          ))}
        </div>
        <p className="h-4 text-[11px] font-semibold text-zinc-500">{STAR_WORDS[shown]}</p>
      </div>

      {rating > 0 && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-zinc-700">{negative ? 'What went wrong?' : 'What did you like?'}</p>
            <div className="flex flex-wrap gap-1.5">
              {(negative ? NEGATIVE_TAGS : POSITIVE_TAGS).map(([key, label]) => (
                <Chip key={key} active={tags.includes(key)} onClick={() => setTags((t) => toggle(t, key))}>
                  {label}
                </Chip>
              ))}
            </div>
          </div>

          {dishOptions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-zinc-700">{negative ? "Which dish wasn't right?" : 'Which dish did you love?'}</p>
              <div className="flex flex-wrap gap-1.5">
                {dishOptions.map(([id, name]) => (
                  <Chip key={id} active={dishes.includes(id)} onClick={() => setDishes((d) => toggle(d, id))}>
                    {negative ? <ThumbsDown className="w-3 h-3" /> : <ThumbsUp className="w-3 h-3" />} {name}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder={negative ? 'Tell us what happened (optional)' : 'Anything else? (optional)'}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-zinc-900"
          />

          {negative && (
            <label className="flex items-center justify-between gap-3 rounded-lg bg-rose-50 px-3 py-2.5 cursor-pointer">
              <span className="text-[11px] font-semibold text-rose-800">Ask the manager to come to my table</span>
              <input
                type="checkbox"
                checked={wantsManager}
                onChange={(e) => setWantsManager(e.target.checked)}
                className="h-4 w-4 accent-rose-600"
              />
            </label>
          )}

          {error && <p className="text-[11px] font-semibold text-rose-600">{error}</p>}
          <button
            type="button"
            onClick={submit}
            disabled={sending}
            className="w-full rounded-full bg-zinc-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-zinc-800 disabled:opacity-60 cursor-pointer"
          >
            {sending ? 'Sending…' : negative ? 'Send to the restaurant' : 'Send rating'}
          </button>
          {negative && <p className="text-center text-[10px] text-zinc-400">Only the restaurant sees this.</p>}
        </div>
      )}
    </div>
  );
}

export default FeedbackCard;
