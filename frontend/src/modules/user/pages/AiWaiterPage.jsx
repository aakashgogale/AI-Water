import React, { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceButton } from '../components/VoiceButton';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronLeft, Send, Sparkles, ShoppingBag, AlertCircle, Loader2, UtensilsCrossed } from 'lucide-react';
import { BottomNav } from '../components/BottomNav';
import { Button } from '@/shared/components/Button';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { getTableSession, userApiService } from '../services/userApiService';
import { DishAddButton, FoodMark } from '../components/FoodCard';
import { FoodImage } from '../components/FoodImage';

const STARTERS = ["What's popular?", 'Show veg starters', 'Anything under ₹200?', 'What deals are on today?'];

/** Quick replies after each answer, so the guest taps instead of typing; with a cart, ordering comes first. */
function quickReplies({ cartCount, lastDishes, vegOnly }) {
  const chips = [];
  if (cartCount > 0) chips.push("That's all, I'd like to order", "What's in my cart?");
  if (lastDishes?.length) chips.push(`Tell me more about the ${lastDishes[0].name}`);
  chips.push("What's popular?", vegOnly ? 'Something spicy' : 'Show veg starters', 'Recommend a drink', 'Something sweet');
  return [...new Set(chips)].slice(0, 5);
}

/**
 * Dishes the waiter named, as cards with the menu's own ADD button (sizes and extras open the dish sheet), so a
 * chat ends in the cart. A dish that is no longer on the menu says so instead of offering ADD.
 */
function DishCards({ cards, menuById }) {
  if (!cards?.length) return null;
  return (
    <div className="mt-2 space-y-1.5" aria-label="Dishes mentioned">
      {cards.map((card) => {
        const item = menuById.get(card.id);
        return (
          <div key={card.id} className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-white p-2">
            {item?.imageUrl ? (
              <FoodImage src={item.imageUrl} alt={item.name} className="h-11 w-11 shrink-0 rounded-lg bg-zinc-100 object-cover" />
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-900">
                {item && <FoodMark item={item} />}
                <span className="truncate">{item?.name || card.name}</span>
              </p>
              <p className="text-[11px] font-semibold text-zinc-500">{rupees(item?.price ?? card.price)}</p>
            </div>
            {item ? (
              <DishAddButton item={item} compact source="ai" />
            ) : (
              <span className="shrink-0 text-[10px] font-semibold text-zinc-400">Not available now</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
const GENERIC_ERROR = 'The assistant could not answer just now. You can still order from the menu.';

const rupees = (value) => `₹${Number(value || 0).toFixed(2).replace(/\.00$/, '')}`;

/** Renders the assistant's **bold** emphasis without allowing any HTML. */
function RichText({ text }) {
  return text.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <React.Fragment key={i}>{part}</React.Fragment>));
}

export function AiWaiterPage() {
  const navigate = useNavigate();
  const { session } = useUserSession();
  // The same cart as the menu screens: the waiter's changes arrive as `ui.cart` and land here.
  const { items: cartItems, cartTotal, setServerCart } = useUserCart();
  const slug = session.cafeId;
  const table = String(session.tableNumber || '1');
  const hasSession = Boolean(slug && getTableSession());

  const [aiEnabled, setAiEnabled] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [toolLabel, setToolLabel] = useState('');
  const [showCart, setShowCart] = useState(false); // the waiter changed the cart in this visit
  const [checkout, setCheckout] = useState(null); // the waiter handed the cart over: {total_paise, item_count}
  const [error, setError] = useState('');
  const [menuById, setMenuById] = useState(() => new Map());

  const abortRef = useRef(null);
  const busyRef = useRef(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    let active = true;
    userApiService.getPlatformStatus().then((s) => active && setAiEnabled(s.ai_waiter_enabled !== false));
    // The menu (photos, sizes, extras) for the dish cards the waiter's replies come with.
    userApiService
      .getMenuOverview()
      .then((menu) => active && setMenuById(new Map((menu?.items || []).map((i) => [i.id, i]))))
      .catch(() => {});
    // The conversation is kept on the server for the table session, so it survives reloads and other tabs.
    if (hasSession) {
      userApiService.getChatHistory().then((list) => active && setMessages(list)).catch(() => {});
    }
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [hasSession]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, toolLabel, checkout, showCart]);

  const send = useCallback(
    async (raw) => {
      const text = String(raw || '').trim();
      if (!text || busyRef.current) return;
      busyRef.current = true;
      setStreaming(true);
      setError('');
      setInput('');
      setCheckout(null);
      setToolLabel('Thinking...');

      const replyId = `a-${Date.now()}`;
      setMessages((list) => [
        ...list.filter((m) => m.content),
        { id: `u-${Date.now()}`, role: 'user', content: text },
        { id: replyId, role: 'assistant', content: '' },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;
      const appendToReply = (chunk) =>
        setMessages((list) => list.map((m) => (m.id === replyId ? { ...m, content: m.content + chunk } : m)));

      try {
        await userApiService.streamChat(
          text,
          {
            onDelta: (chunk) => {
              setToolLabel('');
              appendToReply(chunk);
            },
            onTool: setToolLabel,
            onCart: (cart) => {
              setServerCart(cart);
              setShowCart(true);
            },
            onCheckout: setCheckout,
            onDishes: (items) => setMessages((list) => list.map((m) => (m.id === replyId ? { ...m, dishes: items } : m))),
            onError: (message) => setError(message || GENERIC_ERROR),
          },
          controller.signal,
          session.dietaryPreferences || [],
        );
      } catch (err) {
        if (err?.name !== 'AbortError') {
          if (err?.status === 503) setAiEnabled(false);
          setError(err?.message || GENERIC_ERROR);
        }
      } finally {
        // Drop an empty assistant bubble (e.g. the turn only ran tools or failed).
        setMessages((list) => list.filter((m) => m.id !== replyId || m.content));
        setToolLabel('');
        setStreaming(false);
        busyRef.current = false;
      }
    },
    [session.dietaryPreferences, setServerCart],
  );

  const clearChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setShowCart(false);
    setCheckout(null);
    setError('');
    userApiService.clearChatHistory().catch(() => {});
  };

  const onSubmit = (e) => {
    e.preventDefault();
    send(input);
  };

  return (
    <div className="min-h-dvh bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start transition-colors">
      <div className="w-full max-w-md bg-white min-h-dvh sm:border-x sm:border-zinc-200/80 sm:shadow-xl flex flex-col p-5 sm:p-7 pb-36 relative overflow-hidden">
        <header className="flex items-center justify-between py-2 border-b border-zinc-100 mb-3">
          <div className="flex items-center gap-2">
            <button onClick={() => navigate('/user/home')} className="p-1 -ml-1 text-zinc-700 hover:text-zinc-950 cursor-pointer" aria-label="Back">
              <ChevronLeft className="w-6 h-6 stroke-[2]" />
            </button>
            <div>
              <h1 className="text-base font-bold text-zinc-900 tracking-tight flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" /> AI Waiter
              </h1>
              <span className="text-[10px] text-zinc-400">Table {table}</span>
            </div>
          </div>
          {messages.length > 0 && !streaming && (
            <button onClick={clearChat} className="text-[11px] font-semibold text-zinc-500 hover:text-zinc-800 cursor-pointer">
              New chat
            </button>
          )}
        </header>

        {!hasSession ? (
          <Notice icon={AlertCircle} title="Scan your table QR code">
            The AI waiter needs to know your restaurant and table. <Link to="/user/welcome" className="font-semibold underline">Scan or enter your table</Link> to begin.
          </Notice>
        ) : aiEnabled === false ? (
          <Notice icon={UtensilsCrossed} title="The AI waiter is taking a break">
            It is unavailable right now, but you can still browse the <Link to="/user/menu" className="font-semibold underline">menu</Link> and order as usual.
          </Notice>
        ) : (
          <>
            <div className="flex-1 space-y-3 pb-4" aria-live="polite">
              {messages.length === 0 && (
                <div className="text-center space-y-4 py-8">
                  <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-zinc-900">Hi, I'm your AI waiter</h2>
                    <p className="text-xs text-zinc-500 mt-1 max-w-xs mx-auto">Ask about dishes, allergens or deals, and I can fill your cart. It's the same cart as the menu.</p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    {STARTERS.map((q) => (
                      <button key={q} onClick={() => send(q)} className="px-3 py-1.5 rounded-full border border-zinc-200 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer">
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m) =>
                m.role === 'assistant' && !m.content ? (
                  // The reply has not started yet: typing dots, plus what the waiter is doing (e.g. checking the menu).
                  <div key={m.id} className="flex justify-start" role="status" aria-label={toolLabel || 'The AI waiter is typing'}>
                    <div className="flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-zinc-100 px-3.5 py-2.5">
                      <span className="flex items-center gap-1" aria-hidden="true">
                        {[0, 1, 2].map((i) => (
                          <span
                            key={i}
                            className="w-1.5 h-1.5 rounded-full bg-zinc-400 motion-safe:animate-bounce"
                            style={{ animationDelay: `${i * 150}ms` }}
                          />
                        ))}
                      </span>
                      {toolLabel && toolLabel !== 'Thinking...' && <span className="text-[11px] text-zinc-500">{toolLabel}</span>}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === 'user' ? 'bg-zinc-900 text-white rounded-br-md' : 'bg-zinc-100 text-zinc-800 rounded-bl-md'
                      }`}
                    >
                      <RichText text={m.content} />
                      {m.role === 'assistant' && <DishCards cards={m.dishes} menuById={menuById} />}
                    </div>
                  </div>
                ),
              )}

              {/* Tap instead of type: what to ask next, with ordering first once the cart has something */}
              {!streaming && messages.length > 0 && (
                <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Suggested replies">
                  {quickReplies({
                    cartCount: cartItems.length,
                    lastDishes: [...messages].reverse().find((m) => m.role === 'assistant')?.dishes,
                    vegOnly: (session.dietaryPreferences || []).includes('veg_only'),
                  }).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => send(q)}
                      className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}

              {/* A tool running after the reply has started (e.g. adding to the cart) */}
              {toolLabel && messages[messages.length - 1]?.content && (
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> {toolLabel}
                </div>
              )}

              {/* The shared cart, once the waiter has changed it (or handed it over for checkout) */}
              {(showCart || checkout) && cartItems.length > 0 && (
                <div className={`rounded-2xl border p-3 space-y-1.5 text-xs ${checkout ? 'border-emerald-200 bg-emerald-50/60' : 'border-zinc-200'}`}>
                  <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                    <ShoppingBag className="w-3.5 h-3.5" /> {checkout ? 'Ready to order' : 'Your cart'}
                  </div>
                  {cartItems.map((i) => (
                    <div key={i.id} className="flex justify-between gap-3 text-zinc-700">
                      <span className="min-w-0 truncate">
                        {i.quantity}x {i.name}
                        {i.note ? <span className="text-zinc-400"> · {i.note}</span> : null}
                      </span>
                      <span className="font-semibold shrink-0">{rupees(i.price * i.quantity)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-zinc-100 pt-1.5 font-bold text-zinc-900">
                    <span>Items total</span>
                    <span>{rupees(cartTotal)}</span>
                  </div>
                  {checkout ? (
                    <Button size="sm" variant="primary" className="w-full mt-1" onClick={() => navigate('/user/cart')}>
                      Review &amp; pay
                    </Button>
                  ) : (
                    <p className="text-[10px] text-zinc-400">Say "that's all" when you're ready, or open the cart any time.</p>
                  )}
                </div>
              )}

              {error && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] font-semibold text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="text-center pt-1">
                <Link to="/user/menu" className="text-[11px] font-semibold text-zinc-500 underline hover:text-zinc-800">View manual menu</Link>
              </div>
              <div ref={bottomRef} />
            </div>

            <form onSubmit={onSubmit} className="fixed bottom-[60px] left-0 right-0 z-40 mx-auto max-w-md bg-white/95 backdrop-blur-md border-t border-zinc-200/80 p-3 flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={500}
                disabled={streaming}
                placeholder={streaming ? 'Waiting for the reply...' : 'Ask about the menu or order...'}
                aria-label="Message the AI waiter"
                className="flex-1 min-w-0 rounded-full border border-zinc-200 bg-zinc-50 px-4 py-2.5 text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900 disabled:opacity-60"
              />
              <VoiceButton disabled={streaming} onText={(text) => send(text)} />
              <button
                type="submit"
                disabled={streaming || !input.trim()}
                aria-label="Send"
                className="w-10 h-10 rounded-full bg-zinc-900 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}

        <BottomNav />
      </div>
    </div>
  );
}

function Notice({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center text-center space-y-3 py-16 px-4">
      <div className="w-14 h-14 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-500">
        <Icon className="w-7 h-7" />
      </div>
      <h2 className="text-sm font-bold text-zinc-800">{title}</h2>
      <p className="text-xs text-zinc-500 max-w-xs">{children}</p>
    </div>
  );
}

export default AiWaiterPage;
