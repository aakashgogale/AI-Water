/**
 * Smarter Menu Search — typo-tolerant, Indian phonetic & Hinglish/Hindi aware, with dynamic
 * menu-driven quick suggestions and per-restaurant recent searches. Zero external dependencies.
 */

const RECENT_PREFIX = 'ht.recentSearches.';
const MAX_RECENT = 6;

// --------------------------------------------------------------------------- Devanagari -> Latin

const DEVANAGARI_CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ड़: 'r', ढ़: 'rh',
  क़: 'k', ख़: 'kh', ग़: 'g', ज़: 'z', फ़: 'f',
};

const DEVANAGARI_VOWELS = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo',
  ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o',
};

const DEVANAGARI_MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ॉ': 'o', 'ॅ': 'e', 'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '',
};

export function transliterateHindi(text) {
  const src = String(text || '');
  if (!/[\u0900-\u097F]/.test(src)) return src;
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1] || '';
    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      // Add inherent 'a' unless followed by a vowel matra or virama (anusvara ं / chandrabindu ँ keep the inherent 'a': ठंडा -> thanda)
      const isVowelMatra = Object.prototype.hasOwnProperty.call(DEVANAGARI_MATRAS, next) && !['ं', 'ँ', 'ः'].includes(next);
      const nextIsDevanagari = /[\u0900-\u097F]/.test(next);
      if (!isVowelMatra && nextIsDevanagari && next !== '्') {
        out += 'a';
      }
    } else if (DEVANAGARI_VOWELS[ch]) {
      out += DEVANAGARI_VOWELS[ch];
    } else if (Object.prototype.hasOwnProperty.call(DEVANAGARI_MATRAS, ch)) {
      out += DEVANAGARI_MATRAS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

// --------------------------------------------------------------------------- Normalization & Phonetics

export function normalizeText(text) {
  return transliterateHindi(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text) {
  const norm = normalizeText(text);
  return norm ? norm.split(' ').filter(Boolean) : [];
}

/**
 * Indian-English / Hinglish phonetic folding:
 * "panir" / "paneer" / "panner" -> "panir"
 * "coffee" / "cofee" / "koffee" -> "kofi"
 * "pizza" / "piza" -> "pija"
 * "cappuccino" / "capucino" -> "kapukino"
 */
export function phoneticFold(word) {
  let s = normalizeText(word).replace(/\s+/g, '');
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/chh/g, 'ch')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/zh|z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/ee|ea|ie|ei/g, 'i')
    .replace(/oo|ou|ue/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ai|ae/g, 'e')
    .replace(/au|aw/g, 'o')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');
  // Strip trailing silent 'e' on longer words ("cofe" == "cof", "chese" == "ches")
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  return s;
}

/** Damerau-Levenshtein edit distance (treats adjacent swaps like "briyani"/"biryani" as 1 edit). */
export function editDistance(a, b) {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function maxTypoDistance(len) {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  return 2;
}

// --------------------------------------------------------------------------- Hindi / Hinglish & Mood Synonyms

const SYNONYM_GROUPS = [
  {
    triggers: ['thanda', 'thandi', 'thand', 'chilled', 'cool', 'baraf', 'colddrink', 'coldrink', 'cold'],
    label: 'cold drinks & chilled items',
    expands: [
      'cold', 'iced', 'ice', 'chilled', 'shake', 'milkshake', 'smoothie', 'mojito', 'cooler',
      'lemonade', 'frappe', 'boba', 'soda', 'cola', 'coke', 'pepsi', 'sprite', 'fanta',
      'lassi', 'juice', 'mocktail', 'slush', 'drink', 'beverage', 'beverages', 'ice cream',
      'kulfi', 'falooda', 'sundae', 'affogato', 'tonic', 'ginger ale',
    ],
  },
  {
    triggers: ['garam', 'garm', 'warm', 'hot'],
    label: 'hot drinks & warm dishes',
    expands: [
      'hot', 'chai', 'tea', 'coffee', 'latte', 'cappuccino', 'espresso', 'americano', 'mocha',
      'hot chocolate', 'soup', 'maggi', 'noodles', 'paratha', 'samosa', 'pakora', 'kadak',
    ],
  },
  {
    triggers: ['peena', 'pine', 'peene', 'sharbat', 'drinks', 'drink', 'beverage', 'beverages'],
    label: 'drinks & beverages',
    expands: [
      'drink', 'drinks', 'beverage', 'beverages', 'coffee', 'tea', 'chai', 'shake', 'milkshake',
      'juice', 'mojito', 'cooler', 'lassi', 'soda', 'coke', 'pepsi', 'water', 'mocktail',
      'smoothie', 'frappe', 'lemonade', 'latte', 'cappuccino', 'espresso', 'americano', 'mocha',
    ],
  },
  {
    triggers: ['meetha', 'mitha', 'mithai', 'meethi', 'sweet', 'sweets', 'dessert', 'desserts'],
    label: 'desserts & sweet treats',
    expands: [
      'dessert', 'desserts', 'sweet', 'cake', 'brownie', 'pastry', 'waffle', 'pancake', 'muffin',
      'cookie', 'donut', 'doughnut', 'ice cream', 'gulab jamun', 'rasmalai', 'halwa', 'kulfi',
      'tiramisu', 'cheesecake', 'choco', 'chocolate', 'sundae', 'truffle', 'fudge', 'cupcake',
      'pudding', 'kheer', 'jalebi', 'rabri', 'croissant', 'nutella', 'biscoff',
    ],
  },
  {
    triggers: ['teekha', 'tikha', 'teekhi', 'chatpata', 'masaledar', 'mirchi', 'mirch', 'spicy'],
    label: 'spicy & bold flavours',
    spiceBoost: ['hot', 'medium'],
    expands: [
      'spicy', 'peri peri', 'chilli', 'chili', 'schezwan', 'szechuan', 'jalapeno', 'masala',
      'tandoori', 'tikka', 'kadhai', 'kolhapuri', 'pepper', 'arrabbiata', 'fiery', 'chaat',
      'bhel', 'achari', 'angara', 'hot', 'sriracha', 'wasabi', 'paprika',
    ],
  },
  {
    triggers: ['mild', 'kamteekha', 'lessspicy', 'nonspicy'],
    label: 'mild dishes',
    spiceBoost: ['mild'],
    expands: ['mild', 'butter', 'malai', 'makhani', 'creamy', 'classic'],
  },
  {
    triggers: ['medium'],
    label: 'medium-spiced dishes',
    spiceBoost: ['medium'],
    expands: ['medium'],
  },
  {
    triggers: ['chef', 'chefs', 'signature', 'chefspecial'],
    label: "chef's specials",
    chefsSpecialBoost: true,
    expands: ['special'],
  },
  {
    triggers: ['new', 'naya', 'nayi', 'naye', 'latest', 'fresh'],
    label: 'new on the menu',
    newBoost: true,
    expands: ['new'],
  },
  {
    triggers: ['lowcal', 'lowcalorie', 'healthy', 'diet', 'fit', 'fitness', 'calorie', 'calories', 'kcal'],
    label: 'lighter & lower-calorie picks',
    lowCalorieBoost: true,
    expands: ['salad', 'soup', 'grilled', 'green tea', 'steamed', 'idli', 'poha'],
  },
  {
    triggers: ['namkeen', 'chakhna', 'crunchy', 'crispy', 'munchies', 'snack', 'snacks', 'starter', 'starters'],
    label: 'snacks & starters',
    expands: [
      'fries', 'nachos', 'chips', 'chaat', 'bhel', 'sev', 'samosa', 'pakora', 'wedges',
      'nuggets', 'rings', 'crispy', 'snack', 'snacks', 'starter', 'starters', 'tikki',
      'popcorn', 'bruschetta', 'garlic bread', 'momos', 'spring roll', 'cutlet', 'fingers',
    ],
  },
  {
    triggers: ['khatta', 'khatti', 'tangy', 'nimbu', 'nibu', 'shikanji'],
    label: 'tangy & citrus items',
    expands: ['lemon', 'lime', 'lemonade', 'mojito', 'shikanji', 'chaat', 'bhel', 'tamarind', 'imli', 'achari', 'soda'],
  },
  {
    triggers: ['chai', 'chay', 'cutting', 'kulhad', 'adrak', 'elaichi'],
    label: 'tea & chai',
    expands: ['tea', 'chai', 'masala chai', 'masala tea', 'green tea', 'iced tea', 'lemon tea', 'ginger'],
  },
  {
    triggers: ['paani', 'pani', 'jal', 'water'],
    label: 'water',
    expands: ['water', 'mineral', 'bisleri', 'packaged', 'sparkling'],
  },
  {
    triggers: ['doodh', 'dudh', 'milk'],
    label: 'milkshakes & dairy drinks',
    expands: ['milk', 'milkshake', 'shake', 'latte', 'lassi', 'badam', 'cold coffee', 'cappuccino'],
  },
  {
    triggers: ['aloo', 'alu', 'batata'],
    label: 'potato & aloo dishes',
    expands: ['aloo', 'potato', 'fries', 'wedges', 'tikki', 'samosa', 'paratha', 'vada', 'hashbrown'],
  },
  {
    triggers: ['pyaz', 'pyaaz', 'kanda'],
    label: 'onion dishes',
    expands: ['onion', 'pyaza', 'rings'],
  },
  {
    triggers: ['tamatar'],
    label: 'tomato dishes',
    expands: ['tomato', 'makhani', 'arrabbiata', 'marinara'],
  },
  {
    triggers: ['lahsun', 'lasun', 'lehsun'],
    label: 'garlic dishes',
    expands: ['garlic', 'lasooni'],
  },
  {
    triggers: ['anda', 'ande', 'egg', 'eggs'],
    label: 'egg dishes',
    expands: ['egg', 'omelette', 'omlette', 'bhurji', 'shakshuka', 'benedict'],
    foodTypeBoost: 'egg',
  },
  {
    triggers: ['murgh', 'murg', 'kukkad', 'chicken'],
    label: 'chicken dishes',
    expands: ['chicken', 'murgh', 'wings', 'nuggets', 'tikka', 'butter chicken', 'shawarma'],
  },
  {
    triggers: ['gosht', 'bakra', 'mutton'],
    label: 'mutton & lamb dishes',
    expands: ['mutton', 'lamb', 'keema', 'rogan josh', 'nihari'],
  },
  {
    triggers: ['machli', 'machhi', 'fish', 'seafood'],
    label: 'seafood',
    expands: ['fish', 'prawn', 'prawns', 'shrimp', 'seafood', 'salmon', 'tuna'],
  },
  {
    triggers: ['chawal', 'bhat', 'rice'],
    label: 'rice & biryani',
    expands: ['rice', 'biryani', 'pulao', 'fried rice', 'bowl', 'khichdi', 'risotto', 'jeera rice'],
  },
  {
    triggers: ['roti', 'fulka', 'phulka', 'chapati', 'bread'],
    label: 'breads & rotis',
    expands: ['roti', 'naan', 'paratha', 'kulcha', 'bread', 'garlic bread', 'bun', 'pav', 'toast', 'ciabatta'],
  },
  {
    triggers: ['dal', 'daal'],
    label: 'dal dishes',
    expands: ['dal', 'daal', 'lentil', 'makhani', 'tadka', 'khichdi'],
  },
  {
    triggers: ['sabzi', 'sabji', 'subzi', 'curry'],
    label: 'curries & mains',
    expands: ['curry', 'gravy', 'masala', 'paneer', 'kadhai', 'handi', 'korma', 'makhani', 'palak'],
  },
  {
    triggers: ['dahi', 'curd'],
    label: 'curd, raita & lassi',
    expands: ['curd', 'dahi', 'raita', 'lassi', 'chaas', 'buttermilk', 'yogurt'],
  },
  {
    triggers: ['makhan', 'makkhan', 'butter'],
    label: 'butter dishes',
    expands: ['butter', 'makhani', 'garlic butter'],
  },
  {
    triggers: ['nashta', 'nasta', 'subah', 'breakfast', 'halka', 'light'],
    label: 'breakfast & light bites',
    expands: [
      'breakfast', 'sandwich', 'toast', 'poha', 'upma', 'idli', 'dosa', 'paratha',
      'omelette', 'croissant', 'bun', 'muffin', 'pancake', 'waffle', 'maggi', 'bagel', 'salad',
    ],
  },
  {
    triggers: ['khana', 'bhojan', 'meal', 'lunch', 'dinner', 'heavy', 'combo', 'thali'],
    label: 'meals & combos',
    expands: ['thali', 'combo', 'meal', 'bowl', 'biryani', 'rice', 'curry', 'pasta', 'pizza', 'burger', 'noodles', 'main'],
  },
  {
    triggers: ['shakahari', 'veg', 'vegetarian', 'pureveg'],
    label: 'vegetarian dishes',
    expands: ['veg', 'paneer', 'veggie', 'mushroom', 'corn', 'spinach'],
    foodTypeBoost: 'veg',
  },
  {
    triggers: ['mansahari', 'nonveg', 'meat'],
    label: 'non-veg dishes',
    expands: ['chicken', 'mutton', 'fish', 'prawn', 'lamb', 'pepperoni', 'bacon', 'meat'],
    foodTypeBoost: 'non-veg',
  },
  {
    triggers: ['bestseller', 'popular', 'best', 'famous', 'special', 'top', 'recommended'],
    label: 'popular & specials',
    expands: [],
    popularBoost: true,
  },
  {
    triggers: ['sasta', 'cheap', 'budget', 'affordable'],
    label: 'budget-friendly picks',
    expands: [],
    budgetBoost: true,
  },
];

// Build fast lookup maps for trigger tokens (exact + phonetic)
const TRIGGER_EXACT = new Map();
const TRIGGER_PHONETIC = new Map();
SYNONYM_GROUPS.forEach((group) => {
  group.triggers.forEach((t) => {
    const norm = normalizeText(t);
    if (!norm) return;
    if (!TRIGGER_EXACT.has(norm)) TRIGGER_EXACT.set(norm, []);
    TRIGGER_EXACT.get(norm).push(group);
    const ph = phoneticFold(norm);
    if (ph) {
      if (!TRIGGER_PHONETIC.has(ph)) TRIGGER_PHONETIC.set(ph, []);
      if (!TRIGGER_PHONETIC.get(ph).includes(group)) TRIGGER_PHONETIC.get(ph).push(group);
    }
  });
});

function findSynonymGroups(token) {
  const exact = TRIGGER_EXACT.get(token);
  if (exact) return { groups: exact, exact: true };
  const ph = phoneticFold(token);
  if (ph && token.length >= 4) {
    const phon = TRIGGER_PHONETIC.get(ph);
    if (phon) return { groups: phon, exact: false };
  }
  // Allow 1 typo only on longer Hindi triggers (>= 6 chars like "thandaa"/"meethaa") so "panir" never triggers "pani".
  if (token.length >= 6) {
    for (const [key, groups] of TRIGGER_EXACT.entries()) {
      if (key.length >= 6 && Math.abs(key.length - token.length) <= 1 && editDistance(token, key) === 1) {
        return { groups, exact: false };
      }
    }
  }
  return { groups: [], exact: false };
}

// --------------------------------------------------------------------------- Item Indexing (Cached WeakMap)

const itemIndexCache = new WeakMap();

function indexItem(item) {
  let cached = itemIndexCache.get(item);
  if (cached) return cached;

  const nameNorm = normalizeText(item.name || '');
  const catNorm = normalizeText(item.category || '');
  const comboWords = item.isCombo
    ? ` combo meal deal ${(item.combo?.items || []).map((p) => p.name).join(' ')} ${(item.combo?.choices || [])
        .flatMap((g) => g.options.map((o) => o.name))
        .join(' ')}`
    : '';
  const descNorm = normalizeText(`${item.description || ''}${comboWords}`);
  const extraNorm = normalizeText(
    [
      ...(item.variants || []).map((v) => v.name),
      ...(item.addOns || []).map((a) => a.name),
      item.specialNote || '',
      item.spiceLevel || '',
      item.isChefsSpecial ? 'chef special' : '',
      item.isNew ? 'new' : '',
    ].join(' '),
  );

  const nameTokens = tokenize(nameNorm);
  const catTokens = tokenize(catNorm);
  const descTokens = tokenize(descNorm);
  const extraTokens = tokenize(extraNorm);

  cached = {
    nameNorm,
    catNorm,
    descNorm,
    extraNorm,
    fullText: `${nameNorm} ${catNorm} ${descNorm} ${extraNorm}`,
    nameTokens,
    namePhonetics: nameTokens.map(phoneticFold),
    catTokens,
    catPhonetics: catTokens.map(phoneticFold),
    descTokens,
    descPhonetics: descTokens.map(phoneticFold),
    extraTokens,
    extraPhonetics: extraTokens.map(phoneticFold),
  };
  itemIndexCache.set(item, cached);
  return cached;
}

/**
 * Scores a single query token against one field's tokens.
 * Returns { score, kind: 'exact'|'prefix'|'phonetic'|'fuzzy'|null, matchedWord: string|null }
 */
function scoreTokenAgainstField(qTok, qPhon, tokens, phonetics, weights) {
  let best = { score: 0, kind: null, matchedWord: null };
  const maxDist = maxTypoDistance(qTok.length);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const ph = phonetics[i];

    // 1. Exact token match
    if (tok === qTok) {
      return { score: weights.exact, kind: 'exact', matchedWord: tok };
    }
    // 2. Prefix match ("pan" -> "paneer")
    if (qTok.length >= 2 && tok.startsWith(qTok)) {
      if (weights.prefix > best.score) best = { score: weights.prefix, kind: 'prefix', matchedWord: tok };
      continue;
    }
    // 3. Substring match on longer tokens ("espresso" inside "doubleespresso")
    if (qTok.length >= 4 && tok.includes(qTok)) {
      const subScore = weights.prefix - 6;
      if (subScore > best.score) best = { score: subScore, kind: 'prefix', matchedWord: tok };
      continue;
    }
    // 4. Exact Indian phonetic match ("panir" == "paneer", "koffee" == "coffee", "piza" == "pizza")
    if (qTok.length >= 3 && qPhon && ph && (ph === qPhon || (qPhon.length >= 4 && ph.startsWith(qPhon)))) {
      if (weights.phonetic > best.score) best = { score: weights.phonetic, kind: 'phonetic', matchedWord: tok };
      continue;
    }
    // 5. Typo-tolerant Damerau-Levenshtein on raw token or phonetic form
    if (maxDist > 0 && Math.abs(tok.length - qTok.length) <= maxDist) {
      const d = editDistance(qTok, tok);
      if (d <= maxDist) {
        // Penalize distance 2 slightly vs distance 1
        const fScore = weights.fuzzy - (d - 1) * 8;
        if (fScore > best.score) best = { score: fScore, kind: 'fuzzy', matchedWord: tok };
        continue;
      }
    }
    if (qPhon && ph && qPhon.length >= 4 && Math.abs(ph.length - qPhon.length) <= 1) {
      const pd = editDistance(qPhon, ph);
      if (pd === 1) {
        const pfScore = weights.fuzzy - 4;
        if (pfScore > best.score) best = { score: pfScore, kind: 'fuzzy', matchedWord: tok };
      }
    }
  }
  return best;
}

const NAME_W = { exact: 80, prefix: 64, phonetic: 54, fuzzy: 44 };
const CAT_W = { exact: 48, prefix: 36, phonetic: 30, fuzzy: 22 };
const DESC_W = { exact: 26, prefix: 18, phonetic: 15, fuzzy: 10 };
const EXTRA_W = { exact: 24, prefix: 16, phonetic: 13, fuzzy: 9 };

/** Parse calorie-cap queries like "under 300 kcal", "below 400 calories". */
function parseCalorieCap(normQuery) {
  const m = normQuery.match(/\b(?:under|below|less than|upto|up to|max|within)\s+(\d{2,4})\s*(?:kcal|cal|cals|calorie|calories)\b/);
  if (!m) return null;
  return { maxCalories: Number(m[1]), cleaned: normQuery.replace(m[0], '').trim() };
}

/** Parse budget queries like "under 150", "below 200", "< 100". */
function parsePriceCap(normQuery) {
  const m = normQuery.match(/\b(?:under|below|less than|upto|up to|max|within)\s+(\d{2,4})\b/);
  if (!m) return null;
  return { maxPrice: Number(m[1]), cleaned: normQuery.replace(m[0], '').trim() };
}

/**
 * Runs smart search over a list of menu items.
 * Returns { items, meta: { hint, correctedTerm, synonymLabel, priceCap, calorieCap } }
 */
export function smartSearchMenu(allItems, rawQuery, { activeCategory = null } = {}) {
  const items = Array.isArray(allItems) ? allItems : [];
  const normFull = normalizeText(rawQuery);
  if (!normFull) {
    return { items, meta: { hint: '', correctedTerm: null, synonymLabel: null, priceCap: null, calorieCap: null } };
  }

  const calInfo = parseCalorieCap(normFull);
  const calorieCap = calInfo?.maxCalories ?? null;
  const afterCal = calInfo ? calInfo.cleaned : normFull;
  const priceInfo = parsePriceCap(afterCal);
  const priceCap = priceInfo?.maxPrice ?? null;
  const effectiveNorm = priceInfo ? priceInfo.cleaned : afterCal;
  const queryTokens = tokenize(effectiveNorm);

  // Calorie-only query like "under 300 kcal"
  if (calorieCap != null && queryTokens.length === 0) {
    const filtered = items
      .filter((it) => it.calories != null && Number(it.calories) <= calorieCap)
      .sort((a, b) => Number(a.calories) - Number(b.calories));
    return {
      items: filtered,
      meta: { hint: `Dishes under ${calorieCap} kcal`, correctedTerm: null, synonymLabel: null, priceCap: null, calorieCap },
    };
  }

  // Price-only query like "under 150"
  if (priceCap != null && queryTokens.length === 0) {
    const filtered = items
      .filter((it) => Number(it.price || 0) <= priceCap)
      .sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    return {
      items: filtered,
      meta: { hint: `Dishes under ₹${priceCap}`, correctedTerm: null, synonymLabel: null, priceCap, calorieCap: null },
    };
  }

  // Precompute token metadata & Hindi/Hinglish synonym expansions
  const tokenMeta = queryTokens.map((tok) => {
    const syn = findSynonymGroups(tok);
    return {
      tok,
      phon: phoneticFold(tok),
      groups: syn.groups,
      exactSynonym: syn.exact,
    };
  });

  const synonymLabels = new Set();
  const fuzzyCorrections = new Map(); // rawTok -> best matched display word
  let hasBudgetBoost = false;
  let hasLowCalBoost = false;

  const scored = [];

  for (const item of items) {
    if (priceCap != null && Number(item.price || 0) > priceCap) continue;
    if (calorieCap != null && (item.calories == null || Number(item.calories) > calorieCap)) continue;

    const idx = indexItem(item);
    let score = 0;
    let matchedTokens = 0;
    let usedSynonym = false;

    // Full phrase bonus in name
    if (effectiveNorm.length >= 2) {
      if (idx.nameNorm === effectiveNorm) score += 160;
      else if (idx.nameNorm.startsWith(effectiveNorm)) score += 110;
      else if (idx.nameNorm.includes(effectiveNorm)) score += 85;
      else if (idx.catNorm.includes(effectiveNorm)) score += 45;
    }

    for (const tm of tokenMeta) {
      const nHit = scoreTokenAgainstField(tm.tok, tm.phon, idx.nameTokens, idx.namePhonetics, NAME_W);
      const cHit = scoreTokenAgainstField(tm.tok, tm.phon, idx.catTokens, idx.catPhonetics, CAT_W);
      const dHit = scoreTokenAgainstField(tm.tok, tm.phon, idx.descTokens, idx.descPhonetics, DESC_W);
      const eHit = scoreTokenAgainstField(tm.tok, tm.phon, idx.extraTokens, idx.extraPhonetics, EXTRA_W);

      let tokenBest = Math.max(nHit.score, cHit.score, dHit.score, eHit.score);
      // Add secondary field boosts gently
      if (nHit.score > 0 && cHit.score > 0) tokenBest += 8;

      // Record fuzzy/phonetic correction hint when name matched via typo/phonetic
      if ((nHit.kind === 'phonetic' || nHit.kind === 'fuzzy') && nHit.matchedWord && nHit.score >= tokenBest) {
        const prev = fuzzyCorrections.get(tm.tok);
        if (!prev || nHit.score > prev.score) {
          fuzzyCorrections.set(tm.tok, { word: nHit.matchedWord, score: nHit.score });
        }
      }

      // Hindi / Hinglish / Mood / Dietary synonym expansion
      const synNameW = tm.exactSynonym ? 64 : 46;
      const synCatW = tm.exactSynonym ? 46 : 34;
      const synDescW = tm.exactSynonym ? 26 : 20;

      for (const grp of tm.groups) {
        if (grp.foodTypeBoost && (item.foodType || (item.isVeg === false ? 'non-veg' : 'veg')) === grp.foodTypeBoost) {
          tokenBest = Math.max(tokenBest, synCatW);
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.popularBoost && (item.isPopular || item.isSpecialToday || item.isChefsSpecial)) {
          tokenBest = Math.max(tokenBest, item.isChefsSpecial ? 56 : 50);
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.chefsSpecialBoost && item.isChefsSpecial) {
          tokenBest = Math.max(tokenBest, 72);
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.newBoost && item.isNew) {
          tokenBest = Math.max(tokenBest, 72);
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.spiceBoost && item.spiceLevel && grp.spiceBoost.includes(String(item.spiceLevel).toLowerCase())) {
          const isTopChoice = grp.spiceBoost[0] === String(item.spiceLevel).toLowerCase();
          tokenBest = Math.max(tokenBest, isTopChoice ? 70 : 52);
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.lowCalorieBoost && item.calories != null && Number(item.calories) > 0 && Number(item.calories) <= 350) {
          hasLowCalBoost = true;
          tokenBest = Math.max(tokenBest, Math.max(30, 70 - Math.floor(Number(item.calories) / 10)));
          usedSynonym = true;
          synonymLabels.add(grp.label);
        }
        if (grp.budgetBoost) {
          hasBudgetBoost = true;
          const p = Number(item.price || 0);
          if (p > 0) {
            tokenBest = Math.max(tokenBest, Math.max(12, 55 - Math.floor(p / 15)));
            usedSynonym = true;
            synonymLabels.add(grp.label);
          }
        }
        let nameHit = false;
        let catHit = false;
        let descHit = false;
        for (const exp of grp.expands) {
          const expNorm = normalizeText(exp);
          if (!expNorm) continue;
          if (!nameHit && idx.nameNorm.includes(expNorm)) nameHit = true;
          if (!catHit && idx.catNorm.includes(expNorm)) catHit = true;
          if (!descHit && (idx.descNorm.includes(expNorm) || idx.extraNorm.includes(expNorm))) descHit = true;
        }
        if (nameHit || catHit || descHit) {
          let synScore = nameHit ? synNameW : catHit ? synCatW : synDescW;
          if (nameHit && descHit) synScore += 10; // stronger signal when both name & description match the mood
          if (synScore > tokenBest) {
            tokenBest = synScore;
            usedSynonym = true;
          }
          synonymLabels.add(grp.label);
        }
      }

      if (tokenBest > 0) {
        matchedTokens += 1;
        score += tokenBest;
      }
    }

    if (matchedTokens === 0) continue;

    // Multi-word queries require either all tokens matched or strong partial match
    if (queryTokens.length > 1) {
      if (matchedTokens === queryTokens.length) {
        score += 45;
      } else if (score < 40) {
        continue;
      }
    }

    // Small tie-breakers: popular items, matching active category
    if (item.isPopular) score += 4;
    if (item.isSpecialToday) score += 3;
    if (activeCategory && activeCategory !== 'all' && idx.catNorm === normalizeText(activeCategory)) {
      score += 5;
    }

    scored.push({ item, score, matchedTokens, usedSynonym });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (hasLowCalBoost) return Number(a.item.calories ?? 9999) - Number(b.item.calories ?? 9999);
    if (hasBudgetBoost) return Number(a.item.price || 0) - Number(b.item.price || 0);
    return String(a.item.name || '').localeCompare(String(b.item.name || ''));
  });

  const results = scored.map((s) => s.item);

  // Build human-friendly match hint only when smart search actually helped (typo or Hindi synonym)
  let hint = '';
  let correctedTerm = null;
  let synonymLabel = null;

  if (results.length > 0) {
    const firstSynonym = [...synonymLabels][0] || null;
    const exactHitExists = scored.some((s) => s.score >= 80 && !s.usedSynonym);
    if (firstSynonym && (!exactHitExists || scored[0]?.usedSynonym)) {
      synonymLabel = firstSynonym;
      hint = `Showing ${firstSynonym}`;
    } else if (fuzzyCorrections.size > 0 && !exactHitExists) {
      const words = [...fuzzyCorrections.values()].map((v) => v.word);
      correctedTerm = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      hint = `Showing matches for "${correctedTerm}"`;
    } else if (priceCap != null) {
      hint = `Filtered under ₹${priceCap}`;
    }
  }

  return { items: results, meta: { hint, correctedTerm, synonymLabel, priceCap } };
}

// --------------------------------------------------------------------------- Dynamic Quick Suggestions

const MOOD_CHIPS = [
  { label: 'Thanda', query: 'thanda' },
  { label: 'Garam', query: 'garam' },
  { label: 'Meetha', query: 'meetha' },
  { label: 'Teekha', query: 'teekha' },
  { label: 'Snacks', query: 'snacks' },
  { label: 'Bestsellers', query: 'popular' },
];

/**
 * Builds dynamic quick-search chips tailored to THIS restaurant's live menu:
 * only includes Hindi/mood chips & category/popular keywords that actually match items on the menu!
 */
export function getDynamicQuickChips(allItems, categories = [], limit = 6) {
  const items = Array.isArray(allItems) ? allItems : [];
  if (items.length === 0) return [];

  const chips = [];
  const seen = new Set();

  // 1. Add up to 3 Hindi/mood chips that actually match dishes on this menu
  for (const mood of MOOD_CHIPS) {
    if (chips.length >= 3) break;
    const { items: hits } = smartSearchMenu(items, mood.query);
    if (hits.length > 0 && !seen.has(mood.query)) {
      seen.add(mood.query);
      chips.push({ label: mood.label, query: mood.query, kind: 'mood' });
    }
  }

  // 2. Fill remaining slots with this menu's top categories or popular dishes
  for (const cat of categories || []) {
    if (chips.length >= limit) break;
    const label = String(cat.label || cat.name || '').trim();
    const key = normalizeText(label);
    if (!label || !key || key === 'all' || seen.has(key)) continue;
    seen.add(key);
    chips.push({ label, query: label, kind: 'menu' });
  }

  for (const item of items) {
    if (chips.length >= limit) break;
    if (!item.isPopular) continue;
    const firstWord = String(item.name || '').trim().split(/\s+/)[0];
    const key = normalizeText(firstWord);
    if (!firstWord || key.length < 3 || seen.has(key)) continue;
    seen.add(key);
    chips.push({ label: firstWord, query: firstWord, kind: 'menu' });
  }

  return chips;
}

// --------------------------------------------------------------------------- Recent Searches (Per-Cafe)

function recentKey(cafeId) {
  return `${RECENT_PREFIX}${cafeId || 'default'}`;
}

export function getRecentSearches(cafeId) {
  try {
    const raw = window.localStorage.getItem(recentKey(cafeId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string' && s.trim()) : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(cafeId, query) {
  const clean = String(query || '').trim().replace(/\s+/g, ' ');
  if (clean.length < 2) return getRecentSearches(cafeId);
  const current = getRecentSearches(cafeId);
  const next = [clean, ...current.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(recentKey(cafeId), JSON.stringify(next));
  } catch {
    // private mode
  }
  return next;
}

export function removeRecentSearch(cafeId, query) {
  const next = getRecentSearches(cafeId).filter((q) => q.toLowerCase() !== String(query || '').toLowerCase());
  try {
    window.localStorage.setItem(recentKey(cafeId), JSON.stringify(next));
  } catch {
    // private mode
  }
  return next;
}

export function clearRecentSearches(cafeId) {
  try {
    window.localStorage.removeItem(recentKey(cafeId));
  } catch {
    // private mode
  }
  return [];
}
