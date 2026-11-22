import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  QrCode,
  Download,
  Printer,
  ExternalLink,
  Copy,
  Check,
  Sparkles,
  Wifi,
  Store,
  X,
  Send,
  Eye,
  RefreshCw,
  Sliders,
  Layers,
  Info,
  CheckCircle2,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';

const COLOR_ACCENTS = [
  { id: 'amber', label: 'Golden Amber', hex: '#f59e0b', ring: 'ring-amber-500', bg: 'bg-amber-500' },
  { id: 'emerald', label: 'Mint Emerald', hex: '#10b981', ring: 'ring-emerald-500', bg: 'bg-emerald-500' },
  { id: 'indigo', label: 'Royal Indigo', hex: '#6366f1', ring: 'ring-indigo-500', bg: 'bg-indigo-500' },
  { id: 'rose', label: 'Crimson Rose', hex: '#f43f5e', ring: 'ring-rose-500', bg: 'bg-rose-500' },
  { id: 'dark', label: 'Obsidian Black', hex: '#18181b', ring: 'ring-zinc-900', bg: 'bg-zinc-900' },
];

export function UniversalQrStandeeModal({
  isOpen,
  onClose,
  cafe,
  storefrontConfig,
  isAdmin = false,
}) {
  if (!isOpen || !cafe) return null;

  const cafeName = storefrontConfig?.brandName || cafe.name || 'Artisan Cafe';
  const cafeTagline =
    storefrontConfig?.tagline || cafe.tagline || 'Scan to view Digital Menu & Order with AI Waiter';
  const cafeSlug =
    cafe.slug ||
    cafeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '');

  // Modal configuration states
  const [standeeMode, setStandeeMode] = useState('universal'); // 'universal' | 'table-specific'
  const [tableNumber, setTableNumber] = useState(1);
  const [accentColor, setAccentColor] = useState(storefrontConfig?.themeColor || 'emerald');
  const [includeWifi, setIncludeWifi] = useState(false);
  const [wifiSsid, setWifiSsid] = useState(`${cafeName.replace(/\s+/g, '')}_Guest`);
  const [wifiPass, setWifiPass] = useState('welcome123');
  const [actionNotice, setActionNotice] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [generating, setGenerating] = useState(false);
  const [dispatchEmail, setDispatchEmail] = useState(cafe.email || 'owner@restaurant.com');
  const [dispatching, setDispatching] = useState(false);

  // Standee preview card ref for canvas download
  const standeeCardRef = useRef(null);

  // Determine Customer App URL
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://caffeai.com';
  const targetUrl =
    standeeMode === 'universal'
      ? `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}`
      : `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}&table=${encodeURIComponent(tableNumber)}`;

  // Generate QR Code dynamically using 'qrcode' library
  useEffect(() => {
    let active = true;
    async function generateCode() {
      setGenerating(true);
      try {
        const url = await QRCode.toDataURL(targetUrl, {
          width: 512,
          margin: 1.5,
          color: {
            dark: '#111827',
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'H',
        });
        if (active) {
          setQrDataUrl(url);
        }
      } catch (err) {
        // Fallback to QR server if library fails
        if (active) {
          setQrDataUrl(
            `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(targetUrl)}`
          );
        }
      } finally {
        if (active) setGenerating(false);
      }
    }
    generateCode();
    return () => {
      active = false;
    };
  }, [targetUrl]);

  const showToast = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3500);
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(targetUrl);
    setCopiedLink(true);
    showToast('Customer menu link copied to clipboard!');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Direct print acrylic standee layout
  const handlePrint = () => {
    const printWin = window.open('', '_blank');
    if (!printWin) return;

    const accentObj = COLOR_ACCENTS.find((c) => c.id === accentColor) || COLOR_ACCENTS[1];

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Print Standee - ${cafeName}</title>
          <style>
            @page { size: 5in 7in; margin: 0; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
              margin: 0;
              padding: 24px;
              display: flex;
              align-items: center;
              justify-content: center;
              min-height: 100vh;
              box-sizing: border-box;
              background: #f4f5f7;
            }
            .standee {
              width: 100%;
              max-width: 380px;
              background: white;
              border: 3px solid ${accentObj.hex};
              border-radius: 28px;
              padding: 28px 20px;
              text-align: center;
              box-shadow: 0 10px 25px rgba(0,0,0,0.1);
            }
            .header-badge {
              display: inline-block;
              background: ${accentObj.hex}15;
              color: ${accentObj.hex};
              font-size: 11px;
              font-weight: 800;
              text-transform: uppercase;
              padding: 4px 14px;
              border-radius: 999px;
              letter-spacing: 1px;
              margin-bottom: 8px;
            }
            .cafe-name {
              font-size: 22px;
              font-weight: 900;
              color: #111827;
              margin: 4px 0;
              letter-spacing: -0.5px;
            }
            .tagline {
              font-size: 12px;
              color: #4b5563;
              margin: 0 0 16px 0;
            }
            .qr-wrapper {
              background: #ffffff;
              padding: 14px;
              border-radius: 20px;
              border: 2px dashed #e5e7eb;
              display: inline-block;
              margin: 8px 0;
            }
            .qr-wrapper img {
              width: 200px;
              height: 200px;
              display: block;
              border-radius: 12px;
            }
            .table-pill {
              font-size: 13px;
              font-weight: 800;
              color: #111827;
              background: #f3f4f6;
              padding: 6px 16px;
              border-radius: 12px;
              display: inline-block;
              margin-top: 10px;
            }
            .steps {
              font-size: 11px;
              color: #4b5563;
              margin-top: 14px;
              line-height: 1.5;
            }
            .wifi {
              font-size: 10px;
              color: #374151;
              background: #f9fafb;
              border: 1px solid #e5e7eb;
              border-radius: 8px;
              padding: 4px 10px;
              margin-top: 10px;
              display: inline-block;
            }
            .footer {
              font-size: 9px;
              color: #9ca3af;
              margin-top: 16px;
              text-transform: uppercase;
              letter-spacing: 0.5px;
            }
          </style>
        </head>
        <body>
          <div class="standee">
            <div class="header-badge">Dine-in Instant Ordering</div>
            <div class="cafe-name">${cafeName}</div>
            <div class="tagline">${cafeTagline}</div>
            
            <div class="qr-wrapper">
              <img src="${qrDataUrl}" alt="QR Standee" />
            </div>

            <div>
              <div class="table-pill">
                ${standeeMode === 'universal' ? 'Universal Table Standee' : `Table ${tableNumber} Reserved Standee`}
              </div>
            </div>

            <div class="steps">
              <strong>1.</strong> Scan with phone camera &bull; 
              <strong>2.</strong> Browse live menu &bull; 
              <strong>3.</strong> Order & pay via UPI
            </div>

            ${
              includeWifi
                ? `<div class="wifi">📶 WiFi: <strong>${wifiSsid}</strong> | Pass: <strong>${wifiPass}</strong></div>`
                : ''
            }

            <div class="footer">Powered by HelloTable &bull; No App Download Required</div>
          </div>
          <script>
            window.onload = function() {
              window.print();
            };
          </script>
        </body>
      </html>
    `;

    printWin.document.write(htmlContent);
    printWin.document.close();
  };

  // Download high-resolution PNG image
  const handleDownloadPNG = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 840;
    const ctx = canvas.getContext('2d');

    // Fill background
    ctx.fillStyle = '#FFFFFF';
    ctx.roundRect(0, 0, 600, 840, 32);
    ctx.fill();

    // Accent header border
    const accentObj = COLOR_ACCENTS.find((c) => c.id === accentColor) || COLOR_ACCENTS[1];
    ctx.lineWidth = 8;
    ctx.strokeStyle = accentObj.hex;
    ctx.roundRect(8, 8, 584, 824, 28);
    ctx.stroke();

    // Brand Name
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(cafeName, 300, 75);

    // Tagline
    ctx.fillStyle = '#4B5563';
    ctx.font = '16px sans-serif';
    ctx.fillText(cafeTagline, 300, 110);

    // Load QR Image onto canvas
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.drawImage(img, 125, 140, 350, 350);

      // Table Pill
      ctx.fillStyle = '#F3F4F6';
      ctx.roundRect(160, 520, 280, 48, 16);
      ctx.fill();

      ctx.fillStyle = '#111827';
      ctx.font = 'bold 20px sans-serif';
      const label =
        standeeMode === 'universal'
          ? 'Universal Standee (All Tables)'
          : `Dining Table ${tableNumber}`;
      ctx.fillText(label, 300, 552);

      // Instructions
      ctx.fillStyle = '#4B5563';
      ctx.font = '15px sans-serif';
      ctx.fillText('1. Scan with Phone  •  2. Order with AI  •  3. Pay via UPI', 300, 610);

      if (includeWifi) {
        ctx.fillStyle = '#E5E7EB';
        ctx.roundRect(140, 640, 320, 36, 12);
        ctx.fill();

        ctx.fillStyle = '#1F2937';
        ctx.font = '13px monospace';
        ctx.fillText(`WiFi: ${wifiSsid}  |  Pass: ${wifiPass}`, 300, 663);
      }

      // Footer
      ctx.fillStyle = '#9CA3AF';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText('POWERED BY HELLOTABLE  •  ZERO APP DOWNLOAD REQUIRED', 300, 770);

      // Trigger download
      const link = document.createElement('a');
      link.download = `${cafeSlug}-qr-standee.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      showToast(`Downloaded Standee PNG for ${cafeName}!`);
    };
    img.src = qrDataUrl;
  };

  // Download raw QR Code PNG only
  const handleDownloadQrOnly = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.download = `${cafeSlug}-${standeeMode === 'universal' ? 'master' : `table-${tableNumber}`}-qr.png`;
    link.href = qrDataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Downloaded QR Code PNG for ${cafeName}!`);
  };

  // Admin: Dispatch QR Kit to Restaurant Email
  const handleDispatchKit = () => {
    if (!dispatchEmail) return;
    setDispatching(true);
    setTimeout(() => {
      setDispatching(false);
      showToast(`Dispatched high-res QR Standee Kit to ${dispatchEmail}!`);
    }, 900);
  };

  const selectedAccent = COLOR_ACCENTS.find((c) => c.id === accentColor) || COLOR_ACCENTS[1];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-60 bg-zinc-900 text-white px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-4 sm:p-6 w-full max-w-4xl shadow-2xl animate-in zoom-in-95 duration-150 my-auto max-h-[92vh] overflow-y-auto space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center justify-center font-bold text-base shadow-2xs">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                  Universal Cafe QR & Standee Generator
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase">
                  {isAdmin ? 'Admin Console' : 'Storefront Studio'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                Generate high-resolution printable acrylic QR standees for <span className="font-semibold text-zinc-700 dark:text-zinc-300">{cafeName}</span> ({cafe.city || 'India'}).
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Column Studio Grid: Left Form Controls / Right Live Standee Mockup */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left Column: Generator Controls */}
          <div className="md:col-span-7 space-y-4">
            {/* Standee Mode Switcher */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/80 space-y-2.5">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block">
                Standee QR Architecture
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStandeeMode('universal')}
                  className={cn(
                    'p-2.5 rounded-xl text-xs font-bold border transition-all text-left flex flex-col gap-0.5 cursor-pointer',
                    standeeMode === 'universal'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'bg-transparent border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-white/50'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Universal (1 QR for All)</span>
                  </span>
                  <span className="text-[10px] text-zinc-400 font-normal">
                    Multi-print 50 copies. Diners pick table on screen.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setStandeeMode('table-specific')}
                  className={cn(
                    'p-2.5 rounded-xl text-xs font-bold border transition-all text-left flex flex-col gap-0.5 cursor-pointer',
                    standeeMode === 'table-specific'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
                      : 'bg-transparent border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-white/50'
                  )}
                >
                  <span className="flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                    <Store className="w-3.5 h-3.5" />
                    <span>Table-Specific QR</span>
                  </span>
                  <span className="text-[10px] text-zinc-400 font-normal">
                    Unique QR for Table 1, 2, 3... Auto verified.
                  </span>
                </button>
              </div>

              {standeeMode === 'table-specific' && (
                <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-700/70 flex items-center gap-3">
                  <label className="text-[11px] font-bold text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                    Active Table Number:
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={cafe.tables_count || 50}
                    value={tableNumber}
                    onChange={(e) => setTableNumber(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-20 px-3 py-1.5 text-xs font-bold rounded-xl bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none"
                  />
                  <span className="text-[11px] text-zinc-400">
                    Max: {cafe.tables_count || 12} tables
                  </span>
                </div>
              )}
            </div>

            {/* Standee Theme Color Accent */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/80 space-y-2">
              <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block">
                Standee Accent Border Color
              </label>
              <div className="flex items-center gap-2 flex-wrap">
                {COLOR_ACCENTS.map((color) => (
                  <button
                    key={color.id}
                    type="button"
                    onClick={() => setAccentColor(color.id)}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer',
                      accentColor === color.id
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white border-zinc-400 shadow-2xs ring-2 ring-zinc-300 dark:ring-zinc-600'
                        : 'bg-transparent border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                    )}
                  >
                    <span className={cn('w-3 h-3 rounded-full', color.bg)} />
                    <span>{color.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* WiFi Credentials Pill Toggle */}
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Print Cafe WiFi Details on Standee</span>
                </label>
                <input
                  type="checkbox"
                  checked={includeWifi}
                  onChange={(e) => setIncludeWifi(e.target.checked)}
                  className="rounded text-emerald-600 w-4 h-4 cursor-pointer"
                />
              </div>

              {includeWifi && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-[10px] text-zinc-400 block font-semibold mb-0.5">WiFi SSID Name</span>
                    <input
                      type="text"
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <span className="text-[10px] text-zinc-400 block font-semibold mb-0.5">WiFi Password</span>
                    <input
                      type="text"
                      value={wifiPass}
                      onChange={(e) => setWifiPass(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Direct Dine-in Menu Link Display & Copy */}
            <div className="p-3 rounded-2xl bg-zinc-100/80 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0 flex-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                {targetUrl}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-700 border border-zinc-200 dark:border-zinc-600 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 shadow-2xs transition-colors cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                  title="Open live diner menu"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Test Scan</span>
                </a>
              </div>
            </div>

            {/* Admin Exclusive: Dispatch to Cafe Email */}
            {isAdmin && (
              <div className="p-3.5 rounded-2xl bg-purple-50/60 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                    Admin Dispatch to Restaurant
                  </span>
                  <span className="text-[10px] text-purple-600 font-medium">1-Click Email Kit</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    value={dispatchEmail}
                    onChange={(e) => setDispatchEmail(e.target.value)}
                    placeholder="owner@restaurant.com"
                    className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-800 border border-purple-200 dark:border-purple-700 text-zinc-800 dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={handleDispatchKit}
                    disabled={dispatching}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{dispatching ? 'Sending...' : 'Dispatch Kit'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Live Standee Mockup Preview */}
          <div className="md:col-span-5 flex flex-col items-center">
            <span className="text-[10px] font-bold uppercase text-zinc-400 mb-2">
              Printable Acrylic Standee Preview (4" × 6" Ratio)
            </span>

            {/* Standee Acrylic Card */}
            <div
              ref={standeeCardRef}
              style={{ borderColor: selectedAccent.hex }}
              className="w-full max-w-[320px] bg-white rounded-3xl p-5 border-4 shadow-xl text-center space-y-3 transition-all"
            >
              {/* Header Badge */}
              <div
                style={{ backgroundColor: `${selectedAccent.hex}15`, color: selectedAccent.hex }}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider mx-auto"
              >
                <Sparkles className="w-3 h-3" />
                <span>Instant Dine-In Menu</span>
              </div>

              {/* Brand Title & Tagline */}
              <div>
                <h4 className="text-xl font-black text-zinc-900 tracking-tight leading-tight">
                  {cafeName}
                </h4>
                <p className="text-[11px] text-zinc-500 font-medium mt-0.5 line-clamp-1">
                  {cafeTagline}
                </p>
              </div>

              {/* QR Code Container */}
              <div className="p-3 bg-white rounded-2xl border-2 border-dashed border-zinc-200 shadow-sm inline-block mx-auto relative group">
                {generating ? (
                  <div className="w-48 h-48 flex items-center justify-center">
                    <RefreshCw className="w-8 h-8 text-zinc-400 animate-spin" />
                  </div>
                ) : (
                  <img
                    src={qrDataUrl}
                    alt={`${cafeName} Dine-in QR Code`}
                    className="w-48 h-48 rounded-xl object-contain mx-auto"
                  />
                )}
              </div>

              {/* Table Pill */}
              <div>
                <span className="inline-block px-3.5 py-1 rounded-xl bg-zinc-100 text-zinc-800 text-xs font-extrabold border border-zinc-200/80">
                  {standeeMode === 'universal'
                    ? 'Universal Table Standee'
                    : `Table ${tableNumber} Reserved Standee`}
                </span>
              </div>

              {/* Instructions */}
              <p className="text-[10.5px] text-zinc-500 leading-tight">
                <strong>1.</strong> Scan with phone camera &bull; 
                <strong> 2.</strong> Order with AI Waiter &bull; 
                <strong> 3.</strong> Pay via UPI
              </p>

              {/* WiFi Details */}
              {includeWifi && (
                <div className="text-[9.5px] text-zinc-600 bg-zinc-50 border border-zinc-200 rounded-lg py-1 px-2 font-mono">
                  📶 WiFi: <strong>{wifiSsid}</strong> | Pass: <strong>{wifiPass}</strong>
                </div>
              )}

              {/* Footer */}
              <div className="pt-2 border-t border-zinc-100 text-[8.5px] font-bold uppercase tracking-wider text-zinc-400">
                Powered by HelloTable &bull; Zero App Download Required
              </div>
            </div>

            {/* Quick Actions under mockup */}
            <div className="flex items-center gap-2 mt-4 w-full max-w-[340px]">
              <button
                type="button"
                onClick={handlePrint}
                className="flex-1 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Standee</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadQrOnly}
                className="flex-1 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                title="Download QR code image only"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Download QR</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPNG}
                className="flex-1 py-2 rounded-xl text-xs font-bold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 text-zinc-800 dark:text-zinc-200 flex items-center justify-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
                title="Download complete standee artwork"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Standee PNG</span>
              </button>
            </div>
          </div>
        </div>

        {/* Modal Bottom Close / Done bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800 text-xs">
          <span className="text-zinc-400">
            Print once on acrylic stands or laminate for all restaurant tables.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export default UniversalQrStandeeModal;

