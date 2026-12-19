const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { INITIAL_STORE, DEFAULT_PACK_SIZES } = require('./data/seed');

// Lightweight .env loader (no external dependency required)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const PORT = Number(process.env.PORT || 4100);
const ADMIN_PIN = String(process.env.ADMIN_PIN || '1234');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : __dirname.includes('hbuilds')
    ? path.join(os.homedir(), 'freshpickhub-data')
    : path.join(__dirname, 'data');
const UPLOAD_DIR = __dirname.includes('hbuilds') || process.env.DATA_DIR
  ? path.join(DATA_DIR, 'uploads')
  : path.join(__dirname, 'public', 'uploads');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

function loadStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const legacyStore = path.join(__dirname, 'data', 'store.json');
  if (!fs.existsSync(STORE_FILE) && legacyStore !== STORE_FILE && fs.existsSync(legacyStore)) {
    fs.copyFileSync(legacyStore, STORE_FILE);
  }
  if (!fs.existsSync(STORE_FILE)) {
    fs.writeFileSync(STORE_FILE, JSON.stringify(INITIAL_STORE, null, 2), 'utf8');
    return JSON.parse(JSON.stringify(INITIAL_STORE));
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    let changed = false;
    if (parsed.settings) {
      if (!Array.isArray(parsed.settings.deliveryDays) || parsed.settings.deliveryDays.length === 0) {
        parsed.settings.deliveryDays = [6, 0];
        changed = true;
      }
      if (parsed.settings.deliveryRadiusKm === undefined || parsed.settings.deliveryRadiusKm === null) {
        parsed.settings.deliveryRadiusKm = 5;
        changed = true;
      }
      if (!parsed.settings.estimatedDelivery || parsed.settings.estimatedDelivery === '2 - 4 Days') {
        parsed.settings.estimatedDelivery = 'Saturday & Sunday';
        changed = true;
      }
    }
    if (Array.isArray(parsed.products)) {
      for (const p of parsed.products) {
        if (typeof p.image === 'string' && p.image.startsWith('/images/') && p.image.endsWith('.svg')) {
          const jpgRel = p.image.replace(/\.svg$/i, '.jpg');
          if (fs.existsSync(path.join(__dirname, 'public', jpgRel.replace(/^\/+/, '')))) {
            p.image = jpgRel;
            changed = true;
          }
        }
      }
    }
    if (changed) fs.writeFileSync(STORE_FILE, JSON.stringify(parsed, null, 2), 'utf8');
    return parsed;
  } catch {
    return JSON.parse(JSON.stringify(INITIAL_STORE));
  }
}

let store = loadStore();

function saveStore() {
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return '91' + digits;
  return digits;
}

function formatTimeNow() {
  return new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeEstimatedDelivery(settings) {
  const days = Array.isArray(settings?.deliveryDays) && settings.deliveryDays.length
    ? settings.deliveryDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : [6, 0];
  if (days.length === 0) return String(settings?.estimatedDelivery || 'Saturday & Sunday');

  // Compute in IST (UTC+5:30) so Indian store delivery dates are always accurate
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let nextDateLabel = '';
  for (let offset = 0; offset < 7; offset++) {
    const d = new Date(istNow.getTime() + offset * 86400000);
    const dow = d.getUTCDay();
    if (days.includes(dow)) {
      const dateStr = `${dayNames[dow]}, ${d.getUTCDate()} ${monthNames[d.getUTCMonth()]}`;
      nextDateLabel = offset === 0 ? `Today (${dateStr})` : offset === 1 ? `Tomorrow (${dateStr})` : dateStr;
      break;
    }
  }
  const custom = String(settings?.estimatedDelivery || '').trim();
  if (custom && custom !== '2 - 4 Days') {
    return nextDateLabel ? `${nextDateLabel} · ${custom}` : custom;
  }
  const summary = days.length === 7 ? 'Daily' : days.map((d) => dayNames[d]).join(' & ');
  return nextDateLabel ? `${nextDateLabel} · ${summary} Only` : `${summary} Delivery`;
}

function logBotEvent(entry) {
  store.botLogs = store.botLogs || [];
  store.botLogs.unshift({
    id: 'log-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    at: new Date().toISOString(),
    ...entry,
  });
  if (store.botLogs.length > 60) store.botLogs = store.botLogs.slice(0, 60);
  saveStore();
}

async function resolveWhatsMsgSessionId(base, sessionOrName, apiKey) {
  const raw = String(sessionOrName || '').trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    return raw;
  }
  const res = await fetch(`${base}/api/sessions`, {
    headers: { 'x-api-key': apiKey },
  });
  if (!res.ok) return raw;
  const list = await res.json().catch(() => []);
  if (Array.isArray(list)) {
    const match = list.find((s) => s.name === raw || s.id === raw);
    if (match && match.id) return match.id;
  }
  return raw;
}

function formatChatId(toRecipient) {
  const raw = String(toRecipient || '').trim();
  if (!raw) return { chatId: '', logPhone: '' };
  if (raw.includes('@')) {
    return { chatId: raw, logPhone: raw.split('@')[0] };
  }
  const phone = normalizePhone(raw);
  return { chatId: phone ? `${phone}@c.us` : '', logPhone: phone };
}

async function sendWhatsAppText(toPhone, text) {
  const { chatId, logPhone: phone } = formatChatId(toPhone);
  const { whatsmsgBaseUrl, whatsmsgSessionId, whatsmsgApiKey } = store.settings;
  if (!chatId) return { sent: false, reason: 'Missing recipient phone' };
  if (!whatsmsgBaseUrl || !whatsmsgSessionId || !whatsmsgApiKey) {
    logBotEvent({
      direction: 'outbound_skipped',
      phone,
      text,
      reason: 'WhatsMsg credentials not configured',
    });
    return { sent: false, skipped: true, reason: 'WhatsMsg credentials not configured in Admin Settings' };
  }

  const base = whatsmsgBaseUrl.replace(/\/+$/, '').replace(/\/api$/i, '');
  try {
    const sessionId = await resolveWhatsMsgSessionId(base, whatsmsgSessionId, whatsmsgApiKey);
    const url = `${base}/api/sessions/${encodeURIComponent(sessionId)}/messages/send-text`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': whatsmsgApiKey,
      },
      body: JSON.stringify({ chatId, text }),
    });
    const data = await res.json().catch(() => ({}));
    logBotEvent({
      direction: 'outbound',
      phone,
      text,
      ok: res.ok,
      status: res.status,
      reason: res.ok ? undefined : (data?.message || res.statusText),
    });
    return {
      sent: res.ok,
      status: res.status,
      data,
      reason: res.ok ? undefined : (Array.isArray(data?.message) ? data.message.join(', ') : (data?.message || res.statusText)),
    };
  } catch (err) {
    logBotEvent({
      direction: 'outbound_error',
      phone,
      text,
      error: err.message,
    });
    return { sent: false, error: err.message };
  }
}

async function sendWhatsAppImage(toPhone, imagePathOrUrl, caption) {
  const { chatId, logPhone: phone } = formatChatId(toPhone);
  const { whatsmsgBaseUrl, whatsmsgSessionId, whatsmsgApiKey } = store.settings;
  if (!chatId || !whatsmsgBaseUrl || !whatsmsgSessionId || !whatsmsgApiKey || !imagePathOrUrl) {
    return { sent: false, skipped: true };
  }
  const imgStr = String(imagePathOrUrl).trim();
  if (imgStr.toLowerCase().endsWith('.svg')) {
    return { sent: false, skipped: true, reason: 'SVG skipped for WhatsApp image' };
  }

  const base = whatsmsgBaseUrl.replace(/\/+$/, '').replace(/\/api$/i, '');
  const payload = {
    chatId,
    caption: String(caption || '').slice(0, 1024),
  };

  if (imgStr.startsWith('/uploads/') || imgStr.startsWith('/images/')) {
    const filePath = imgStr.startsWith('/uploads/')
      ? [path.join(UPLOAD_DIR, path.basename(imgStr)), path.join(__dirname, 'public', imgStr.replace(/^\/+/, ''))].find((p) => fs.existsSync(p))
      : path.join(__dirname, 'public', imgStr.replace(/^\/+/, ''));
    if (!filePath || !fs.existsSync(filePath)) return { sent: false, reason: 'Local upload not found' };
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
    payload.mimetype = mimeMap[ext] || 'image/jpeg';
    payload.filename = path.basename(filePath);
    payload.base64 = fs.readFileSync(filePath).toString('base64');
  } else if (/^https?:\/\//i.test(imgStr)) {
    payload.url = imgStr;
  } else {
    return { sent: false, skipped: true };
  }

  try {
    const sessionId = await resolveWhatsMsgSessionId(base, whatsmsgSessionId, whatsmsgApiKey);
    const url = `${base}/api/sessions/${encodeURIComponent(sessionId)}/messages/send-image`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': whatsmsgApiKey,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    logBotEvent({
      direction: 'outbound_image',
      phone,
      text: caption,
      ok: res.ok,
      status: res.status,
      reason: res.ok ? undefined : (data?.message || res.statusText),
    });
    return { sent: res.ok, status: res.status, data };
  } catch (err) {
    return { sent: false, error: err.message };
  }
}

const ORDER_STATUS_META = {
  confirmed: { label: 'Order Confirmed', detail: 'Your order has been confirmed' },
  packing: { label: 'Packing & Quality Check', detail: 'Freshly sealed in food-grade pack' },
  out_for_delivery: { label: 'Out for Delivery', detail: 'Your order is on the way' },
  delivered: { label: 'Delivered', detail: 'Order delivered. Enjoy FreshPick Hub!' },
};

function buildBotReply(rawText, fromRef) {
  const text = String(rawText || '').trim();
  const lower = text.toLowerCase();
  const cur = store.settings.currency || '₹';
  const baseUrl = (store.settings.publicUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');
  const refStr = String(fromRef || '').trim();
  const phoneNorm = refStr.includes('@') ? '' : normalizePhone(refStr);
  const latestOrder = store.orders.find(
    (o) => (phoneNorm && normalizePhone(o.phone) === phoneNorm) || (refStr && o.replyChatId === refStr),
  );
  const refParam = !refStr
    ? ''
    : refStr.includes('@lid')
      ? `replyTo=${encodeURIComponent(refStr)}`
      : `phone=${encodeURIComponent(refStr)}`;
  const storeLink = refParam ? `${baseUrl}/?${refParam}` : baseUrl;

  // 1. Order tracking by #PHxxxx or track / 3
  const orderMatch = text.match(/#?(PH\d{3,8})/i);
  if (orderMatch || lower === '3' || lower.includes('track') || lower.includes('order status')) {
    const targetNo = orderMatch ? orderMatch[1].toUpperCase() : null;
    const order = targetNo
      ? store.orders.find((o) => o.orderNo.toUpperCase() === targetNo)
      : latestOrder;

    if (!order) {
      return {
        intent: 'track_not_found',
        reply:
          `We couldn't find an active order${targetNo ? ' for #' + targetNo : ' for your number'}.\n\n` +
          `Tap below to browse our Dehydrated Fruits, Vegetable Powders & Fruit Powders:\n${storeLink}`,
      };
    }
    const statusLabel = (ORDER_STATUS_META[order.status] || { label: order.status }).label;
    const trackUrl = `${baseUrl}/?track=${encodeURIComponent(order.orderNo)}${refParam ? '&' + refParam : ''}`;
    return {
      intent: 'track_order',
      orderNo: order.orderNo,
      reply:
        `📦 *Order #${order.orderNo}*\n` +
        `Status: *${statusLabel}*\n` +
        `Total: ${cur}${order.total}\n` +
        `Est. Delivery: ${store.settings.estimatedDelivery}\n\n` +
        `Live Tracking & Map:\n${trackUrl}`,
    };
  }

  // 2. Offers (2 / offer / discount)
  if (lower === '2' || lower.includes('offer') || lower.includes('discount') || lower.includes('deal')) {
    const offers = store.products.filter((p) => p.inStock && p.isOffer).slice(0, 5);
    const lines = offers.map(
      (p, i) => `${i + 1}. *${p.name}* — ${cur}${p.basePrice} (100g) ${p.offerText ? '[' + p.offerText + ']' : ''}`,
    );
    return {
      intent: 'offers',
      products: offers,
      reply:
        `🎁 *Today's Special Offers*\n\n` +
        (lines.length ? lines.join('\n') : 'Fresh natural packs at best prices!') +
        `\n\nTap to customize pack size & order:\n${storeLink}&view=offers`,
    };
  }

  // 3. Budget / Smart Search (e.g. "under 200", "below 180", "< 150")
  const budgetMatch = lower.match(/(?:under|below|less than|upto|<=?)\s*(?:rs\.?|inr|₹)?\s*(\d+)/i);
  if (budgetMatch) {
    const maxPrice = Number(budgetMatch[1]);
    const matched = store.products.filter((p) => p.inStock && p.basePrice <= maxPrice).slice(0, 6);
    const lines = matched.map((p, i) => `${i + 1}. *${p.name}* — ${cur}${p.basePrice} (100g)`);
    return {
      intent: 'budget_search',
      maxPrice,
      products: matched,
      reply: matched.length
        ? `✨ *Top picks under ${cur}${maxPrice}:*\n\n${lines.join('\n')}\n\nOrder directly here:\n${storeLink}&q=${encodeURIComponent('under ' + maxPrice)}`
        : `No 100g packs found under ${cur}${maxPrice}. Browse all packs starting at ${cur}110:\n${storeLink}`,
    };
  }

  // 4. Exact / specific product name search (prioritize over generic category keywords)
  const isBareCategory = ['dehydrated fruits', 'vegetable powders', 'fruit powders', 'dehydrated', 'vegetables', 'fruits'].includes(lower);
  if (!isBareCategory && lower.length >= 3 && !['hi', 'hii', 'hello', 'hey', 'start', 'menu', '1'].includes(lower)) {
    const matched = store.products.filter(
      (p) =>
        p.inStock &&
        (p.name.toLowerCase().includes(lower) || p.description.toLowerCase().includes(lower)),
    );
    if (matched.length > 0) {
      const lines = matched.slice(0, 5).map((p, i) => `${i + 1}. *${p.name}* — ${cur}${p.basePrice} (100g)`);
      return {
        intent: 'product_search',
        products: matched,
        reply:
          `🔍 *Found ${matched.length} matching item(s):*\n\n` +
          lines.join('\n') +
          `\n\nTap to view & add to cart:\n${storeLink}&q=${encodeURIComponent(text)}`,
      };
    }
  }

  // 5. Category or keyword search
  const catKeywords = [
    { id: 'dehydrated-fruits', keys: ['dehydrated', 'slice', 'chips', 'dried fruit'] },
    { id: 'vegetable-powders', keys: ['vegetable', 'veg', 'palak', 'spinach', 'beetroot', 'moringa', 'tomato'] },
    { id: 'fruit-powders', keys: ['fruit powder', 'jamun', 'amla', 'banana'] },
  ];
  for (const ck of catKeywords) {
    if (ck.keys.some((k) => lower.includes(k))) {
      const cat = store.categories.find((c) => c.id === ck.id);
      const matched = store.products.filter((p) => p.inStock && p.categoryId === ck.id);
      const lines = matched.map((p, i) => `${i + 1}. *${p.name}* — ${cur}${p.basePrice} (100g)`);
      return {
        intent: 'category',
        categoryId: ck.id,
        products: matched,
        reply:
          `${cat ? cat.icon + ' *' + cat.name + '*' : 'Catalog'}\n\n` +
          lines.join('\n') +
          `\n\nChoose 100g / 250g / 500g / 1kg:\n${storeLink}&cat=${encodeURIComponent(ck.id)}`,
      };
    }
  }

  // 6. Default Welcome / Menu
  const trackLine = latestOrder
    ? `3️⃣ *Track My Order (#${latestOrder.orderNo})*\n` +
      `🚚 Live Tracking: ${baseUrl}/?track=${encodeURIComponent(latestOrder.orderNo)}${refParam ? '&' + refParam : ''}\n\n`
    : `3️⃣ *Track My Order*\n\n`;
  return {
    intent: 'welcome',
    reply:
      `${store.settings.welcomeMessage}\n\n` +
      `Reply with an option or tap the link below:\n` +
      `1️⃣ *Browse Menu* (Dehydrated Fruits, Veg & Fruit Powders)\n` +
      `2️⃣ *View Offers* (Special Discounts)\n` +
      trackLine +
      `💡 _Tip: You can also type "under 180" or "beetroot powder" for instant results!_\n\n` +
      `🛒 *Open Mini-Store:* ${storeLink}`,
  };
}

// Custom crisp SVG artwork generator per product
const SVG_PALETTES = {
  'df-mango': ['#f59e0b', '#d97706', '🥭', 'Alphonso Mango'],
  'df-pineapple': ['#eab308', '#ca8a04', '🍍', 'Pineapple Rings'],
  'df-strawberry': ['#ef4444', '#be123c', '🍓', 'Strawberry Slices'],
  'df-apple': ['#dc2626', '#991b1b', '🍎', 'Apple Chips'],
  'vp-beetroot': ['#be185d', '#831843', '🟣', 'Beetroot Powder'],
  'vp-spinach': ['#16a34a', '#14532d', '🥬', 'Spinach Powder'],
  'vp-moringa': ['#15803d', '#052e16', '🌿', 'Moringa Powder'],
  'vp-tomato': ['#ea580c', '#9a3412', '🍅', 'Tomato Powder'],
  'fp-mango': ['#f97316', '#c2410c', '🥭', 'Mango Powder'],
  'fp-banana': ['#84cc16', '#3f6212', '🍌', 'Banana Powder'],
  'fp-jamun': ['#7e22ce', '#4c1d95', '🫐', 'Jamun Powder'],
  'fp-amla': ['#65a30d', '#365314', '🍏', 'Amla Powder'],
};

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const activeAdminTokens = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, lockedUntil }
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function timingSafeMatch(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

app.post('/api/admin/login', (req, res) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  const now = Date.now();
  const rec = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
  if (rec.lockedUntil > now) {
    const mins = Math.ceil((rec.lockedUntil - now) / 60000);
    return res.status(429).json({ error: `Too many failed attempts. Try again in ${mins} min.` });
  }
  const pin = String(req.body?.pin || '');
  if (!timingSafeMatch(pin, ADMIN_PIN)) {
    rec.count += 1;
    if (rec.count >= 5) {
      rec.lockedUntil = now + 10 * 60 * 1000;
      rec.count = 0;
    }
    loginAttempts.set(ip, rec);
    return res.status(401).json({ error: 'Invalid Admin PIN.' });
  }
  loginAttempts.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  activeAdminTokens.set(token, now + TOKEN_TTL_MS);
  res.json({ token, expiresInMs: TOKEN_TTL_MS });
});

app.post('/api/admin/logout', (req, res) => {
  const token = String(req.headers['x-admin-token'] || '');
  if (token) activeAdminTokens.delete(token);
  res.json({ loggedOut: true });
});

function requireAdminPin(req, res, next) {
  if (!ADMIN_PIN) return next();
  const token = String(req.headers['x-admin-token'] || '');
  if (token) {
    const exp = activeAdminTokens.get(token);
    if (exp && exp > Date.now()) return next();
    if (exp) activeAdminTokens.delete(token);
    return res.status(401).json({ error: 'Session expired. Please login again.' });
  }
  const pin = String(req.headers['x-admin-pin'] || '');
  if (pin && timingSafeMatch(pin, ADMIN_PIN)) return next();
  return res.status(401).json({ error: 'Unauthorized. Please login.' });
}

// Product SVG artwork endpoint
app.get('/images/:slug.svg', (req, res) => {
  const slug = req.params.slug;
  const pal = SVG_PALETTES[slug] || ['#16a34a', '#065f46', '🌿', 'FreshPick Hub'];
  const [c1, c2, emoji, label] = pal;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 380">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="45%" r="50%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="600" height="380" fill="url(#g)"/>
  <circle cx="300" cy="170" r="150" fill="url(#glow)"/>
  <circle cx="110" cy="80" r="65" fill="#ffffff" fill-opacity="0.08"/>
  <circle cx="510" cy="300" r="95" fill="#ffffff" fill-opacity="0.08"/>
  <rect x="210" y="75" width="180" height="180" rx="44" fill="#ffffff" fill-opacity="0.18" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>
  <text x="300" y="185" font-size="92" text-anchor="middle" dominant-baseline="middle">${emoji}</text>
  <rect x="145" y="280" width="310" height="44" rx="22" fill="#0f172a" fill-opacity="0.35"/>
  <text x="300" y="308" font-family="system-ui,-apple-system,sans-serif" font-size="20" font-weight="700" fill="#ffffff" text-anchor="middle">${label}</text>
</svg>`;
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(svg);
});

// Public Storefront API
app.get('/api/store', (req, res) => {
  const { whatsmsgApiKey, ...safeSettings } = store.settings;
  res.json({
    settings: {
      ...safeSettings,
      whatsmsgConnected: Boolean(whatsmsgApiKey && store.settings.whatsmsgSessionId),
    },
    categories: store.categories,
    addons: store.addons,
    products: store.products.filter((p) => p.inStock),
  });
});

// Public Smart Chat / Bot Endpoint (powers in-app WhatsApp chat search)
app.post('/api/chat', (req, res) => {
  const { message, phone } = req.body || {};
  const result = buildBotReply(message, phone);
  res.json(result);
});

// Public Reverse Geocode Proxy (OpenStreetMap Nominatim) for Checkout "Use My Location"
app.get('/api/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Valid lat and lng are required.' });
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 6500);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&addressdetails=1`;
    const r = await fetch(url, {
      signal: ac.signal,
      headers: {
        'User-Agent': 'FreshPickHub/1.0 (https://freshpickhub.in)',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!r.ok) return res.status(502).json({ error: 'Reverse geocode failed.' });
    const data = await r.json();
    const a = data.address || {};
    const locality = a.neighbourhood || a.suburb || a.residential || a.hamlet || '';
    const city = a.city || a.town || a.village || a.county || a.state_district || '';
    const parts = [
      [a.house_number, a.road].filter(Boolean).join(' '),
      locality,
      city,
      a.state,
      a.postcode,
    ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
    const address = parts.length >= 2 ? parts.join(', ') : (data.display_name || '');
    res.json({ address, lat, lng });
  } catch (err) {
    res.status(502).json({ error: err.message || 'Reverse geocode timeout' });
  } finally {
    clearTimeout(timer);
  }
});

// Create Order + Auto WhatsApp Confirmation
app.post('/api/orders', async (req, res) => {
  const { customerName, phone, address, paymentMethod, note, items, lat, lng, replyChatId } = req.body || {};
  if (!customerName || !phone || !address || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Name, phone, delivery address, and at least 1 item are required.' });
  }

  let subtotal = 0;
  const cleanItems = [];
  for (const item of items) {
    const product = store.products.find((p) => p.id === item.productId);
    if (!product) continue;
    const sizeObj = (product.sizes || DEFAULT_PACK_SIZES).find((s) => s.id === item.sizeId) || DEFAULT_PACK_SIZES[0];
    const addonObjs = (item.addonIds || [])
      .map((aid) => store.addons.find((a) => a.id === aid))
      .filter(Boolean);
    const addonSum = addonObjs.reduce((acc, a) => acc + Number(a.price || 0), 0);
    const mult = Number(store.settings.packMultipliers?.[sizeObj.id] ?? sizeObj.multiplier ?? 1);
    const packBase = sizeObj.price != null ? Number(sizeObj.price) : Math.round(Number(product.basePrice) * mult);
    const unitPrice = Math.round(packBase + addonSum);
    const qty = Math.max(1, Number(item.qty || 1));
    subtotal += unitPrice * qty;
    cleanItems.push({
      productId: product.id,
      name: product.name,
      sizeLabel: sizeObj.label,
      addons: addonObjs.map((a) => a.label),
      unitPrice,
      qty,
      image: product.image,
    });
  }

  if (cleanItems.length === 0) {
    return res.status(400).json({ error: 'No valid products found in cart.' });
  }

  const freeAbove = Number(store.settings.freeDeliveryAbove || 499);
  const fee = subtotal >= freeAbove ? 0 : Number(store.settings.deliveryFee || 40);
  const total = subtotal + fee;
  const orderNo = 'PH' + Math.floor(1000 + Math.random() * 9000);
  const cleanPhone = normalizePhone(phone);

  const sLat = Number(store.settings.storeLat || 26.6422345);
  const sLng = Number(store.settings.storeLng || 84.9121522);
  const customerLat = Number.isFinite(Number(lat)) && lat !== null ? Number(lat) : +(sLat + 0.012).toFixed(6);
  const customerLng = Number.isFinite(Number(lng)) && lng !== null ? Number(lng) : +(sLng + 0.028).toFixed(6);

  const distKm = haversineKm(sLat, sLng, customerLat, customerLng);
  const maxRadiusKm = Number(store.settings.deliveryRadiusKm ?? 5);
  if (maxRadiusKm > 0 && distKm > maxRadiusKm) {
    return res.status(400).json({
      error: `Delivery is only available within ${maxRadiusKm} km of ${store.settings.storeName || 'our store'}. Your pinned location is ${distKm.toFixed(1)} km away.`,
    });
  }

  const estimatedDelivery = computeEstimatedDelivery(store.settings);

  const order = {
    orderNo,
    customerName: String(customerName).trim(),
    phone: cleanPhone,
    replyChatId: replyChatId ? String(replyChatId).trim() : null,
    address: String(address).trim(),
    paymentMethod: paymentMethod === 'online' ? 'online' : 'cod',
    note: String(note || '').trim(),
    items: cleanItems,
    subtotal,
    deliveryFee: fee,
    total,
    estimatedDelivery,
    distanceKm: +distKm.toFixed(2),
    status: 'confirmed',
    customerLat,
    customerLng,
    riderProgress: 0,
    timeline: [
      {
        step: 'confirmed',
        label: ORDER_STATUS_META.confirmed.label,
        detail: ORDER_STATUS_META.confirmed.detail,
        time: formatTimeNow(),
      },
    ],
    createdAt: new Date().toISOString(),
  };

  store.orders.unshift(order);
  saveStore();

  const cur = store.settings.currency || '₹';
  const brand = store.settings.storeName || 'FreshPick Hub';
  const baseUrl = (store.settings.publicUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');
  const itemLines = cleanItems.map((i) => `• ${i.name} (${i.sizeLabel}) × ${i.qty} = ${cur}${i.unitPrice * i.qty}`).join('\n');
  const waMsg =
    `✅ *${brand} — Order Confirmed! #${order.orderNo}*\n` +
    `Thank you, ${order.customerName}!\n\n` +
    `${itemLines}\n\n` +
    `Total: *${cur}${order.total}* (${order.paymentMethod === 'online' ? 'Online UPI' : 'Cash on Delivery'})\n` +
    `Est. Delivery: ${estimatedDelivery}\n\n` +
    `Track Live Order:\n${baseUrl}/?track=${encodeURIComponent(order.orderNo)}`;

  const waTarget = order.replyChatId || cleanPhone;
  const waResult = await sendWhatsAppText(waTarget, waMsg);
  if (store.settings.adminWhatsapp) {
    await sendWhatsAppText(
      store.settings.adminWhatsapp,
      `🛎️ *[${brand}] New Order #${order.orderNo}*\nCustomer: ${order.customerName} (${cleanPhone})\nTotal: ${cur}${order.total}\nAddress: ${order.address}`,
    );
  }

  res.status(201).json({ order, whatsapp: waResult });
});

// Track Latest Order by Phone or ReplyTo JID
app.get('/api/orders/latest', (req, res) => {
  const phoneNorm = normalizePhone(req.query.phone || '');
  const replyTo = String(req.query.replyTo || '').trim();
  if (!phoneNorm && !replyTo) return res.status(404).json({ error: 'No customer reference' });
  const order = store.orders.find(
    (o) => (phoneNorm && normalizePhone(o.phone) === phoneNorm) || (replyTo && o.replyChatId === replyTo),
  );
  if (!order) return res.status(404).json({ error: 'No active order found' });
  res.json({
    order,
    storeLocation: {
      lat: Number(store.settings.storeLat || 26.6422345),
      lng: Number(store.settings.storeLng || 84.9121522),
      name: store.settings.storeName,
    },
  });
});

// Track Order by Order Number
app.get('/api/orders/:orderNo', (req, res) => {
  const target = String(req.params.orderNo || '').replace(/^#/, '').toUpperCase();
  const order = store.orders.find((o) => o.orderNo.toUpperCase() === target);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({
    order,
    storeLocation: {
      lat: Number(store.settings.storeLat || 26.6422345),
      lng: Number(store.settings.storeLng || 84.9121522),
      name: store.settings.storeName,
    },
  });
});

// WhatsMsg Incoming Webhook Endpoint
app.post('/api/webhook/whatsmsg', async (req, res) => {
  const body = req.body || {};
  const event = body.event || body.type || 'message.received';
  if (event && !String(event).includes('message')) {
    return res.json({ ignored: true, event });
  }
  const payload = body.payload || body.data || body;
  const fromMe = Boolean(payload.fromMe || payload.isFromMe);
  if (fromMe) return res.json({ ignored: true, reason: 'fromMe' });

  const rawFrom = String(payload.chatId || payload.from || payload.sender || body.from || '').trim();
  const fromPhone = rawFrom.split('@')[0];
  const replyTarget = rawFrom.includes('@') ? rawFrom : normalizePhone(fromPhone);
  const msgText = payload.body || payload.text || payload.message?.text || body.text || '';

  if (!fromPhone || !msgText) {
    return res.json({ ignored: true, reason: 'Missing from or text' });
  }

  logBotEvent({ direction: 'inbound', phone: fromPhone, text: msgText });
  const linkRef = rawFrom.endsWith('@lid') ? rawFrom : normalizePhone(fromPhone);
  const bot = buildBotReply(msgText, linkRef);

  const imageResults = [];
  if (Array.isArray(bot.products) && bot.products.length > 0) {
    const cur = store.settings.currency || '₹';
    const baseUrl = (store.settings.publicUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');
    const qParam = linkRef.includes('@lid') ? `replyTo=${encodeURIComponent(linkRef)}` : `phone=${encodeURIComponent(linkRef)}`;
    for (const p of bot.products.slice(0, 3)) {
      if (!p.image || String(p.image).toLowerCase().endsWith('.svg')) continue;
      const cap =
        `*${p.name}*\n` +
        `${cur}${p.basePrice} / 100g${p.offerText ? ' · ' + p.offerText : ''}\n` +
        `${p.description || ''}\n\n` +
        `Order in Store:\n${baseUrl}/?${qParam}&q=${encodeURIComponent(p.name)}`;
      const imgRes = await sendWhatsAppImage(replyTarget, p.image, cap);
      imageResults.push({ productId: p.id, ...imgRes });
    }
  }

  const anyImageSent = imageResults.some((r) => r.sent);
  const skipDuplicateText = anyImageSent && bot.intent === 'product_search' && bot.products && bot.products.length <= 3;
  const sent = skipDuplicateText ? { sent: true, skippedText: true } : await sendWhatsAppText(replyTarget, bot.reply);

  res.json({ ok: true, intent: bot.intent, reply: bot.reply, whatsapp: sent, images: imageResults });
});

// Admin APIs
app.get('/api/admin/overview', requireAdminPin, (req, res) => {
  res.json({
    settings: store.settings,
    categories: store.categories,
    addons: store.addons,
    products: store.products,
    orders: store.orders,
    botLogs: store.botLogs || [],
  });
});

app.put('/api/admin/settings', requireAdminPin, (req, res) => {
  const incoming = req.body || {};
  const cleanDays = Array.isArray(incoming.deliveryDays)
    ? incoming.deliveryDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    : store.settings.deliveryDays || [6, 0];
  const rawRadius = incoming.deliveryRadiusKm !== undefined ? Number(incoming.deliveryRadiusKm) : Number(store.settings.deliveryRadiusKm ?? 5);
  store.settings = {
    ...store.settings,
    ...incoming,
    deliveryFee: Number(incoming.deliveryFee ?? store.settings.deliveryFee),
    freeDeliveryAbove: Number(incoming.freeDeliveryAbove ?? store.settings.freeDeliveryAbove),
    deliveryDays: cleanDays.length ? cleanDays : [6, 0],
    deliveryRadiusKm: Number.isFinite(rawRadius) && rawRadius >= 0 ? rawRadius : 5,
    storeLat: Number(incoming.storeLat ?? store.settings.storeLat ?? 26.6422345),
    storeLng: Number(incoming.storeLng ?? store.settings.storeLng ?? 84.9121522),
  };
  saveStore();
  res.json({ settings: store.settings });
});

app.post('/api/admin/upload', requireAdminPin, (req, res) => {
  const { filename, dataUrl } = req.body || {};
  if (!dataUrl || typeof dataUrl !== 'string') {
    return res.status(400).json({ error: 'Image dataUrl is required.' });
  }
  const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) {
    return res.status(400).json({ error: 'Only PNG, JPG, WebP, or SVG images are supported.' });
  }
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image must be 2MB or smaller.' });
  }
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const safeBase = String(filename || 'product')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'product';
  const outName = `${Date.now().toString(36)}-${safeBase}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, outName), buf);
  res.status(201).json({ url: `/uploads/${outName}` });
});

app.post('/api/admin/products', requireAdminPin, (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.categoryId || !b.basePrice) {
    return res.status(400).json({ error: 'Product name, categoryId, and basePrice are required.' });
  }
  const id = 'prod-' + Date.now().toString(36);
  const mults = store.settings.packMultipliers || { '100g': 1, '250g': 2.3, '500g': 4.2, '1kg': 7.8 };
  const cleanSizes = Array.isArray(b.sizes) && b.sizes.length
    ? b.sizes.map((s) => ({
        id: String(s.id),
        label: String(s.label || s.id),
        multiplier: Number(s.multiplier ?? mults[s.id] ?? 1),
        ...(s.price != null && Number(s.price) > 0 ? { price: Number(s.price) } : {}),
      }))
    : DEFAULT_PACK_SIZES.map((s) => ({ ...s, multiplier: Number(mults[s.id] ?? s.multiplier) }));
  const product = {
    id,
    categoryId: b.categoryId,
    name: String(b.name).trim(),
    description: String(b.description || '').trim(),
    basePrice: Number(b.basePrice),
    mrp: Number(b.mrp || b.basePrice),
    popular: Boolean(b.popular),
    isOffer: Boolean(b.isOffer),
    offerText: String(b.offerText || '').trim(),
    image: String(b.image || '/images/vp-moringa.svg').trim(),
    sizes: cleanSizes,
    inStock: b.inStock !== false,
  };
  store.products.unshift(product);
  saveStore();
  res.status(201).json({ product });
});

app.put('/api/admin/products/:id', requireAdminPin, (req, res) => {
  const idx = store.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Product not found' });
  const b = req.body || {};
  const mults = store.settings.packMultipliers || { '100g': 1, '250g': 2.3, '500g': 4.2, '1kg': 7.8 };
  const updatedSizes = Array.isArray(b.sizes) && b.sizes.length
    ? b.sizes.map((s) => ({
        id: String(s.id),
        label: String(s.label || s.id),
        multiplier: Number(s.multiplier ?? mults[s.id] ?? 1),
        ...(s.price != null && Number(s.price) > 0 ? { price: Number(s.price) } : {}),
      }))
    : store.products[idx].sizes;
  store.products[idx] = {
    ...store.products[idx],
    ...b,
    sizes: updatedSizes,
    basePrice: Number(b.basePrice ?? store.products[idx].basePrice),
    mrp: Number(b.mrp ?? store.products[idx].mrp),
  };
  saveStore();
  res.json({ product: store.products[idx] });
});

app.put('/api/admin/addons', requireAdminPin, (req, res) => {
  const list = req.body?.addons;
  if (!Array.isArray(list)) return res.status(400).json({ error: 'addons array is required.' });
  store.addons = list
    .filter((a) => a && a.label)
    .map((a) => ({
      id: String(a.id || a.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'addon-' + Date.now()),
      label: String(a.label).trim(),
      price: Math.max(0, Number(a.price || 0)),
    }));
  saveStore();
  res.json({ addons: store.addons });
});

app.delete('/api/admin/products/:id', requireAdminPin, (req, res) => {
  const before = store.products.length;
  store.products = store.products.filter((p) => p.id !== req.params.id);
  if (store.products.length === before) return res.status(404).json({ error: 'Product not found' });
  saveStore();
  res.json({ deleted: true });
});

app.post('/api/admin/categories', requireAdminPin, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Category name is required.' });
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'cat-' + Date.now().toString(36);
  const id = store.categories.some((c) => c.id === slug) ? `${slug}-${Date.now().toString(36).slice(-3)}` : slug;
  const cat = {
    id,
    name,
    icon: String(req.body?.icon || '').trim(),
    sortOrder: Number(req.body?.sortOrder ?? store.categories.length + 1),
  };
  store.categories.push(cat);
  store.categories.sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
  saveStore();
  res.status(201).json({ category: cat });
});

app.put('/api/admin/categories/:id', requireAdminPin, (req, res) => {
  const idx = store.categories.findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Category not found' });
  const b = req.body || {};
  store.categories[idx] = {
    ...store.categories[idx],
    name: b.name ? String(b.name).trim() : store.categories[idx].name,
    sortOrder: b.sortOrder != null ? Number(b.sortOrder) : store.categories[idx].sortOrder,
  };
  store.categories.sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
  saveStore();
  res.json({ category: store.categories[idx] });
});

app.delete('/api/admin/categories/:id', requireAdminPin, (req, res) => {
  const used = store.products.some((p) => p.categoryId === req.params.id);
  if (used) {
    return res.status(400).json({ error: 'Cannot delete category while products belong to it. Edit or delete those products first.' });
  }
  const before = store.categories.length;
  store.categories = store.categories.filter((c) => c.id !== req.params.id);
  if (store.categories.length === before) return res.status(404).json({ error: 'Category not found' });
  saveStore();
  res.json({ deleted: true });
});

app.patch('/api/admin/orders/:orderNo/status', requireAdminPin, async (req, res) => {
  const target = String(req.params.orderNo || '').toUpperCase();
  const order = store.orders.find((o) => o.orderNo.toUpperCase() === target);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const status = req.body?.status;
  if (!ORDER_STATUS_META[status]) {
    return res.status(400).json({ error: 'Invalid status. Use confirmed, packing, out_for_delivery, or delivered.' });
  }

  order.status = status;
  const defaultProg = { confirmed: 0, packing: 0.08, out_for_delivery: 0.55, delivered: 1 };
  order.riderProgress =
    req.body?.riderProgress != null ? Math.max(0, Math.min(1, Number(req.body.riderProgress))) : defaultProg[status];
  if (!order.timeline.some((t) => t.step === status)) {
    order.timeline.push({
      step: status,
      label: ORDER_STATUS_META[status].label,
      detail: ORDER_STATUS_META[status].detail,
      time: formatTimeNow(),
    });
  }
  saveStore();

  const brand = store.settings.storeName || 'FreshPick Hub';
  const baseUrl = (store.settings.publicUrl || `http://localhost:${PORT}`).replace(/\/+$/, '');
  const waText =
    `🚚 *${brand} — Order #${order.orderNo} Update*\n` +
    `Status: *${ORDER_STATUS_META[status].label}*\n` +
    `${ORDER_STATUS_META[status].detail}\n\n` +
    `Track Live: ${baseUrl}/?track=${encodeURIComponent(order.orderNo)}`;

  const whatsapp = await sendWhatsAppText(order.replyChatId || order.phone, waText);
  res.json({ order, whatsapp });
});

app.patch('/api/admin/orders/:orderNo/rider', requireAdminPin, (req, res) => {
  const target = String(req.params.orderNo || '').toUpperCase();
  const order = store.orders.find((o) => o.orderNo.toUpperCase() === target);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const prog = Number(req.body?.riderProgress);
  if (!Number.isFinite(prog)) return res.status(400).json({ error: 'riderProgress (0..1) required' });
  order.riderProgress = Math.max(0, Math.min(1, prog));
  saveStore();
  res.json({ order });
});

app.post('/api/admin/bot-test', requireAdminPin, (req, res) => {
  const { message, phone } = req.body || {};
  const result = buildBotReply(message || 'hi', phone || '919876543210');
  res.json(result);
});

app.post('/api/admin/whatsmsg-test', requireAdminPin, async (req, res) => {
  const { phone, text } = req.body || {};
  if (!phone || !text) return res.status(400).json({ error: 'phone and text are required' });
  const result = await sendWhatsAppText(phone, text);
  res.json(result);
});

app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => {
  console.log(`WhatsApp Automation Bot & Store running on http://localhost:${PORT}`);
});
