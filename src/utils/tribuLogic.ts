import type {
  BloodType,
  BookingForType,
  CartItem,
  CommunityPost,
  ConsentVersion,
  ConsentVersionSource,
  DifficultyLevel,
  DocumentType,
  EcosystemType,
  Expedition,
  ExpeditionDeparture,
  GuestConsentProfile,
  Guide,
  GuideCustomSpecialtyRate,
  GuidePrivateRates,
  GuideSpecialty,
  MemberUser,
  PostCategory,
  PrivateCompanionGuideItem,
  PrivateGuideRouteType,
  PrivateSpecialtyAddonItem,
  Product,
  ProductCategory,
  Reservation,
  TravelerGender,
  TravelerInfo,
  TravelerLookupProfile,
} from '../types/tribu';

export const FREE_SHIPPING_THRESHOLD_COP = 220000;
export const STANDARD_SHIPPING_COP = 18000;

export function formatCOP(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.round(amount)));
}

const SEARCH_STOP_WORDS = new Set([
  'de',
  'del',
  'la',
  'las',
  'el',
  'los',
  'en',
  'y',
  'a',
  'al',
  'por',
  'para',
  'con',
]);

export function normalizeSearchText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function spanishPhoneticNormalize(word: string): string {
  return normalizeSearchText(word)
    .replace(/\s+/g, '')
    .replace(/ch/g, 'X')
    .replace(/h/g, '')
    .replace(/X/g, 'ch')
    .replace(/v/g, 'b')
    .replace(/z/g, 's')
    .replace(/c(?=[ei])/g, 's')
    .replace(/qu(?=[ei])/g, 'k')
    .replace(/c(?!h)/g, 'k')
    .replace(/g(?=[ei])/g, 'j')
    .replace(/ll/g, 'y')
    .replace(/w/g, 'u')
    .replace(/(.)\1+/g, '$1');
}

export function damerauLevenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1);
      }
      d[i][j] = val;
    }
  }
  return d[m][n];
}

function bestFuzzyDistanceToWord(token: string, target: string, maxDist: number): number {
  if (!token || !target) return Infinity;
  if (target.length < Math.max(2, token.length - maxDist)) return Infinity;

  let best = damerauLevenshteinDistance(token, target);
  if (best === 0) return 0;

  if (token.length >= 4 && target.length > token.length) {
    const candidates = [
      target.slice(0, token.length),
      target.slice(0, Math.min(target.length, token.length + 1)),
      target.slice(0, Math.max(3, token.length - 1)),
    ];
    for (const candidate of candidates) {
      const dist = damerauLevenshteinDistance(token, candidate);
      if (dist < best) best = dist;
      if (best === 0) return 0;
    }
  }
  return best;
}

function scoreQueryToken(
  token: string,
  normalizedHaystack: string,
  haystackWords: string[],
  phoneticWords: string[]
): number {
  if (!token) return 1;

  for (const w of haystackWords) {
    if (w === token) return 1.0;
  }
  for (const w of haystackWords) {
    if (w.startsWith(token)) return 0.95;
  }
  if (normalizedHaystack.includes(token)) {
    return 0.9;
  }

  // Keep 1-2 character inputs precise (normalized substring only)
  if (token.length < 3) {
    return 0;
  }

  const pToken = spanishPhoneticNormalize(token);
  if (pToken.length >= 3) {
    for (const pw of phoneticWords) {
      if (pw === pToken) return 0.86;
    }
    for (const pw of phoneticWords) {
      if (pw.startsWith(pToken)) return 0.82;
    }
  }

  const maxDist = token.length >= 7 ? 2 : 1;
  let bestScore = 0;

  for (let i = 0; i < haystackWords.length; i++) {
    const w = haystackWords[i];
    const dist = bestFuzzyDistanceToWord(token, w, maxDist);
    if (dist <= maxDist) {
      const candidateScore = 0.78 - dist * 0.12;
      if (candidateScore > bestScore) bestScore = candidateScore;
    }

    if (pToken.length >= 4) {
      const pw = phoneticWords[i];
      const pMaxDist = pToken.length >= 7 ? 2 : 1;
      const pDist = bestFuzzyDistanceToWord(pToken, pw, pMaxDist);
      if (pDist <= pMaxDist) {
        const candidateScore = 0.72 - pDist * 0.12;
        if (candidateScore > bestScore) bestScore = candidateScore;
      }
    }
  }

  return bestScore;
}

export function fuzzySearchScore(haystack: string, query: string): number {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return 1;

  const normalizedHaystack = normalizeSearchText(haystack);
  if (!normalizedHaystack) return 0;

  const rawTokens = normalizedQuery.split(' ').filter(Boolean);
  const meaningfulTokens = rawTokens.filter((t) => !SEARCH_STOP_WORDS.has(t));
  const tokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawTokens;

  const haystackWords = normalizedHaystack.split(' ').filter(Boolean);
  const phoneticWords = haystackWords.map(spanishPhoneticNormalize);

  let totalScore = 0;
  let allMatched = true;
  for (const token of tokens) {
    const score = scoreQueryToken(token, normalizedHaystack, haystackWords, phoneticWords);
    if (score <= 0) {
      allMatched = false;
      break;
    }
    totalScore += score;
  }

  if (allMatched) {
    const avg = totalScore / tokens.length;
    const fullPhraseBonus = normalizedHaystack.includes(normalizedQuery) ? 0.05 : 0;
    return avg + fullPhraseBonus;
  }

  // Fallback for spaceless/concatenated queries (e.g. "lacocha" -> "la cocha")
  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  const compactHaystack = normalizedHaystack.replace(/\s+/g, '');
  if (compactQuery.length >= 4 && compactHaystack.includes(compactQuery)) {
    return 0.85;
  }

  return 0;
}

export function matchesFuzzyQuery(haystack: string, query: string): boolean {
  return fuzzySearchScore(haystack, query) > 0;
}

export function filterExpeditions(
  expeditions: Expedition[],
  filters: {
    ecosystem: EcosystemType;
    difficulty: DifficultyLevel;
    query: string;
  }
): Expedition[] {
  const hasQuery = normalizeSearchText(filters.query).length > 0;
  const scored: { exp: Expedition; score: number; index: number }[] = [];

  expeditions.forEach((exp, index) => {
    if (filters.ecosystem !== 'Todos' && exp.ecosystem !== filters.ecosystem) {
      return;
    }
    if (filters.difficulty !== 'Todas' && exp.difficulty !== filters.difficulty) {
      return;
    }
    if (!hasQuery) {
      scored.push({ exp, score: 1, index });
      return;
    }
    const haystack = `${exp.title} ${exp.subtitle} ${exp.municipality} ${exp.ecosystem} ${exp.guideName} ${exp.dateLabel}`;
    const score = fuzzySearchScore(haystack, filters.query);
    if (score > 0) {
      scored.push({ exp, score, index });
    }
  });

  if (hasQuery) {
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  }
  return scored.map((entry) => entry.exp);
}

export function filterProducts(
  products: Product[],
  filters: {
    category: ProductCategory;
    query: string;
  }
): Product[] {
  const hasQuery = normalizeSearchText(filters.query).length > 0;
  const scored: { prod: Product; score: number; index: number }[] = [];

  products.forEach((prod, index) => {
    if (filters.category !== 'Todos' && prod.category !== filters.category) {
      return;
    }
    if (!hasQuery) {
      scored.push({ prod, score: 1, index });
      return;
    }
    const haystack = `${prod.name} ${prod.origin} ${prod.artisan} ${prod.category} ${prod.description || ''}`;
    const score = fuzzySearchScore(haystack, filters.query);
    if (score > 0) {
      scored.push({ prod, score, index });
    }
  });

  if (hasQuery) {
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  }
  return scored.map((entry) => entry.prod);
}

export const DEFAULT_GUIDE_SPECIALTIES: string[] = [
  'Alta Montaña',
  'Aviturismo',
  'Saberes Ancestrales',
  'Fotografía y Cultura',
];

export function normalizeGuideSpecialties(
  specialties: unknown,
  legacySpecialty?: unknown
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushClean = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!cleaned || cleaned.toLowerCase() === 'todos') return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(cleaned);
  };

  if (Array.isArray(specialties)) {
    for (const item of specialties) {
      pushClean(item);
      if (result.length >= 12) break;
    }
  }
  if (result.length === 0 && legacySpecialty !== undefined) {
    pushClean(legacySpecialty);
  }
  if (result.length === 0) {
    result.push(DEFAULT_GUIDE_SPECIALTIES[0]);
  }
  return result;
}

export function getGuideSpecialties(guide: Pick<Guide, 'specialty' | 'specialties'>): string[] {
  return normalizeGuideSpecialties(guide.specialties, guide.specialty);
}

export function getAvailableGuideSpecialties(
  guides: Pick<Guide, 'specialty' | 'specialties'>[],
  configuredCatalog?: string[]
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushClean = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!cleaned || cleaned.toLowerCase() === 'todos') return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(cleaned);
  };

  const baseList =
    Array.isArray(configuredCatalog) && configuredCatalog.length > 0
      ? configuredCatalog
      : DEFAULT_GUIDE_SPECIALTIES;

  for (const item of baseList) {
    pushClean(item);
  }
  for (const g of guides) {
    for (const spec of getGuideSpecialties(g)) {
      pushClean(spec);
    }
  }
  return result.length > 0 ? result : [...DEFAULT_GUIDE_SPECIALTIES];
}

export const PRIVATE_GUIDE_ROUTES: {
  id: PrivateGuideRouteType;
  label: string;
  description: string;
}[] = [
  {
    id: 'volcan',
    label: 'Volcán',
    description: 'Ascensos a volcanes activos o dormidos (Galeras, Azufral, Cumbal, Chiles).',
  },
  {
    id: 'paramo',
    label: 'Páramo',
    description: 'Caminatas de alta montaña, frailejones, lagunas y ecosistemas de páramo.',
  },
  {
    id: 'nevado',
    label: 'Nevado',
    description: 'Travesías de alta exigencia técnica en zona glaciar o cumbre nevada.',
  },
  {
    id: 'cascadas',
    label: 'Cascadas',
    description: 'Senderos de agua, cañones, bosque de niebla y recorridos de cascadas.',
  },
];

export const DEFAULT_GUIDE_PRIVATE_RATES: GuidePrivateRates = {
  volcan: 280000,
  paramo: 220000,
  nevado: 360000,
  cascadas: 190000,
};

export const PRIVATE_GUIDE_VIATICOS_NOTICE =
  'Los viáticos (transporte, alimentación y hospedaje en ruta) y cualquier gasto adicional del líder de expedición corren por cuenta del contratante.';

function clampGuideRate(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(20000, Math.min(20000000, Math.round(num)));
}

export function normalizeGuidePrivateRates(raw?: unknown): GuidePrivateRates {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    volcan: clampGuideRate(obj.volcan, DEFAULT_GUIDE_PRIVATE_RATES.volcan),
    paramo: clampGuideRate(obj.paramo, DEFAULT_GUIDE_PRIVATE_RATES.paramo),
    nevado: clampGuideRate(obj.nevado, DEFAULT_GUIDE_PRIVATE_RATES.nevado),
    cascadas: clampGuideRate(obj.cascadas, DEFAULT_GUIDE_PRIVATE_RATES.cascadas),
  };
}

export const MAX_GUIDE_CUSTOM_SPECIALTIES = 12;
export const MAX_COMPANION_GUIDES = 5;

function slugifySpecialtyId(label: string, idx: number): string {
  const clean = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean ? `spec-${clean}` : `spec-${idx + 1}`;
}

export function normalizeGuideCustomSpecialtyRates(raw?: unknown): GuideCustomSpecialtyRate[] {
  if (!Array.isArray(raw)) return [];
  const seenLabels = new Set<string>();
  const seenIds = new Set<string>();
  const result: GuideCustomSpecialtyRate[] = [];
  for (let i = 0; i < raw.length && result.length < MAX_GUIDE_CUSTOM_SPECIALTIES; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const label = String(obj.label || '').trim().slice(0, 60);
    if (!label) continue;
    const labelKey = label.toLowerCase();
    if (seenLabels.has(labelKey)) continue;
    seenLabels.add(labelKey);

    const rawId = String(obj.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    let id = rawId || slugifySpecialtyId(label, result.length);
    if (seenIds.has(id)) {
      id = `${id.slice(0, 56)}-${result.length + 1}`;
    }
    seenIds.add(id);

    const num = Number(obj.dailyRateCOP);
    const dailyRateCOP = Number.isFinite(num) && num > 0
      ? Math.min(20000000, Math.round(num))
      : 0;

    result.push({ id, label, dailyRateCOP });
  }
  return result;
}

export function getGuideCustomSpecialtyRates(
  guide?: Pick<Guide, 'customSpecialtyRates'> | null
): GuideCustomSpecialtyRate[] {
  return normalizeGuideCustomSpecialtyRates(guide?.customSpecialtyRates);
}

export function getCompanionCandidates(guides: Guide[], primaryGuideId: string): Guide[] {
  return guides.filter((g) => g.id !== primaryGuideId);
}

export function normalizeDisabledPrivateRoutes(raw?: unknown): PrivateGuideRouteType[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PrivateGuideRouteType>();
  for (const item of raw) {
    if (isValidPrivateGuideRouteType(item)) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}

export function getEnabledPrivateGuideRoutes(
  guide?: Pick<Guide, 'disabledPrivateRoutes'> | null
): typeof PRIVATE_GUIDE_ROUTES {
  const disabled = new Set(normalizeDisabledPrivateRoutes(guide?.disabledPrivateRoutes));
  return PRIVATE_GUIDE_ROUTES.filter((r) => !disabled.has(r.id));
}

export function getGuidePrivateRates(guide?: Pick<Guide, 'privateRates'> | null): GuidePrivateRates {
  return normalizeGuidePrivateRates(guide?.privateRates);
}

export function getGuideMinPrivateRateCOP(
  guide?: Pick<Guide, 'privateRates' | 'disabledPrivateRoutes' | 'customSpecialtyRates'> | null
): number {
  const rates = getGuidePrivateRates(guide);
  const enabledRoutes = getEnabledPrivateGuideRoutes(guide);
  if (enabledRoutes.length > 0) {
    return Math.min(...enabledRoutes.map((r) => rates[r.id]));
  }
  const extras = getGuideCustomSpecialtyRates(guide)
    .map((e) => e.dailyRateCOP)
    .filter((n) => n > 0);
  if (extras.length > 0) return Math.min(...extras);
  return 0;
}

export function isValidPrivateGuideRouteType(value: unknown): value is PrivateGuideRouteType {
  return value === 'volcan' || value === 'paramo' || value === 'nevado' || value === 'cascadas';
}

export function getPrivateGuideRouteLabel(routeType: PrivateGuideRouteType): string {
  return PRIVATE_GUIDE_ROUTES.find((r) => r.id === routeType)?.label || 'Ruta privada';
}

export function calculatePrivateGuidePricing(input: {
  guide?: Pick<Guide, 'privateRates' | 'customSpecialtyRates' | 'disabledPrivateRoutes'> | null;
  routeType: PrivateGuideRouteType;
  days: number;
  selectedAddonIds?: string[];
  companionGuides?: Guide[];
}): {
  routeType: PrivateGuideRouteType;
  routeLabel: string;
  days: number;
  dailyRateCOP: number;
  additionalDaysCount: number;
  additionalDaysCOP: number;
  addons: PrivateSpecialtyAddonItem[];
  addonsDailyCOP: number;
  addonsTotalCOP: number;
  companions: PrivateCompanionGuideItem[];
  companionsDailyCOP: number;
  companionsTotalCOP: number;
  combinedDailyRateCOP: number;
  totalCOP: number;
} {
  const rates = getGuidePrivateRates(input.guide);
  const enabledRoutes = getEnabledPrivateGuideRoutes(input.guide);
  const safeDays = Math.max(1, Math.min(15, Math.floor(Number(input.days) || 1)));
  const isRequestedEnabled = enabledRoutes.some((r) => r.id === input.routeType);
  const dailyRateCOP =
    enabledRoutes.length === 0
      ? 0
      : isRequestedEnabled
      ? rates[input.routeType] ?? DEFAULT_GUIDE_PRIVATE_RATES.volcan
      : rates[enabledRoutes[0].id] ?? DEFAULT_GUIDE_PRIVATE_RATES.volcan;

  const availableAddons = getGuideCustomSpecialtyRates(input.guide);
  const selectedIds = new Set(
    Array.isArray(input.selectedAddonIds)
      ? input.selectedAddonIds.map((id) => String(id || '').trim()).filter(Boolean)
      : []
  );
  const addons: PrivateSpecialtyAddonItem[] = availableAddons
    .filter((a) => selectedIds.has(a.id))
    .map((a) => ({
      id: a.id,
      label: a.label,
      dailyRateCOP: a.dailyRateCOP,
      subtotalCOP: a.dailyRateCOP * safeDays,
    }));
  const addonsDailyCOP = addons.reduce((sum, a) => sum + a.dailyRateCOP, 0);
  const addonsTotalCOP = addonsDailyCOP * safeDays;

  const seenCompanions = new Set<string>();
  const companions: PrivateCompanionGuideItem[] = [];
  if (Array.isArray(input.companionGuides)) {
    for (const comp of input.companionGuides) {
      if (!comp || seenCompanions.has(comp.id)) continue;
      if (companions.length >= MAX_COMPANION_GUIDES) break;
      seenCompanions.add(comp.id);
      const compRates = getGuidePrivateRates(comp);
      const compDaily = compRates[input.routeType] ?? DEFAULT_GUIDE_PRIVATE_RATES.volcan;
      companions.push({
        guideId: comp.id,
        guideName: comp.name,
        specialties: getGuideSpecialties(comp),
        dailyRateCOP: compDaily,
        subtotalCOP: compDaily * safeDays,
      });
    }
  }
  const companionsDailyCOP = companions.reduce((sum, c) => sum + c.dailyRateCOP, 0);
  const companionsTotalCOP = companionsDailyCOP * safeDays;

  const combinedDailyRateCOP = dailyRateCOP + addonsDailyCOP + companionsDailyCOP;
  const additionalDaysCount = safeDays - 1;
  const additionalDaysCOP = combinedDailyRateCOP * additionalDaysCount;
  const totalCOP = combinedDailyRateCOP * safeDays;

  return {
    routeType: input.routeType,
    routeLabel: getPrivateGuideRouteLabel(input.routeType),
    days: safeDays,
    dailyRateCOP,
    additionalDaysCount,
    additionalDaysCOP,
    addons,
    addonsDailyCOP,
    addonsTotalCOP,
    companions,
    companionsDailyCOP,
    companionsTotalCOP,
    combinedDailyRateCOP,
    totalCOP,
  };
}

export function validatePrivateGuideBookingInput(input: {
  guideId: string;
  routeType: unknown;
  days: number;
  groupSize: number;
  startDateISO: string;
  fullName: string;
  email: string;
  documentId: string;
  phone: string;
  viaticosAccepted: boolean;
}): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!String(input.guideId || '').trim()) {
    errors.guideId = 'Selecciona un líder de expedición disponible.';
  }
  if (!isValidPrivateGuideRouteType(input.routeType)) {
    errors.routeType = 'Selecciona el tipo de ruta (Volcán, Páramo, Nevado o Cascadas).';
  }
  const days = Math.floor(Number(input.days));
  if (!Number.isFinite(days) || days < 1 || days > 15) {
    errors.days = 'La contratación debe ser entre 1 y 15 días.';
  }
  const groupSize = Math.floor(Number(input.groupSize));
  if (!Number.isFinite(groupSize) || groupSize < 1 || groupSize > 20) {
    errors.groupSize = 'Indica un grupo entre 1 y 20 personas.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.startDateISO || '').trim())) {
    errors.startDateISO = 'Selecciona una fecha de inicio válida.';
  }
  if (String(input.fullName || '').trim().length < 3) {
    errors.fullName = 'Ingresa el nombre completo del contratante.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(input.email || '').trim())) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (String(input.documentId || '').trim().length < 5) {
    errors.documentId = 'Ingresa tu documento de identidad.';
  }
  if (String(input.phone || '').replace(/\D/g, '').length < 7) {
    errors.phone = 'Ingresa un teléfono o WhatsApp válido.';
  }
  if (input.viaticosAccepted !== true) {
    errors.viaticosAccepted =
      'Debes aceptar que los viáticos y gastos adicionales del líder de expedición corren por cuenta del contratante.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function filterGuides(
  guides: Guide[],
  filters: {
    specialty: GuideSpecialty;
    query: string;
  }
): Guide[] {
  const hasQuery = normalizeSearchText(filters.query).length > 0;
  const targetSpec = normalizeSearchText(filters.specialty);
  const scored: { guide: Guide; score: number; index: number }[] = [];

  guides.forEach((guide, index) => {
    const specs = getGuideSpecialties(guide);
    if (targetSpec && targetSpec !== 'todos') {
      const matchesSpec = specs.some((s) => normalizeSearchText(s) === targetSpec);
      if (!matchesSpec) return;
    }
    if (!hasQuery) {
      scored.push({ guide, score: 1, index });
      return;
    }
    const haystack = `${guide.name} ${guide.role} ${guide.territory} ${specs.join(' ')}`;
    const score = fuzzySearchScore(haystack, filters.query);
    if (score > 0) {
      scored.push({ guide, score, index });
    }
  });

  if (hasQuery) {
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  }
  return scored.map((entry) => entry.guide);
}

export function filterPosts(
  posts: CommunityPost[],
  filters: {
    category: PostCategory;
    query: string;
  }
): CommunityPost[] {
  const hasQuery = normalizeSearchText(filters.query).length > 0;
  const scored: { post: CommunityPost; score: number; index: number }[] = [];

  posts.forEach((post, index) => {
    if (filters.category !== 'Todos' && post.category !== filters.category) {
      return;
    }
    if (!hasQuery) {
      scored.push({ post, score: 1, index });
      return;
    }
    const haystack = `${post.title} ${post.excerpt} ${post.author} ${post.category}`;
    const score = fuzzySearchScore(haystack, filters.query);
    if (score > 0) {
      scored.push({ post, score, index });
    }
  });

  if (hasQuery) {
    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  }
  return scored.map((entry) => entry.post);
}

export function calculateCartTotals(items: CartItem[]): {
  itemCount: number;
  subtotalCOP: number;
  shippingCOP: number;
  totalCOP: number;
  remainingForFreeShippingCOP: number;
} {
  const itemCount = items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
  const subtotalCOP = items.reduce(
    (sum, item) => sum + Math.max(0, item.priceCOP) * Math.max(0, item.quantity),
    0
  );
  const shippingCOP =
    subtotalCOP === 0 || subtotalCOP >= FREE_SHIPPING_THRESHOLD_COP ? 0 : STANDARD_SHIPPING_COP;
  const totalCOP = subtotalCOP + shippingCOP;
  const remainingForFreeShippingCOP =
    subtotalCOP >= FREE_SHIPPING_THRESHOLD_COP ? 0 : Math.max(0, FREE_SHIPPING_THRESHOLD_COP - subtotalCOP);

  return {
    itemCount,
    subtotalCOP,
    shippingCOP,
    totalCOP,
    remainingForFreeShippingCOP,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateReservationInput(
  input: {
    fullName: string;
    email: string;
    documentId: string;
    emergencyPhone: string;
    spots: number;
  },
  availableSpots: number
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.fullName.trim().length < 3) {
    errors.fullName = 'Ingresa tu nombre completo (mínimo 3 caracteres).';
  }
  if (!EMAIL_RE.test(input.email.trim())) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (input.documentId.trim().length < 5) {
    errors.documentId = 'Ingresa tu documento de identidad (mínimo 5 dígitos).';
  }
  const cleanPhone = input.emergencyPhone.replace(/[^\d+]/g, '');
  if (cleanPhone.length < 7) {
    errors.emergencyPhone = 'Ingresa un teléfono de contacto de emergencia válido.';
  }
  if (!Number.isInteger(input.spots) || input.spots < 1) {
    errors.spots = 'Selecciona al menos 1 cupo.';
  } else if (input.spots > availableSpots) {
    errors.spots = `Solo hay ${availableSpots} cupos disponibles para esta salida.`;
  }
  return errors;
}

export const MAX_GROUP_DISCOUNT_TIERS = 10;
export const MAX_EXPEDITION_DEPARTURES = 24;

const SPANISH_SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateISOToSpanishLabel(dateISO: string): string {
  const clean = String(dateISO || '').trim();
  if (!ISO_DATE_RE.test(clean)) return clean || 'Por confirmar';
  const [yStr, mStr, dStr] = clean.split('-');
  const monthIdx = Number(mStr) - 1;
  const dayNum = Number(dStr);
  if (monthIdx < 0 || monthIdx > 11 || !Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
    return clean;
  }
  return `${String(dayNum).padStart(2, '0')} ${SPANISH_SHORT_MONTHS[monthIdx]} ${yStr}`;
}

const LABEL_HAS_DATE_RE =
  /\b\d{1,2}\b.*\b(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i;

export interface DepartureDisplayDate {
  dateText: string;
  subtitle: string | null;
  fullText: string;
}

/**
 * Guarantees that the actual formatted calendar date (from dateISO) is ALWAYS visible
 * and never replaced by a custom descriptive label (e.g. "Salida especial" or "Puente festivo").
 */
export function formatDepartureDisplayDate(
  dateISO?: string | null,
  dateLabel?: string | null
): DepartureDisplayDate {
  const cleanISO = String(dateISO || '').trim();
  const rawLabel = String(dateLabel || '').trim();

  if (ISO_DATE_RE.test(cleanISO)) {
    const canonical = formatDateISOToSpanishLabel(cleanISO);
    if (!rawLabel || rawLabel.toLowerCase() === canonical.toLowerCase()) {
      return { dateText: canonical, subtitle: null, fullText: canonical };
    }
    if (LABEL_HAS_DATE_RE.test(rawLabel)) {
      return { dateText: rawLabel, subtitle: null, fullText: rawLabel };
    }
    return {
      dateText: canonical,
      subtitle: rawLabel,
      fullText: `${canonical} · ${rawLabel}`,
    };
  }

  const fallback = rawLabel || 'Por definir';
  return { dateText: fallback, subtitle: null, fullText: fallback };
}

export function addOneMonthISO(dateISO: string): string {
  const clean = ISO_DATE_RE.test(String(dateISO || '').trim())
    ? String(dateISO).trim()
    : getTodayISO();
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCMonth(dt.getUTCMonth() + 1);
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function isDeparturePast(dateISO: string, todayISO: string = getTodayISO()): boolean {
  const clean = String(dateISO || '').trim();
  if (!ISO_DATE_RE.test(clean)) return false;
  return clean < todayISO;
}

export const CANCELLATION_MIN_ADVANCE_DAYS = 8;

export const CANCELLATION_POLICY_SUMMARY =
  'Los viajes están previstos para una fecha específica y no se realizan devoluciones ni cancelaciones dentro de los 8 días previos (misma semana) del evento.';

export const CANCELLATION_EXPIRED_SHORT =
  'Ya pasó el tiempo de la política de cancelación · Acción no habilitada';

export function getDaysUntilDeparture(
  dateISO?: string | null,
  todayISO: string = getTodayISO()
): number | null {
  const cleanEvent = String(dateISO || '').trim();
  const cleanToday = String(todayISO || '').trim();
  if (!ISO_DATE_RE.test(cleanEvent) || !ISO_DATE_RE.test(cleanToday)) {
    return null;
  }
  const [ey, em, ed] = cleanEvent.split('-').map(Number);
  const [ty, tm, td] = cleanToday.split('-').map(Number);
  const eventUtc = Date.UTC(ey, em - 1, ed);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((eventUtc - todayUtc) / (24 * 60 * 60 * 1000));
}

export interface CancellationPolicyStatus {
  canCancel: boolean;
  canChangeEvent: boolean;
  isPast: boolean;
  daysUntilEvent: number | null;
  minAdvanceDays: number;
  reason?: string;
}

export function getCancellationPolicyStatus(
  dateISO?: string | null,
  todayISO: string = getTodayISO()
): CancellationPolicyStatus {
  const daysUntilEvent = getDaysUntilDeparture(dateISO, todayISO);
  if (daysUntilEvent === null) {
    return {
      canCancel: true,
      canChangeEvent: true,
      isPast: false,
      daysUntilEvent: null,
      minAdvanceDays: CANCELLATION_MIN_ADVANCE_DAYS,
    };
  }
  if (daysUntilEvent < 0) {
    return {
      canCancel: false,
      canChangeEvent: false,
      isPast: true,
      daysUntilEvent,
      minAdvanceDays: CANCELLATION_MIN_ADVANCE_DAYS,
      reason:
        'Ya pasó el tiempo de la política de cancelación y esta acción no está habilitada. Este evento ya culminó y no admite devoluciones ni cancelaciones.',
    };
  }
  if (daysUntilEvent <= CANCELLATION_MIN_ADVANCE_DAYS) {
    const dayHint =
      daysUntilEvent === 0
        ? 'el evento es hoy'
        : `faltan ${daysUntilEvent} ${daysUntilEvent === 1 ? 'día' : 'días'}`;
    return {
      canCancel: false,
      canChangeEvent: true,
      isPast: false,
      daysUntilEvent,
      minAdvanceDays: CANCELLATION_MIN_ADVANCE_DAYS,
      reason: `Ya pasó el tiempo de la política de cancelación y esta acción no está habilitada. Los viajes están previstos para una fecha y no se permiten devoluciones ni cancelaciones dentro de los ${CANCELLATION_MIN_ADVANCE_DAYS} días previos (misma semana) del evento (${dayHint}).`,
    };
  }
  return {
    canCancel: true,
    canChangeEvent: true,
    isPast: false,
    daysUntilEvent,
    minAdvanceDays: CANCELLATION_MIN_ADVANCE_DAYS,
  };
}

export interface EventChangePricing {
  previousTotalCOP: number;
  newTotalCOP: number;
  differenceCOP: number;
  differenceType: 'upgrade' | 'downgrade' | 'equal';
  balanceDueCOP: number;
  forfeitedDifferenceCOP: number;
  noRefundWarning: boolean;
}

export function calculateEventChangePricing(
  previousTotalCOP: number,
  newTotalCOP: number
): EventChangePricing {
  const prev = Math.max(0, Math.round(Number(previousTotalCOP) || 0));
  const next = Math.max(0, Math.round(Number(newTotalCOP) || 0));
  const diff = next - prev;
  if (diff > 0) {
    return {
      previousTotalCOP: prev,
      newTotalCOP: next,
      differenceCOP: diff,
      differenceType: 'upgrade',
      balanceDueCOP: diff,
      forfeitedDifferenceCOP: 0,
      noRefundWarning: false,
    };
  }
  if (diff < 0) {
    return {
      previousTotalCOP: prev,
      newTotalCOP: next,
      differenceCOP: diff,
      differenceType: 'downgrade',
      balanceDueCOP: 0,
      forfeitedDifferenceCOP: Math.abs(diff),
      noRefundWarning: true,
    };
  }
  return {
    previousTotalCOP: prev,
    newTotalCOP: next,
    differenceCOP: 0,
    differenceType: 'equal',
    balanceDueCOP: 0,
    forfeitedDifferenceCOP: 0,
    noRefundWarning: false,
  };
}

export function normalizeExpeditionDepartures(
  departures?: ReadonlyArray<Partial<ExpeditionDeparture>> | null,
  legacy?: {
    dateISO?: string;
    dateLabel?: string;
    totalSpots?: number;
    availableSpots?: number;
  }
): ExpeditionDeparture[] {
  const byDate = new Map<string, ExpeditionDeparture>();

  if (Array.isArray(departures) && departures.length > 0) {
    departures.forEach((raw, idx) => {
      const dateISO = String(raw?.dateISO || '').trim();
      if (!ISO_DATE_RE.test(dateISO)) return;
      const totalSpots = Math.max(1, Math.floor(Number(raw?.totalSpots) || 12));
      const availableSpots = Math.min(
        totalSpots,
        Math.max(0, Math.floor(Number(raw?.availableSpots ?? totalSpots)))
      );
      const rawLabel = String(raw?.dateLabel || '').trim();
      const dateLabel = rawLabel || formatDateISOToSpanishLabel(dateISO);
      const id =
        typeof raw?.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : `dep-${dateISO}-${idx + 1}`;
      byDate.set(dateISO, {
        id,
        dateISO,
        dateLabel,
        totalSpots,
        availableSpots,
      });
    });
  }

  if (byDate.size === 0 && legacy) {
    const fallbackISO = ISO_DATE_RE.test(String(legacy.dateISO || '').trim())
      ? String(legacy.dateISO).trim()
      : getTodayISO();
    const totalSpots = Math.max(1, Math.floor(Number(legacy.totalSpots) || 12));
    const availableSpots = Math.min(
      totalSpots,
      Math.max(0, Math.floor(Number(legacy.availableSpots ?? totalSpots)))
    );
    const dateLabel =
      String(legacy.dateLabel || '').trim() || formatDateISOToSpanishLabel(fallbackISO);
    byDate.set(fallbackISO, {
      id: `dep-${fallbackISO}`,
      dateISO: fallbackISO,
      dateLabel,
      totalSpots,
      availableSpots,
    });
  }

  return Array.from(byDate.values())
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO))
    .slice(0, MAX_EXPEDITION_DEPARTURES);
}

export function getExpeditionDepartures(
  exp: Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>
): ExpeditionDeparture[] {
  return normalizeExpeditionDepartures(exp.departures, {
    dateISO: exp.dateISO,
    dateLabel: exp.dateLabel,
    totalSpots: exp.totalSpots,
    availableSpots: exp.availableSpots,
  });
}

export function getBookableDepartures(
  exp: Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>,
  todayISO: string = getTodayISO()
): ExpeditionDeparture[] {
  return getExpeditionDepartures(exp).filter((d) => !isDeparturePast(d.dateISO, todayISO));
}

export function getPrimaryDeparture(
  exp: Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>,
  todayISO: string = getTodayISO()
): ExpeditionDeparture | null {
  const all = getExpeditionDepartures(exp);
  if (all.length === 0) return null;
  const upcoming = all.filter((d) => !isDeparturePast(d.dateISO, todayISO));
  if (upcoming.length > 0) {
    return upcoming.find((d) => d.availableSpots > 0) || upcoming[0];
  }
  return all[all.length - 1];
}

export function syncExpeditionSummaryFromDepartures<
  T extends Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>
>(exp: T, todayISO: string = getTodayISO()): T {
  const normalized = getExpeditionDepartures(exp);
  exp.departures = normalized;
  const primary = getPrimaryDeparture({ ...exp, departures: normalized }, todayISO);
  if (primary) {
    exp.dateISO = primary.dateISO;
    exp.dateLabel = primary.dateLabel;
    exp.totalSpots = primary.totalSpots;
    exp.availableSpots = primary.availableSpots;
  }
  return exp;
}

export function isExpeditionPast(
  exp: Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>,
  todayISO: string = getTodayISO()
): boolean {
  return getBookableDepartures(exp, todayISO).length === 0;
}

export function withActiveDepartureSummary<
  T extends Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>
>(exp: T, todayISO: string = getTodayISO()): T {
  const normalized = getExpeditionDepartures(exp);
  const primary = getPrimaryDeparture({ ...exp, departures: normalized }, todayISO);
  if (!primary) {
    return { ...exp, departures: normalized };
  }
  return {
    ...exp,
    departures: normalized,
    dateISO: primary.dateISO,
    dateLabel: primary.dateLabel,
    totalSpots: primary.totalSpots,
    availableSpots: primary.availableSpots,
  };
}

export function sortExpeditionsChronologically(
  expeditions: Expedition[],
  todayISO: string = getTodayISO()
): Expedition[] {
  const safe = Array.isArray(expeditions) ? expeditions : [];
  return safe
    .map((exp) => {
      const synced = withActiveDepartureSummary(exp, todayISO);
      const isPast = isExpeditionPast(synced, todayISO);
      return { exp: synced, isPast };
    })
    .sort((a, b) => {
      if (a.isPast !== b.isPast) {
        return a.isPast ? 1 : -1;
      }
      const dateA = String(a.exp.dateISO || '').trim();
      const dateB = String(b.exp.dateISO || '').trim();
      if (!a.isPast) {
        if (dateA !== dateB) {
          if (!ISO_DATE_RE.test(dateA)) return 1;
          if (!ISO_DATE_RE.test(dateB)) return -1;
          return dateA.localeCompare(dateB);
        }
        const openA = a.exp.availableSpots > 0 ? 0 : 1;
        const openB = b.exp.availableSpots > 0 ? 0 : 1;
        if (openA !== openB) return openA - openB;
      } else if (dateA !== dateB) {
        if (!ISO_DATE_RE.test(dateA)) return 1;
        if (!ISO_DATE_RE.test(dateB)) return -1;
        return dateB.localeCompare(dateA);
      }
      return a.exp.title.localeCompare(b.exp.title, 'es', { sensitivity: 'base' });
    })
    .map((entry) => entry.exp);
}

export const REGISTRATION_CUTOFF_DAYS_BEFORE = 4; // e.g. Sunday - 4 days = Wednesday (leaves 3 full days before event)
export const REGISTRATION_CUTOFF_HOUR_COT = 12; // 12:00 PM noon Colombia time (UTC-5)

/**
 * Returns the UTC timestamp (ms) when public registration closes for a departure:
 * 4 calendar days before the event at 12:00 PM Colombia time (UTC-5, no DST),
 * leaving 3 full days before the event.
 * Example: Sunday 2027-01-17 -> Wednesday 2027-01-13 12:00:00-05:00 (17:00:00Z).
 */
export function getDepartureRegistrationCutoffMs(dateISO?: string | null): number | null {
  const clean = String(dateISO || '').trim();
  if (!ISO_DATE_RE.test(clean)) return null;
  const [y, m, d] = clean.split('-').map(Number);
  return Date.UTC(
    y,
    m - 1,
    d - REGISTRATION_CUTOFF_DAYS_BEFORE,
    REGISTRATION_CUTOFF_HOUR_COT + 5,
    0,
    0,
    0
  );
}

/**
 * Formats the public registration cutoff in Spanish (Colombia time), e.g. "mié, 13 ene · 12:00 m.".
 */
export function formatDepartureRegistrationCutoff(dateISO?: string | null): string {
  const cutoffMs = getDepartureRegistrationCutoffMs(dateISO);
  if (cutoffMs === null) return '';
  try {
    const label = new Intl.DateTimeFormat('es-CO', {
      timeZone: 'America/Bogota',
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    }).format(new Date(cutoffMs));
    return `${label} · 12:00 m.`;
  } catch {
    return '';
  }
}

/**
 * Returns true if public registration is closed for a departure:
 * either the departure date is already in the past, or the current Colombia time
 * has reached the cutoff (3 full days before the event, i.e. 4 days prior at 12:00 p.m.).
 */
export function isDepartureRegistrationClosed(
  dateISO?: string | null,
  nowMs: number = Date.now(),
  todayISO: string = getTodayISO()
): boolean {
  const clean = String(dateISO || '').trim();
  if (!clean) return false;
  if (isDeparturePast(clean, todayISO)) return true;
  const cutoffMs = getDepartureRegistrationCutoffMs(clean);
  if (cutoffMs === null) return false;
  return nowMs >= cutoffMs;
}

/**
 * Returns true when the user holds any assigned staff/operational role
 * (principal, sub_principal, guia, editor) and may inspect hidden post-cutoff events.
 */
export function hasAssignedStaffRole(
  user?: { role?: string | null; adminRole?: string | null } | null
): boolean {
  if (!user) return false;
  return user.role === 'admin' || Boolean(user.adminRole);
}

export function getOpenPublicDepartures(
  exp: Pick<Expedition, 'departures' | 'dateISO' | 'dateLabel' | 'totalSpots' | 'availableSpots'>,
  nowMs: number = Date.now(),
  todayISO: string = getTodayISO()
): ExpeditionDeparture[] {
  return getExpeditionDepartures(exp).filter(
    (d) => !isDepartureRegistrationClosed(d.dateISO, nowMs, todayISO)
  );
}

function getEffectiveNowMsForToday(todayISO?: string, explicitNowMs?: number): number {
  if (typeof explicitNowMs === 'number' && Number.isFinite(explicitNowMs)) {
    return explicitNowMs;
  }
  if (todayISO && ISO_DATE_RE.test(todayISO.trim())) {
    const [y, m, d] = todayISO.trim().split('-').map(Number);
    // Start of given calendar day in Colombia time (UTC-5) for deterministic callers.
    return Date.UTC(y, m - 1, d, 5, 0, 0, 0);
  }
  return Date.now();
}

export interface PublicSalesExpeditionsOptions {
  nowMs?: number;
  includeClosedForStaff?: boolean;
}

export function getPublicSalesExpeditions(
  expeditions: Expedition[],
  todayISO?: string,
  options?: PublicSalesExpeditionsOptions
): Expedition[] {
  const safe = Array.isArray(expeditions) ? expeditions : [];
  const effectiveToday = todayISO || getTodayISO();
  const effectiveNowMs = getEffectiveNowMsForToday(todayISO, options?.nowMs);
  const includeClosedForStaff = Boolean(options?.includeClosedForStaff);

  if (includeClosedForStaff) {
    return sortExpeditionsChronologically(
      safe.filter((exp) => !isExpeditionPast(exp, effectiveToday)),
      effectiveToday
    );
  }

  const openOnly: Expedition[] = [];
  for (const exp of safe) {
    const openDepartures = getOpenPublicDepartures(exp, effectiveNowMs, effectiveToday);
    if (openDepartures.length === 0) continue;
    openOnly.push(
      withActiveDepartureSummary(
        { ...exp, departures: openDepartures },
        effectiveToday
      )
    );
  }

  return sortExpeditionsChronologically(openOnly, effectiveToday);
}

export const DEFAULT_MINOR_MAX_AGE = 17;

export interface GroupDiscountRule {
  minSpots: number;
  percent: number;
}

export const DEFAULT_FIRST_TRIP_DISCOUNT_PERCENT = 10;
export const MAX_FIRST_TRIP_DISCOUNT_PERCENT = 90;

export function normalizeFirstTripDiscountPercent(percent?: number | string | null): number {
  if (percent === null || percent === undefined || percent === '') {
    return DEFAULT_FIRST_TRIP_DISCOUNT_PERCENT;
  }
  const parsed = Math.floor(Number(percent));
  if (!Number.isFinite(parsed)) return DEFAULT_FIRST_TRIP_DISCOUNT_PERCENT;
  return Math.max(0, Math.min(MAX_FIRST_TRIP_DISCOUNT_PERCENT, parsed));
}

export function isUserEligibleForFirstTripDiscount(
  user: { id?: string | null; email?: string | null } | null | undefined,
  reservations: ReadonlyArray<{
    userId?: string | null;
    email?: string | null;
    bookedByEmail?: string | null;
    status?: string | null;
    bookingCategory?: string | null;
  }>
): boolean {
  if (!user) return false;
  const userId = String(user.id || '').trim();
  const userEmail = String(user.email || '').trim().toLowerCase();
  if (!userId && !userEmail) return false;

  const hasPreviousActiveExpedition = (reservations || []).some((r) => {
    if (!r) return false;
    if (r.status === 'Cancelada') return false;
    if (r.bookingCategory === 'private-guide') return false;
    const matchesId = Boolean(userId && r.userId && r.userId === userId);
    const matchesEmail = Boolean(
      userEmail &&
        ((r.email && r.email.trim().toLowerCase() === userEmail) ||
          (r.bookedByEmail && r.bookedByEmail.trim().toLowerCase() === userEmail))
    );
    return matchesId || matchesEmail;
  });

  return !hasPreviousActiveExpedition;
}

export const PRE_BONUS_SURCHARGE_THRESHOLD_COP = 120_000;
export const PRE_BONUS_SURCHARGE_PERCENT = 7;

/**
 * Determines whether the +7% pre-redemption price adjustment applies to events
 * priced above $120.000 COP for the given visitor/member:
 * - Only active while the first-trip welcome bonus is enabled (> 0%).
 * - Applies to unauthenticated visitors and to logged-in members who have NOT
 *   yet redeemed their first-trip bonus.
 * - Stops applying immediately once the member redeems their bonus.
 */
export function shouldApplyPreFirstTripBonusMarkup(
  user: { id?: string | null; email?: string | null } | null | undefined,
  reservations: ReadonlyArray<{
    userId?: string | null;
    email?: string | null;
    bookedByEmail?: string | null;
    status?: string | null;
    bookingCategory?: string | null;
  }>,
  firstTripDiscountPercent?: number | string | null
): boolean {
  const configuredPct = normalizeFirstTripDiscountPercent(firstTripDiscountPercent);
  if (configuredPct <= 0) return false;
  if (!user) return true;
  return isUserEligibleForFirstTripDiscount(user, reservations);
}

/**
 * Returns the effective unit price (COP) of an expedition:
 * - If `applyPreBonusMarkup` is true AND `realPriceCOP > 120_000`, adds +7% of the real price.
 * - Otherwise (price <= 120_000 or user already redeemed their 10% bonus), returns the real price.
 */
export function getEffectiveExpeditionPriceCOP(
  realPriceCOP: number,
  applyPreBonusMarkup: boolean
): number {
  const base = Math.max(0, Math.round(Number(realPriceCOP) || 0));
  if (!applyPreBonusMarkup || base <= PRE_BONUS_SURCHARGE_THRESHOLD_COP) {
    return base;
  }
  return Math.round(base * (1 + PRE_BONUS_SURCHARGE_PERCENT / 100));
}

export interface MinorDiscountRule {
  percent: number;
  maxAge: number;
}

export interface ReservationPricing {
  subtotalCOP: number;
  specialDiscountAmountCOP: number;
  specialDiscountApplied: boolean;
  discountPercent: number;
  discountAmountCOP: number;
  minorCount: number;
  minorEligibleCount: number;
  minorDiscountPercent: number;
  minorMaxAge: number;
  minorDiscountAmountCOP: number;
  minorApplied: boolean;
  firstTripDiscountPercent: number;
  firstTripDiscountAmountCOP: number;
  firstTripApplied: boolean;
  totalCOP: number;
  applied: boolean;
  rule: GroupDiscountRule | null;
  tiers: GroupDiscountRule[];
  activeTier: GroupDiscountRule | null;
  nextTier: GroupDiscountRule | null;
  spotsNeededForDiscount: number;
  spotsNeededForNextTier: number;
}

export function normalizeMinorDiscountRule(
  percent?: number | null,
  maxAge?: number | null
): MinorDiscountRule | null {
  if (percent === null || percent === undefined) return null;
  const pct = Math.floor(Number(percent));
  if (!Number.isFinite(pct) || pct < 1 || pct > 100) return null;
  const rawMax = maxAge === null || maxAge === undefined ? DEFAULT_MINOR_MAX_AGE : Math.floor(Number(maxAge));
  const clampedMaxAge =
    Number.isFinite(rawMax) && rawMax >= 1 && rawMax <= DEFAULT_MINOR_MAX_AGE
      ? rawMax
      : DEFAULT_MINOR_MAX_AGE;
  return { percent: pct, maxAge: clampedMaxAge };
}

export function normalizeGroupDiscountRule(
  minSpots?: number | null,
  percent?: number | null
): GroupDiscountRule | null {
  if (minSpots === null || minSpots === undefined || percent === null || percent === undefined) {
    return null;
  }
  const min = Number(minSpots);
  const pct = Number(percent);
  if (!Number.isInteger(min) || !Number.isInteger(pct)) {
    return null;
  }
  if (min < 2 || pct < 1 || pct > 90) {
    return null;
  }
  return { minSpots: min, percent: pct };
}

export function normalizeGroupDiscountTiers(
  tiers?: ReadonlyArray<{ minSpots?: number | null; percent?: number | null }> | null,
  legacyMinSpots?: number | null,
  legacyPercent?: number | null
): GroupDiscountRule[] {
  if (Array.isArray(tiers)) {
    const byMinSpots = new Map<number, number>();
    for (const raw of tiers) {
      const normalized = normalizeGroupDiscountRule(raw?.minSpots, raw?.percent);
      if (normalized) {
        byMinSpots.set(normalized.minSpots, normalized.percent);
      }
    }
    return Array.from(byMinSpots.entries())
      .map(([minSpots, percent]) => ({ minSpots, percent }))
      .sort((a, b) => a.minSpots - b.minSpots)
      .slice(0, MAX_GROUP_DISCOUNT_TIERS);
  }
  if (tiers === null) {
    return [];
  }
  const legacy = normalizeGroupDiscountRule(legacyMinSpots, legacyPercent);
  return legacy ? [legacy] : [];
}

export function getExpeditionDiscountTiers(exp: {
  groupDiscountTiers?: ReadonlyArray<{ minSpots?: number | null; percent?: number | null }> | null;
  groupDiscountMinSpots?: number | null;
  groupDiscountPercent?: number | null;
}): GroupDiscountRule[] {
  return normalizeGroupDiscountTiers(
    exp.groupDiscountTiers,
    exp.groupDiscountMinSpots,
    exp.groupDiscountPercent
  );
}

export function formatGroupDiscountSummary(
  tiers: ReadonlyArray<GroupDiscountRule>,
  style: 'compact' | 'descriptive' = 'compact'
): string | null {
  if (!tiers || tiers.length === 0) return null;
  const first = tiers[0];
  if (tiers.length === 1) {
    return style === 'compact'
      ? `-${first.percent}% desde ${first.minSpots} cupos`
      : `Descuento grupal ${first.percent}% desde ${first.minSpots} cupos`;
  }
  const maxPercent = Math.max(...tiers.map((t) => t.percent));
  return style === 'compact'
    ? `Hasta ${maxPercent}% desde ${first.minSpots} cupos`
    : `Descuentos hasta ${maxPercent}% desde ${first.minSpots} cupos`;
}

export function calculateReservationPricing(
  priceCOP: number,
  spots: number,
  discount?: {
    tiers?: ReadonlyArray<{ minSpots?: number | null; percent?: number | null }> | null;
    minSpots?: number | null;
    percent?: number | null;
    minorDiscountPercent?: number | null;
    minorMaxAge?: number | null;
    travelers?: ReadonlyArray<{ age?: number | string; isMinor?: boolean }>;
    firstTripDiscountPercent?: number | null;
    firstTripEligible?: boolean;
    additionalSpotPriceCOP?: number | null;
  }
): ReservationPricing {
  const unitPrice = Math.max(0, Math.round(Number(priceCOP) || 0));
  const rawAdditional =
    discount?.additionalSpotPriceCOP != null
      ? Math.max(0, Math.round(Number(discount.additionalSpotPriceCOP) || 0))
      : unitPrice;
  const additionalUnitPrice = Math.min(unitPrice, rawAdditional);
  const safeSpots = Math.max(0, Math.floor(Number(spots) || 0));
  const subtotalCOP = unitPrice * safeSpots;
  const additionalSpotsCount = Math.max(0, safeSpots - 1);
  const specialDiscountAmountCOP =
    additionalSpotsCount > 0 ? (unitPrice - additionalUnitPrice) * additionalSpotsCount : 0;
  const specialDiscountApplied = specialDiscountAmountCOP > 0;
  const tiers = normalizeGroupDiscountTiers(
    discount?.tiers,
    discount?.minSpots,
    discount?.percent
  );
  const minorRule = normalizeMinorDiscountRule(
    discount?.minorDiscountPercent,
    discount?.minorMaxAge
  );

  let minorCount = 0;
  let minorEligibleCount = 0;
  let minorDiscountAmountCOP = 0;
  let principalSpotMinorDiscount = 0;
  let principalTravelerMinorEligible = false;
  const travelersList = Array.isArray(discount?.travelers)
    ? discount!.travelers!.slice(0, safeSpots)
    : [];

  for (let i = 0; i < travelersList.length; i++) {
    const t = travelersList[i];
    const rawAge = String(t?.age ?? '').trim();
    const parsedAge = rawAge !== '' ? Number(rawAge) : NaN;
    const hasValidAge = Number.isInteger(parsedAge) && parsedAge >= 1 && parsedAge <= 110;
    const isMinorTraveler = hasValidAge ? parsedAge < 18 : Boolean(t?.isMinor);
    if (isMinorTraveler) {
      minorCount += 1;
      if (minorRule) {
        const eligibleByAge = hasValidAge ? parsedAge <= minorRule.maxAge : Boolean(t?.isMinor);
        if (eligibleByAge) {
          minorEligibleCount += 1;
          const spotBasePrice = i === 0 ? unitPrice : additionalUnitPrice;
          const spotMinorDiscount = Math.round((spotBasePrice * minorRule.percent) / 100);
          minorDiscountAmountCOP += spotMinorDiscount;
          if (i === 0) {
            principalTravelerMinorEligible = true;
            principalSpotMinorDiscount = spotMinorDiscount;
          }
        }
      }
    }
  }

  const baseAfterSpecialDiscount = Math.max(0, subtotalCOP - specialDiscountAmountCOP);
  minorDiscountAmountCOP = Math.min(baseAfterSpecialDiscount, minorDiscountAmountCOP);
  const minorApplied = minorEligibleCount > 0 && minorDiscountAmountCOP > 0;

  // First-trip welcome bonus applies ONLY to the 1 principal spot (traveler #1)
  const rawFirstTripPct =
    discount?.firstTripEligible && discount.firstTripDiscountPercent != null
      ? Math.max(0, Math.min(MAX_FIRST_TRIP_DISCOUNT_PERCENT, Math.floor(Number(discount.firstTripDiscountPercent) || 0)))
      : 0;
  const principalSpotBase = principalTravelerMinorEligible
    ? Math.max(0, unitPrice - principalSpotMinorDiscount)
    : unitPrice;
  const firstTripDiscountAmountCOP =
    rawFirstTripPct > 0 && safeSpots >= 1
      ? Math.min(principalSpotBase, Math.round((principalSpotBase * rawFirstTripPct) / 100))
      : 0;
  const firstTripApplied = firstTripDiscountAmountCOP > 0;
  const firstTripDiscountPercent = firstTripApplied ? rawFirstTripPct : 0;

  const subtotalAfterSpotDiscounts = Math.max(
    0,
    baseAfterSpecialDiscount - minorDiscountAmountCOP - firstTripDiscountAmountCOP
  );

  let activeTier: GroupDiscountRule | null = null;
  let nextTier: GroupDiscountRule | null = null;

  for (const tier of tiers) {
    if (safeSpots >= tier.minSpots) {
      activeTier = tier;
    } else if (!nextTier) {
      nextTier = tier;
    }
  }

  const applied = Boolean(activeTier);
  const discountPercent = activeTier ? activeTier.percent : 0;
  const discountAmountCOP = activeTier
    ? Math.round((subtotalAfterSpotDiscounts * activeTier.percent) / 100)
    : 0;
  const totalCOP = Math.max(0, subtotalAfterSpotDiscounts - discountAmountCOP);
  const rule = activeTier ?? tiers[0] ?? null;
  const spotsNeededForDiscount =
    !activeTier && tiers[0] ? Math.max(0, tiers[0].minSpots - safeSpots) : 0;
  const spotsNeededForNextTier = nextTier ? Math.max(0, nextTier.minSpots - safeSpots) : 0;

  return {
    subtotalCOP,
    specialDiscountAmountCOP,
    specialDiscountApplied,
    discountPercent,
    discountAmountCOP,
    minorCount,
    minorEligibleCount,
    minorDiscountPercent: minorRule ? minorRule.percent : 0,
    minorMaxAge: minorRule ? minorRule.maxAge : DEFAULT_MINOR_MAX_AGE,
    minorDiscountAmountCOP,
    minorApplied,
    firstTripDiscountPercent,
    firstTripDiscountAmountCOP,
    firstTripApplied,
    totalCOP,
    applied,
    rule,
    tiers,
    activeTier,
    nextTier,
    spotsNeededForDiscount,
    spotsNeededForNextTier,
  };
}

export const TRAVELER_GENDERS: readonly TravelerGender[] = [
  'Femenino',
  'Masculino',
  'No binario',
  'Prefiero no decirlo',
] as const;

export const DOCUMENT_TYPES: readonly DocumentType[] = [
  'C.C.',
  'T.I.',
  'C.E.',
  'Pasaporte',
  'R.C.',
] as const;

export const BLOOD_TYPES: readonly BloodType[] = [
  'O+',
  'O-',
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'No sabe',
] as const;

export const TRAVELER_MEAL_OPTIONS: readonly string[] = [
  'Estándar',
  'Vegetariana',
  'Vegana',
  'Sin gluten',
  'Sin lácteos',
  'Sin carnes rojas',
  'Otra',
] as const;

export const DEFAULT_EVENT_MEAL_OPTIONS: readonly string[] = [
  'Estándar',
  'Vegetariana',
  'Vegana',
] as const;

export function calculateAgeFromBirthDate(
  birthDateISO?: string | null,
  referenceISO: string = getTodayISO()
): number | null {
  const cleanBirth = String(birthDateISO || '').trim();
  if (!ISO_DATE_RE.test(cleanBirth)) return null;
  const [by, bm, bd] = cleanBirth.split('-').map(Number);
  const [ry, rm, rd] = (ISO_DATE_RE.test(referenceISO) ? referenceISO : getTodayISO())
    .split('-')
    .map(Number);
  if (bm < 1 || bm > 12 || bd < 1 || bd > 31) return null;
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  if (!Number.isInteger(age) || age < 1 || age > 110) return null;
  return age;
}

export function normalizeDocumentIdKey(documentId?: string | null): string {
  const compact = String(documentId || '')
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/g, '');
  // Strip leading Colombian document-type prefixes when followed by digits (e.g. "CC 1085306760", "C.C. 1.085.306.760")
  return compact.replace(/^(?:pasaporte|cedula|cc|ti|ce|rc|ppt|pep|nit)(?=\d)/, '');
}

export const FORBIDDEN_BRAND_PHRASE_MESSAGE =
  'No está permitido escribir «Nariño Travels» en ninguna parte de la página.';

const FORBIDDEN_BRAND_SKIP_KEYS = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'confirmPassword',
  'dataBase64',
  'verifyDataBase64',
  'signatureDataUrl',
  'consentSignatureDataUrl',
]);

function normalizeForBrandCheck(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function containsForbiddenBrandPhrase(value?: string | null): boolean {
  if (!value) return false;
  const plain = normalizeForBrandCheck(String(value));
  return /n\s*a\s*r\s*i\s*n\s*o[\s._-]*t\s*r\s*a\s*v\s*e\s*l\s*s/i.test(plain);
}

export function stripForbiddenBrandPhrase(value: string): string {
  if (!value) return value;
  const regex = /n\s*a\s*r\s*i\s*[ñn]\s*o[\s._-]*t\s*r\s*a\s*v\s*e\s*l\s*s/gi;
  return value.replace(regex, '').replace(/ {2,}/g, ' ');
}

export function findForbiddenBrandPhraseInPayload(
  value: unknown,
  depth = 0
): string | null {
  if (depth > 8 || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (value.length > 50_000 || value.startsWith('data:')) return null;
    return containsForbiddenBrandPhrase(value) ? FORBIDDEN_BRAND_PHRASE_MESSAGE : null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findForbiddenBrandPhraseInPayload(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_BRAND_SKIP_KEYS.has(k)) continue;
      const hit = findForbiddenBrandPhraseInPayload(v, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export function normalizeExpeditionMealConfig(
  mealEnabled?: unknown,
  mealOptions?: unknown
): { mealEnabled: boolean; mealOptions: string[] } {
  const seen = new Set<string>();
  const cleanedOptions: string[] = [];

  if (Array.isArray(mealOptions)) {
    for (const raw of mealOptions) {
      if (typeof raw !== 'string') continue;
      const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleanedOptions.push(cleaned);
      if (cleanedOptions.length >= 20) break;
    }
  }

  const isEnabled = Boolean(mealEnabled);
  if (!isEnabled) {
    return {
      mealEnabled: false,
      mealOptions: cleanedOptions,
    };
  }

  return {
    mealEnabled: true,
    mealOptions: cleanedOptions.length > 0 ? cleanedOptions : [...DEFAULT_EVENT_MEAL_OPTIONS],
  };
}

export function getExpeditionMealConfig(
  exp?: Pick<Expedition, 'mealEnabled' | 'mealOptions'> | null
): { mealEnabled: boolean; mealOptions: string[] } {
  if (!exp) {
    return { mealEnabled: false, mealOptions: [] };
  }
  if (exp.mealEnabled === undefined) {
    // Legacy expeditions without explicit mealEnabled keep meal selector active only if options exist or default
    const opts = Array.isArray(exp.mealOptions) && exp.mealOptions.length > 0
      ? exp.mealOptions
      : [...DEFAULT_EVENT_MEAL_OPTIONS];
    return normalizeExpeditionMealConfig(true, opts);
  }
  return normalizeExpeditionMealConfig(exp.mealEnabled, exp.mealOptions);
}

export const DEFAULT_EXPEDITION_INCLUDES: readonly string[] = [
  'Líder de expedición local certificado',
  'Seguro de asistencia en ruta',
  'Aporte comunitario',
] as const;

export const DEFAULT_EXPEDITION_ITINERARY: readonly { time: string; activity: string }[] = [
  { time: '06:00', activity: 'Encuentro y salida hacia la ruta' },
  { time: '14:00', activity: 'Cierre y regreso' },
] as const;

export const MAX_EXPEDITION_INCLUDES = 25;
export const MAX_EXPEDITION_ITINERARY_STEPS = 30;

export function normalizeExpeditionIncludes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().replace(/\s+/g, ' ').slice(0, 220);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_EXPEDITION_INCLUDES) break;
  }
  return result;
}

export function normalizeExpeditionItinerary(
  raw: unknown
): { time: string; activity: string }[] {
  if (!Array.isArray(raw)) return [];
  const result: { time: string; activity: string }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const time = String(obj.time ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    const activity = String(obj.activity ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 280);
    if (!time && !activity) continue;
    result.push({
      time: time || 'Por definir',
      activity: activity || 'Actividad programada',
    });
    if (result.length >= MAX_EXPEDITION_ITINERARY_STEPS) break;
  }
  return result;
}

export const MAX_CONSENT_SIGNATURE_LENGTH = 120_000;
const CONSENT_SIGNATURE_PNG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]{80,}$/;

export function sanitizeConsentSignatureDataUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > MAX_CONSENT_SIGNATURE_LENGTH) return '';
  if (!CONSENT_SIGNATURE_PNG_RE.test(trimmed)) return '';
  return trimmed;
}

export const DEMO_USER_SIGNATURE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAABkCAYAAAD32uk+AAAFAElEQVR42u3dQW6jMBQG4J6iix6h6i736A265UZZ5BS5hu/EoqNKHSmTCWCD7Rj8fZLVTdUmYH7eM5C8vAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAC79frx+fX68Xn5+WlrAL2F3/fNEIJANwF4uQvAi63C3Rx5f/34HH5+2hocufoTgDwKv/F3boxCkCNXf1pgpsLv7xhsGbS/9Bh+AhDtL92GnxYY7S9dhp/qD+0vh58Xw0T4qf7Q/qL6A+0vPYWf6g/tL122vqo/tL+o/uCo7a8AFH6qP7oNQOt/Wl/VH10GoOpP9af6o4sJb/2P2PBT/aH9pcvWV/WH9pduqz8BiPaXbsJv1P7SY/srALW+3z7zj14D0Pqf6k/1R5cBqPoTfqPqjx4mv/U/c+BR6zu4+IH2l16rv0H7i/aXXqs/7S8CENWfAOSoB4D1P+H3X5ur/aXX6s/6n9bX9/2i/UX1JwARgHQTfhOVofYXAchhw++fCu9BAA4Nv5/T7bCHSZk8LoD0t8+Hpc/2az0AbwIvPHgvQRiytvpzAaTj1nfmd4ZGXv9U6E2NUKvyFLraX3YefjMV4tDA608Jvv8qwoohHCptj9PcaGB/vU0NAcimCZ4p/B4GW2sXQCKrvlAjmBJCOBSeE6F28CeG3nXhtV0FYN7KZvgdh2hHYg74xL83xH6nR0vrf0uB9mg/LwREKBjCxUJw5f+vVpFGht79eBOAeUJvrLnzS7YdiRM9JGyr6M/0ayUA50IsZlvPXSQpEcI5/lfm1r9GRbom+FSAGYJvfNKZOJT6XysnesgZfi0EYO4KbuJvnUqEcM4QjGnpJ07EocJxEBt8V2uAzwu+5AlfszKLPeAjJnjIFX7PDsCtVV/C3w2lQnhL4KYE39rqd0sAxa7vNRd0ew3AhOAb79YAQ64ALFGZbT3gHx3QN09xzG2zIeI1Vb8IsnRPX6FwDanrhxsqx5BhriVvi5n3c40NqJQLG7sIvT0E4Irge3+w47e2TimVWchUKUS91gfv73ZbjFu+yLz2bTA1WralFjX3FeSJ/XPaUvUV2sbXudtVUtrclz1qLQC3Bt/CTj/lCr6Ug6tUtZNYmUZXcbVuhK61XpWhog8FwvYUeUtLzgr4muFiyjGCr8UAjPwy7sXgW1sF5jgLz63/FFjcz7q9arXBudrMCiEYMqwdN3HzdsYQ3M/63h4CMOF2luQDeaINSb1ylqsyC4WuHL9vbXkT2uBNIdjKExSlL7hsDMHiJ4AVt64cK/RaCcCSFUyGM3CJ9qfIZL87idyO9wL7Jml/JDy5EJ40/6s8QhY7Hyq/97eY8XJkzwjAyHW+cetBvDEES7c/YQdzY6m6HGZGs49rPXF7Nv3sbpdqBmDt4Etsv2q0P7v7mKbIKr2ZNS7YGoBZPw6r5BrfXs7CB3guOWcICj6amtxFPhA15+0sNBOCw8qncXxAKcevAhMPEsF3jDCcWwMUeuy2Cvz+DcavzJWB4AN2UQXeBuHUmX5MeBJB8AG7qgK3DsEHdBWCY46bcXnqXDAaGDwnBC9Cr+sAOhfqBoz0cRa6zw3Cy8IaYLehJ4CM3kOXfoNLSBnGx+dZouwrwARXw+2Xsct5KpQqBtlZ+FgLcnw0E7wqwJU78iyohA/7Dl6WN+b5yKEFMHcmaS7EAFqpAM9CDOhyTQEAAAAAAAAAAAAAAAAAAAAAAAAAduYP7TFb7ZdeOKEAAAAASUVORK5CYII=';

export const DEMO_USER_DEFAULT_PROFILE = {
  fullName: 'Laura Camila Urbano',
  city: 'Pasto, Nariño',
  documentType: 'C.C.' as DocumentType,
  documentId: '1085001122',
  documentIssuePlace: 'Pasto, Nariño',
  birthDate: '1997-06-14',
  age: 29,
  gender: 'Femenino' as TravelerGender,
  phone: '3154829010',
  eps: 'Sanitas EPS',
  bloodType: 'O+' as BloodType,
  medicalConditions: 'Ninguna',
  emergencyContactName: 'Carlos Urbano (Padre)',
  emergencyPhone: '3128094455',
  nationality: 'Colombiana',
  profileCompleted: true,
  consentAcceptedAt: '2026-11-20T12:05:00.000Z',
  consentSignatureDataUrl: DEMO_USER_SIGNATURE_DATA_URL,
};

export function applyDemoUserDefaultsPreservingCustom<T extends MemberUser>(user: T): T {
  const emailLower = String(user.email || '').trim().toLowerCase();
  if (user.id !== 'user-demo-1' && emailLower !== 'demo@narinotribu.co') {
    return user;
  }
  const existingSig = sanitizeConsentSignatureDataUrl(user.consentSignatureDataUrl);
  const birthDate =
    user.birthDate && ISO_DATE_RE.test(String(user.birthDate).trim())
      ? String(user.birthDate).trim()
      : DEMO_USER_DEFAULT_PROFILE.birthDate;
  const computedAge = calculateAgeFromBirthDate(birthDate);
  const resolvedAge =
    typeof user.age === 'number' && user.age > 0
      ? user.age
      : computedAge ?? DEMO_USER_DEFAULT_PROFILE.age;
  const resolvedGender = TRAVELER_GENDERS.includes(String(user.gender || '') as TravelerGender)
    ? (user.gender as TravelerGender)
    : DEMO_USER_DEFAULT_PROFILE.gender;
  const resolvedDocType = DOCUMENT_TYPES.includes(String(user.documentType || '') as DocumentType)
    ? (user.documentType as DocumentType)
    : DEMO_USER_DEFAULT_PROFILE.documentType;
  const resolvedBlood = BLOOD_TYPES.includes(String(user.bloodType || '') as BloodType)
    ? (user.bloodType as BloodType)
    : DEMO_USER_DEFAULT_PROFILE.bloodType;
  const resolvedConsentAt =
    String(user.consentAcceptedAt || '').trim() || DEMO_USER_DEFAULT_PROFILE.consentAcceptedAt;
  const resolvedSig = existingSig || DEMO_USER_SIGNATURE_DATA_URL;
  const resolvedFullName =
    user.fullName && user.fullName.trim() && user.fullName.trim() !== 'Caminante Invitado'
      ? user.fullName.trim()
      : DEMO_USER_DEFAULT_PROFILE.fullName;

  const merged: T = {
    ...user,
    fullName: resolvedFullName,
    city: user.city?.trim() || DEMO_USER_DEFAULT_PROFILE.city,
    documentType: resolvedDocType,
    documentId:
      normalizeDocumentIdKey(user.documentId).length >= 5
        ? String(user.documentId).trim()
        : DEMO_USER_DEFAULT_PROFILE.documentId,
    documentIssuePlace:
      user.documentIssuePlace?.trim() || DEMO_USER_DEFAULT_PROFILE.documentIssuePlace,
    birthDate,
    age: resolvedAge,
    gender: resolvedGender,
    phone:
      String(user.phone || '').replace(/[^\d+]/g, '').length >= 7
        ? String(user.phone).trim()
        : DEMO_USER_DEFAULT_PROFILE.phone,
    eps: user.eps?.trim() || DEMO_USER_DEFAULT_PROFILE.eps,
    bloodType: resolvedBlood,
    medicalConditions:
      user.medicalConditions?.trim() || DEMO_USER_DEFAULT_PROFILE.medicalConditions,
    emergencyContactName:
      user.emergencyContactName?.trim() || DEMO_USER_DEFAULT_PROFILE.emergencyContactName,
    emergencyPhone:
      String(user.emergencyPhone || '').replace(/[^\d+]/g, '').length >= 7
        ? String(user.emergencyPhone).trim()
        : DEMO_USER_DEFAULT_PROFILE.emergencyPhone,
    nationality: user.nationality?.trim() || DEMO_USER_DEFAULT_PROFILE.nationality,
    profileCompleted: true,
    consentAcceptedAt: resolvedConsentAt,
    consentSignatureDataUrl: resolvedSig,
  };

  if (!Array.isArray(merged.consentVersions) || merged.consentVersions.length === 0) {
    merged.consentVersions = [
      {
        id: 'consent-v1-demo',
        version: 1,
        signedAt: resolvedConsentAt,
        source: 'account_profile',
        fullName: merged.fullName,
        documentType: merged.documentType || 'C.C.',
        documentId: merged.documentId || DEMO_USER_DEFAULT_PROFILE.documentId,
        documentIssuePlace:
          merged.documentIssuePlace || DEMO_USER_DEFAULT_PROFILE.documentIssuePlace,
        birthDate: merged.birthDate || DEMO_USER_DEFAULT_PROFILE.birthDate,
        age: merged.age || DEMO_USER_DEFAULT_PROFILE.age,
        gender: merged.gender || DEMO_USER_DEFAULT_PROFILE.gender,
        city: merged.city,
        email: merged.email,
        phone: merged.phone || DEMO_USER_DEFAULT_PROFILE.phone,
        eps: merged.eps || DEMO_USER_DEFAULT_PROFILE.eps,
        bloodType: merged.bloodType,
        medicalConditions: merged.medicalConditions,
        emergencyContactName:
          merged.emergencyContactName || DEMO_USER_DEFAULT_PROFILE.emergencyContactName,
        emergencyPhone: merged.emergencyPhone || DEMO_USER_DEFAULT_PROFILE.emergencyPhone,
        nationality: merged.nationality || DEMO_USER_DEFAULT_PROFILE.nationality,
        signatureDataUrl: resolvedSig,
      },
    ];
  }

  return merged;
}

export function shouldRequireProfileConsent(user?: MemberUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin') return false;
  return !user.profileCompleted || !user.consentAcceptedAt;
}

export function isMemberProfileLockedForDirectBooking(user?: MemberUser | null): boolean {
  if (!user || !user.profileCompleted || !user.consentAcceptedAt) return false;
  if (normalizeDocumentIdKey(user.documentId).length < 5) return false;
  return Boolean(
    user.fullName?.trim() &&
      user.documentIssuePlace?.trim() &&
      user.birthDate?.trim() &&
      user.phone?.trim() &&
      user.eps?.trim() &&
      user.emergencyContactName?.trim() &&
      user.emergencyPhone?.trim()
  );
}

export interface PurchaseConsentFieldCheck {
  key: string;
  label: string;
  ok: boolean;
}

export interface PurchaseConsentStatus {
  canPurchase: boolean;
  reason: 'unauthenticated' | 'incomplete_consent' | 'ready';
  missingFields: string[];
  missingLabels: string[];
  message: string;
}

/**
 * Enforces that NO user (member or admin) can perform any purchase in the platform
 * (expeditions, store orders, or private guide bookings) until every required informed
 * consent field, drawn signature, and terms acceptance are completely filled and saved.
 */
export function getUserPurchaseConsentStatus(user?: MemberUser | null): PurchaseConsentStatus {
  if (!user) {
    return {
      canPurchase: false,
      reason: 'unauthenticated',
      missingFields: [],
      missingLabels: [],
      message:
        'Debes iniciar sesión y tener todos los datos de tu consentimiento informado llenos y firmados antes de comprar.',
    };
  }

  const birthDateClean = String(user.birthDate || '').trim();
  const checks: PurchaseConsentFieldCheck[] = [
    {
      key: 'fullName',
      label: 'Nombre completo',
      ok: String(user.fullName || '').trim().length >= 3,
    },
    {
      key: 'documentType',
      label: 'Tipo de documento',
      ok: DOCUMENT_TYPES.includes(String(user.documentType || '') as DocumentType),
    },
    {
      key: 'documentId',
      label: 'Número de documento',
      ok: normalizeDocumentIdKey(user.documentId).length >= 5,
    },
    {
      key: 'documentIssuePlace',
      label: 'Lugar de expedición',
      ok: String(user.documentIssuePlace || '').trim().length >= 2,
    },
    {
      key: 'birthDate',
      label: 'Fecha de nacimiento',
      ok:
        ISO_DATE_RE.test(birthDateClean) &&
        calculateAgeFromBirthDate(birthDateClean) !== null,
    },
    {
      key: 'gender',
      label: 'Género',
      ok: TRAVELER_GENDERS.includes(String(user.gender || '') as TravelerGender),
    },
    {
      key: 'city',
      label: 'Ciudad o municipio',
      ok: String(user.city || '').trim().length >= 2,
    },
    {
      key: 'email',
      label: 'Correo electrónico',
      ok: EMAIL_RE.test(String(user.email || '').trim().toLowerCase()),
    },
    {
      key: 'phone',
      label: 'Teléfono / WhatsApp',
      ok: String(user.phone || '').replace(/[^\d+]/g, '').length >= 7,
    },
    {
      key: 'eps',
      label: 'EPS o seguro médico',
      ok: String(user.eps || '').trim().length >= 2,
    },
    {
      key: 'bloodType',
      label: 'Tipo de sangre (RH)',
      ok: BLOOD_TYPES.includes(String(user.bloodType || '') as BloodType),
    },
    {
      key: 'emergencyContactName',
      label: 'Contacto de emergencia',
      ok: String(user.emergencyContactName || '').trim().length >= 3,
    },
    {
      key: 'emergencyPhone',
      label: 'Teléfono de emergencia',
      ok: String(user.emergencyPhone || '').replace(/[^\d+]/g, '').length >= 7,
    },
    {
      key: 'consentSignatureDataUrl',
      label: 'Firma manuscrita del consentimiento',
      ok: Boolean(sanitizeConsentSignatureDataUrl(user.consentSignatureDataUrl)),
    },
    {
      key: 'consentAcceptedAt',
      label: 'Aceptación de términos y consentimiento',
      ok:
        Boolean(String(user.consentAcceptedAt || '').trim()) &&
        Boolean(user.profileCompleted),
    },
  ];

  const missing = checks.filter((c) => !c.ok);
  if (missing.length > 0) {
    return {
      canPurchase: false,
      reason: 'incomplete_consent',
      missingFields: missing.map((m) => m.key),
      missingLabels: missing.map((m) => m.label),
      message:
        'Debes llenar y firmar todos los datos del consentimiento informado antes de realizar cualquier compra.',
    };
  }

  return {
    canPurchase: true,
    reason: 'ready',
    missingFields: [],
    missingLabels: [],
    message: '',
  };
}

export interface MemberProfileInput {
  fullName: string;
  documentType?: string;
  documentId: string;
  documentIssuePlace: string;
  birthDate: string;
  age?: number | string;
  gender?: string;
  city: string;
  email: string;
  phone: string;
  eps: string;
  bloodType: string;
  medicalConditions?: string;
  emergencyContactName: string;
  emergencyPhone: string;
  nationality?: string;
  consentSignatureDataUrl?: string;
  consentAccepted: boolean;
}

export interface NormalizedMemberProfile {
  fullName: string;
  documentType: DocumentType;
  documentId: string;
  documentIssuePlace: string;
  birthDate: string;
  age: number;
  gender: TravelerGender;
  city: string;
  phone: string;
  eps: string;
  bloodType: BloodType;
  medicalConditions: string;
  emergencyContactName: string;
  emergencyPhone: string;
  nationality: string;
  consentSignatureDataUrl: string;
}

export function validateMemberProfileInput(
  input: MemberProfileInput,
  referenceISO: string = getTodayISO()
): { errors: Record<string, string>; normalized: NormalizedMemberProfile } {
  const errors: Record<string, string> = {};
  const fullName = String(input.fullName || '').trim();
  const documentType: DocumentType = DOCUMENT_TYPES.includes(
    String(input.documentType || '') as DocumentType
  )
    ? (input.documentType as DocumentType)
    : 'C.C.';
  const documentId = String(input.documentId || '').trim();
  const documentIssuePlace = String(input.documentIssuePlace || '').trim();
  const birthDate = String(input.birthDate || '').trim();
  const computedAge = calculateAgeFromBirthDate(birthDate, referenceISO);
  const manualAge = Number(input.age);
  const resolvedAge =
    computedAge !== null
      ? computedAge
      : Number.isInteger(manualAge) && manualAge >= 1 && manualAge <= 110
      ? manualAge
      : 0;
  const gender: TravelerGender = TRAVELER_GENDERS.includes(
    String(input.gender || '') as TravelerGender
  )
    ? (input.gender as TravelerGender)
    : 'Prefiero no decirlo';
  const city = String(input.city || '').trim();
  const email = String(input.email || '').trim().toLowerCase();
  const phone = String(input.phone || '').trim();
  const eps = String(input.eps || '').trim();
  const bloodType: BloodType = BLOOD_TYPES.includes(String(input.bloodType || '') as BloodType)
    ? (input.bloodType as BloodType)
    : 'No sabe';
  const medicalConditions = String(input.medicalConditions || '').trim() || 'Ninguna';
  const emergencyContactName = String(input.emergencyContactName || '').trim();
  const emergencyPhone = String(input.emergencyPhone || '').trim();
  const nationality = String(input.nationality || '').trim() || 'Colombiana';
  const consentSignatureDataUrl = sanitizeConsentSignatureDataUrl(input.consentSignatureDataUrl);

  if (fullName.length < 3) {
    errors.fullName = 'Ingresa tu nombre completo (mín. 3 caracteres).';
  }
  if (!DOCUMENT_TYPES.includes(String(input.documentType || 'C.C.') as DocumentType)) {
    errors.documentType = 'Selecciona el tipo de documento.';
  }
  if (documentId.length < 5) {
    errors.documentId = 'Ingresa tu número de documento (mín. 5 caracteres).';
  }
  if (documentIssuePlace.length < 2) {
    errors.documentIssuePlace = 'Indica el lugar de expedición del documento.';
  }
  if (!ISO_DATE_RE.test(birthDate) || computedAge === null) {
    errors.birthDate = 'Selecciona una fecha de nacimiento válida.';
  }
  if (!TRAVELER_GENDERS.includes(String(input.gender || '') as TravelerGender)) {
    errors.gender = 'Selecciona tu género.';
  }
  if (city.length < 2) {
    errors.city = 'Indica tu ciudad de residencia o salida.';
  }
  if (!EMAIL_RE.test(email)) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (phone.replace(/[^\d+]/g, '').length < 7) {
    errors.phone = 'Ingresa un teléfono / WhatsApp válido (mín. 7 dígitos).';
  }
  if (eps.length < 2) {
    errors.eps = 'Indica tu EPS o seguro médico vigente.';
  }
  if (!BLOOD_TYPES.includes(String(input.bloodType || '') as BloodType)) {
    errors.bloodType = 'Selecciona tu tipo de sangre (RH).';
  }
  if (emergencyContactName.length < 3) {
    errors.emergencyContactName = 'Indica el nombre y parentesco del contacto de emergencia.';
  }
  if (emergencyPhone.replace(/[^\d+]/g, '').length < 7) {
    errors.emergencyPhone = 'Ingresa un teléfono de emergencia válido (mín. 7 dígitos).';
  }
  if (!consentSignatureDataUrl) {
    errors.consentSignatureDataUrl =
      'Dibuja tu firma en el recuadro para firmar el consentimiento informado.';
  }
  if (input.consentAccepted !== true) {
    errors.consentAccepted =
      'Debes marcar la casilla de visto bueno aceptando el consentimiento informado y los términos y condiciones.';
  }

  return {
    errors,
    normalized: {
      fullName: fullName.slice(0, 120),
      documentType,
      documentId: documentId.slice(0, 40),
      documentIssuePlace: documentIssuePlace.slice(0, 80),
      birthDate,
      age: resolvedAge,
      gender,
      city: city.slice(0, 80),
      phone: phone.slice(0, 30),
      eps: eps.slice(0, 80),
      bloodType,
      medicalConditions: medicalConditions.slice(0, 240),
      emergencyContactName: emergencyContactName.slice(0, 120),
      emergencyPhone: emergencyPhone.slice(0, 30),
      nationality: nationality.slice(0, 60),
      consentSignatureDataUrl,
    },
  };
}

export function appendConsentVersionHistory(params: {
  existingVersions?: ReadonlyArray<ConsentVersion>;
  previousUserSnapshot?: Partial<MemberUser> | null;
  claimedGuestVersions?: ReadonlyArray<ConsentVersion>;
  newProfile: NormalizedMemberProfile;
  email: string;
  signedAt: string;
  source?: ConsentVersionSource;
  makeId?: (version: number) => string;
}): ConsentVersion[] {
  const {
    existingVersions = [],
    previousUserSnapshot,
    claimedGuestVersions = [],
    newProfile,
    email,
    signedAt,
    source = 'account_profile',
    makeId = (v) => `cv-v${v}-${Date.now()}`,
  } = params;

  const history: ConsentVersion[] = [];

  // 1. Preserve any unclaimed guest/companion consent versions first (when claiming a cédula on signup)
  if (existingVersions.length === 0 && claimedGuestVersions.length > 0) {
    for (const gv of claimedGuestVersions) {
      history.push({
        ...gv,
        version: history.length + 1,
        source: gv.source === 'companion_booking' ? 'claimed_from_booking' : gv.source,
      });
    }
  }

  // 2. Preserve all previously recorded account versions intact
  for (const ev of existingVersions) {
    history.push({
      ...ev,
      version: history.length + 1,
    });
  }

  // 3. Backfill legacy single-consent users so their original consent is NEVER lost on first edit
  if (
    existingVersions.length === 0 &&
    previousUserSnapshot?.consentAcceptedAt &&
    previousUserSnapshot.documentId &&
    previousUserSnapshot.fullName
  ) {
    const prevDocKey = normalizeDocumentIdKey(previousUserSnapshot.documentId);
    const alreadyInHistory = history.some(
      (h) =>
        normalizeDocumentIdKey(h.documentId) === prevDocKey &&
        h.signedAt === previousUserSnapshot.consentAcceptedAt
    );
    if (!alreadyInHistory) {
      const prevVersionNum = history.length + 1;
      const prevAge =
        calculateAgeFromBirthDate(previousUserSnapshot.birthDate) ??
        (typeof previousUserSnapshot.age === 'number' && previousUserSnapshot.age > 0
          ? previousUserSnapshot.age
          : 18);
      history.push({
        id: makeId(prevVersionNum),
        version: prevVersionNum,
        signedAt: previousUserSnapshot.consentAcceptedAt,
        source: 'account_profile',
        fullName: previousUserSnapshot.fullName.trim(),
        documentType: previousUserSnapshot.documentType || 'C.C.',
        documentId: previousUserSnapshot.documentId.trim(),
        documentIssuePlace: String(previousUserSnapshot.documentIssuePlace || '').trim(),
        birthDate: String(previousUserSnapshot.birthDate || '').trim(),
        age: prevAge,
        gender: previousUserSnapshot.gender || 'Prefiero no decirlo',
        city: String(previousUserSnapshot.city || '').trim(),
        email: String(previousUserSnapshot.email || email).trim().toLowerCase(),
        phone: String(previousUserSnapshot.phone || '').trim(),
        eps: String(previousUserSnapshot.eps || '').trim(),
        bloodType: previousUserSnapshot.bloodType,
        medicalConditions: String(previousUserSnapshot.medicalConditions || '').trim() || undefined,
        emergencyContactName: String(previousUserSnapshot.emergencyContactName || '').trim(),
        emergencyPhone: String(previousUserSnapshot.emergencyPhone || '').trim(),
        nationality: String(previousUserSnapshot.nationality || 'Colombiana').trim(),
        signatureDataUrl: sanitizeConsentSignatureDataUrl(
          previousUserSnapshot.consentSignatureDataUrl
        ) || undefined,
      });
    }
  }

  // 4. Append the newly signed consent as the next sequential immutable version
  const nextVersionNum = history.length + 1;
  history.push({
    id: makeId(nextVersionNum),
    version: nextVersionNum,
    signedAt,
    source,
    fullName: newProfile.fullName,
    documentType: newProfile.documentType,
    documentId: newProfile.documentId,
    documentIssuePlace: newProfile.documentIssuePlace,
    birthDate: newProfile.birthDate,
    age: newProfile.age,
    gender: newProfile.gender,
    city: newProfile.city,
    email: String(email || '').trim().toLowerCase(),
    phone: newProfile.phone,
    eps: newProfile.eps,
    bloodType: newProfile.bloodType,
    medicalConditions: newProfile.medicalConditions || undefined,
    emergencyContactName: newProfile.emergencyContactName,
    emergencyPhone: newProfile.emergencyPhone,
    nationality: newProfile.nationality,
    signatureDataUrl: newProfile.consentSignatureDataUrl || undefined,
  });

  return history;
}

export function upsertGuestConsentProfile(
  existingList: ReadonlyArray<GuestConsentProfile>,
  traveler: TravelerInfo,
  options?: {
    createdByUserId?: string | null;
    nowIso?: string;
    makeId?: (prefix: string) => string;
  }
): GuestConsentProfile[] {
  const docKey = normalizeDocumentIdKey(traveler.documentId);
  if (docKey.length < 5 || traveler.isMinor || !traveler.consentAccepted) {
    return [...existingList];
  }

  const nowIso = options?.nowIso || traveler.consentAcceptedAt || new Date().toISOString();
  const makeId = options?.makeId || ((prefix: string) => `${prefix}-${Date.now()}`);
  const cleanSig = sanitizeConsentSignatureDataUrl(traveler.consentSignatureDataUrl) || undefined;
  const docType: DocumentType = DOCUMENT_TYPES.includes(traveler.documentType as DocumentType)
    ? (traveler.documentType as DocumentType)
    : 'C.C.';
  const gender: TravelerGender = TRAVELER_GENDERS.includes(traveler.gender as TravelerGender)
    ? (traveler.gender as TravelerGender)
    : 'Prefiero no decirlo';
  const bloodType: BloodType | undefined = BLOOD_TYPES.includes(traveler.bloodType as BloodType)
    ? (traveler.bloodType as BloodType)
    : undefined;
  const age =
    calculateAgeFromBirthDate(traveler.birthDate) ??
    (typeof traveler.age === 'number' && traveler.age > 0 ? traveler.age : 18);

  const nextList = existingList.map((g) => ({ ...g, versions: [...(g.versions || [])] }));
  const existingIdx = nextList.findIndex(
    (g) => normalizeDocumentIdKey(g.documentId) === docKey || g.documentKey === docKey
  );

  const baseVersionData = {
    signedAt: traveler.consentAcceptedAt || nowIso,
    source: 'companion_booking' as const,
    fullName: traveler.fullName.trim(),
    documentType: docType,
    documentId: traveler.documentId.trim(),
    documentIssuePlace: String(traveler.documentIssuePlace || '').trim(),
    birthDate: String(traveler.birthDate || '').trim(),
    age,
    gender,
    city: String(traveler.departureCity || '').trim(),
    email: String(traveler.email || '').trim().toLowerCase(),
    phone: String(traveler.phone || '').trim(),
    eps: String(traveler.eps || '').trim(),
    bloodType,
    medicalConditions: String(traveler.medicalConditions || '').trim() || undefined,
    emergencyContactName: String(traveler.emergencyContactName || '').trim(),
    emergencyPhone: String(traveler.emergencyPhone || '').trim(),
    nationality: String(traveler.nationality || 'Colombiana').trim(),
    signatureDataUrl: cleanSig,
  };

  if (existingIdx >= 0) {
    const curr = nextList[existingIdx];
    const lastVer = curr.versions[curr.versions.length - 1];
    const isSameSignatureAndTimestamp =
      lastVer &&
      lastVer.signedAt === baseVersionData.signedAt &&
      lastVer.fullName === baseVersionData.fullName;
    if (!isSameSignatureAndTimestamp) {
      curr.versions.push({
        id: makeId(`gcv-v${curr.versions.length + 1}`),
        version: curr.versions.length + 1,
        ...baseVersionData,
      });
    }
    nextList[existingIdx] = {
      ...curr,
      documentKey: docKey,
      documentType: docType,
      documentId: baseVersionData.documentId,
      fullName: baseVersionData.fullName,
      documentIssuePlace: baseVersionData.documentIssuePlace || curr.documentIssuePlace,
      birthDate: baseVersionData.birthDate || curr.birthDate,
      age,
      gender,
      departureCity: baseVersionData.city || curr.departureCity,
      email: baseVersionData.email || curr.email,
      phone: baseVersionData.phone || curr.phone,
      eps: baseVersionData.eps || curr.eps,
      bloodType: bloodType || curr.bloodType,
      medicalConditions: baseVersionData.medicalConditions || curr.medicalConditions,
      emergencyContactName: baseVersionData.emergencyContactName || curr.emergencyContactName,
      emergencyPhone: baseVersionData.emergencyPhone || curr.emergencyPhone,
      nationality: baseVersionData.nationality || curr.nationality,
      consentAcceptedAt: baseVersionData.signedAt,
      consentSignatureDataUrl: cleanSig || curr.consentSignatureDataUrl,
      versions: curr.versions,
    };
    return nextList;
  }

  nextList.push({
    id: makeId('guest'),
    documentKey: docKey,
    documentType: docType,
    documentId: baseVersionData.documentId,
    fullName: baseVersionData.fullName,
    documentIssuePlace: baseVersionData.documentIssuePlace,
    birthDate: baseVersionData.birthDate,
    age,
    gender,
    departureCity: baseVersionData.city,
    email: baseVersionData.email,
    phone: baseVersionData.phone,
    eps: baseVersionData.eps,
    bloodType,
    medicalConditions: baseVersionData.medicalConditions,
    emergencyContactName: baseVersionData.emergencyContactName,
    emergencyPhone: baseVersionData.emergencyPhone,
    nationality: baseVersionData.nationality,
    consentAcceptedAt: baseVersionData.signedAt,
    consentSignatureDataUrl: cleanSig,
    createdByUserId: options?.createdByUserId ?? null,
    claimedByUserId: null,
    versions: [
      {
        id: makeId('gcv-v1'),
        version: 1,
        ...baseVersionData,
      },
    ],
  });

  return nextList;
}

export function buildRegisteredConsentDocumentKeys(
  users: ReadonlyArray<MemberUser>,
  reservations: ReadonlyArray<Reservation>,
  guestConsents: ReadonlyArray<GuestConsentProfile> = []
): Set<string> {
  const keys = new Set<string>();
  for (const u of users) {
    if (u.consentAcceptedAt) {
      const k = normalizeDocumentIdKey(u.documentId);
      if (k.length >= 5) keys.add(k);
    }
  }
  for (const g of guestConsents) {
    if (g.consentAcceptedAt) {
      const k = normalizeDocumentIdKey(g.documentId || g.documentKey);
      if (k.length >= 5) keys.add(k);
    }
  }
  for (const r of reservations) {
    const list = Array.isArray(r.travelers) ? r.travelers : [];
    for (const t of list) {
      if (t.consentAccepted && t.consentAcceptedAt) {
        const k = normalizeDocumentIdKey(t.documentId);
        if (k.length >= 5) keys.add(k);
      }
    }
  }
  return keys;
}

export function findDuplicateProfileDocumentOwner(
  documentId: string,
  users: ReadonlyArray<MemberUser>,
  excludeUserId?: string | null
): MemberUser | null {
  const key = normalizeDocumentIdKey(documentId);
  if (key.length < 5) return null;
  const match = users.find(
    (u) =>
      (!excludeUserId || u.id !== excludeUserId) &&
      normalizeDocumentIdKey(u.documentId) === key
  );
  return match || null;
}

export function findDuplicateTravelerDocumentsInList(
  travelers: ReadonlyArray<{ documentId?: string }>
): Record<number, number> {
  const seen = new Map<string, number>();
  const duplicates: Record<number, number> = {};
  for (let i = 0; i < travelers.length; i++) {
    const key = normalizeDocumentIdKey(travelers[i]?.documentId);
    if (key.length < 5) continue;
    const prevIdx = seen.get(key);
    if (prevIdx !== undefined) {
      duplicates[i] = prevIdx;
    } else {
      seen.set(key, i);
    }
  }
  return duplicates;
}

export interface DuplicateEventTravelerMatch {
  index: number;
  documentId: string;
  fullName: string;
  existingReservationCode: string;
}

export function isSameExpeditionDeparture(
  reservation: Pick<Reservation, 'expeditionId' | 'departureId' | 'departureDateISO'>,
  expeditionId: string,
  departureId?: string | null,
  departureDateISO?: string | null
): boolean {
  if (reservation.expeditionId !== expeditionId) return false;
  if (departureId && reservation.departureId && reservation.departureId === departureId) return true;
  if (
    departureDateISO &&
    reservation.departureDateISO &&
    reservation.departureDateISO === departureDateISO
  ) {
    return true;
  }
  if (!departureId && !departureDateISO) return true;
  if (!reservation.departureId && !reservation.departureDateISO) return true;
  return false;
}

export function findExistingSelfReservationInDeparture(
  existingReservations: ReadonlyArray<Reservation>,
  user: { id?: string | null; email?: string | null; documentId?: string | null },
  expeditionId: string,
  departureId?: string | null,
  departureDateISO?: string | null,
  excludeReservationId?: string | null
): Reservation | null {
  const userDocKey = normalizeDocumentIdKey(user.documentId);
  const userEmail = String(user.email || '').trim().toLowerCase();

  for (const r of existingReservations) {
    if (r.status === 'Cancelada') continue;
    if (excludeReservationId && r.id === excludeReservationId) continue;
    if (!isSameExpeditionDeparture(r, expeditionId, departureId, departureDateISO)) continue;

    if (userDocKey.length >= 5) {
      if (normalizeDocumentIdKey(r.documentId) === userDocKey) return r;
      if (
        Array.isArray(r.travelers) &&
        r.travelers.some((t) => normalizeDocumentIdKey(t.documentId) === userDocKey)
      ) {
        return r;
      }
    }

    if (r.bookingFor !== 'other') {
      if (user.id && r.userId && r.userId === user.id) return r;
      if (userEmail && r.email && r.email.trim().toLowerCase() === userEmail) return r;
    }

    // Even when bookingFor === 'other', block if an adult entry reuses the user's own email
    if (userEmail) {
      if (Array.isArray(r.travelers) && r.travelers.length > 0) {
        if (
          r.travelers.some(
            (t) => !t.isMinor && String(t.email || '').trim().toLowerCase() === userEmail
          )
        ) {
          return r;
        }
      } else if (r.email && r.email.trim().toLowerCase() === userEmail) {
        return r;
      }
    }
  }
  return null;
}

export interface DuplicateEventEmailMatch {
  index: number;
  email: string;
  existingReservationCode: string;
}

export function findDuplicateTravelerEmailsInDeparture(
  travelers: ReadonlyArray<{ email?: string; isMinor?: boolean }>,
  existingReservations: ReadonlyArray<Reservation>,
  expeditionId: string,
  departureId?: string | null,
  departureDateISO?: string | null,
  excludeReservationId?: string | null
): DuplicateEventEmailMatch[] {
  const activeEmails = new Map<string, string>();
  for (const r of existingReservations) {
    if (r.status === 'Cancelada') continue;
    if (excludeReservationId && r.id === excludeReservationId) continue;
    if (!isSameExpeditionDeparture(r, expeditionId, departureId, departureDateISO)) continue;

    const primaryIsMinor = Array.isArray(r.travelers) && r.travelers[0]?.isMinor === true;
    const primaryEmail = String(r.email || '').trim().toLowerCase();
    if (primaryEmail && !primaryIsMinor && !activeEmails.has(primaryEmail)) {
      activeEmails.set(primaryEmail, r.code);
    }
    if (Array.isArray(r.travelers)) {
      for (const t of r.travelers) {
        if (t.isMinor) continue;
        const e = String(t.email || '').trim().toLowerCase();
        if (e && !activeEmails.has(e)) {
          activeEmails.set(e, r.code);
        }
      }
    }
  }

  const matches: DuplicateEventEmailMatch[] = [];
  for (let i = 0; i < travelers.length; i++) {
    if (travelers[i]?.isMinor) continue;
    const e = String(travelers[i]?.email || '').trim().toLowerCase();
    if (!e) continue;
    const existingCode = activeEmails.get(e);
    if (existingCode) {
      matches.push({
        index: i,
        email: e,
        existingReservationCode: existingCode,
      });
    }
  }
  return matches;
}

export function findDuplicateTravelerDocumentsInDeparture(
  travelers: ReadonlyArray<{ documentId?: string; fullName?: string }>,
  existingReservations: ReadonlyArray<Reservation>,
  expeditionId: string,
  departureId?: string | null,
  departureDateISO?: string | null,
  excludeReservationId?: string | null
): DuplicateEventTravelerMatch[] {
  const activeDocs = new Map<string, string>();
  for (const r of existingReservations) {
    if (r.status === 'Cancelada') continue;
    if (excludeReservationId && r.id === excludeReservationId) continue;
    if (!isSameExpeditionDeparture(r, expeditionId, departureId, departureDateISO)) continue;

    const primaryKey = normalizeDocumentIdKey(r.documentId);
    if (primaryKey.length >= 5 && !activeDocs.has(primaryKey)) {
      activeDocs.set(primaryKey, r.code);
    }
    if (Array.isArray(r.travelers)) {
      for (const t of r.travelers) {
        const k = normalizeDocumentIdKey(t.documentId);
        if (k.length >= 5 && !activeDocs.has(k)) {
          activeDocs.set(k, r.code);
        }
      }
    }
  }

  const matches: DuplicateEventTravelerMatch[] = [];
  for (let i = 0; i < travelers.length; i++) {
    const k = normalizeDocumentIdKey(travelers[i]?.documentId);
    if (k.length < 5) continue;
    const existingCode = activeDocs.get(k);
    if (existingCode) {
      matches.push({
        index: i,
        documentId: String(travelers[i]?.documentId || '').trim(),
        fullName: String(travelers[i]?.fullName || '').trim(),
        existingReservationCode: existingCode,
      });
    }
  }
  return matches;
}

export function findTravelerProfileByDocumentId(
  documentId: string,
  users: ReadonlyArray<MemberUser>,
  reservations: ReadonlyArray<Reservation>,
  guestConsents: ReadonlyArray<GuestConsentProfile> = []
): TravelerLookupProfile | null {
  const key = normalizeDocumentIdKey(documentId);
  if (key.length < 5) return null;

  const matchedUser = users.find((u) => normalizeDocumentIdKey(u.documentId) === key);
  const matchedGuest = guestConsents.find(
    (g) => normalizeDocumentIdKey(g.documentId || g.documentKey) === key
  );

  let matchedTraveler: { traveler: TravelerInfo; reservation: Reservation } | null = null;
  let signedTraveler: { traveler: TravelerInfo; reservation: Reservation } | null = null;
  for (const r of reservations) {
    const list = Array.isArray(r.travelers) ? r.travelers : [];
    const found = list.find((t) => normalizeDocumentIdKey(t.documentId) === key);
    if (found) {
      if (!matchedTraveler) {
        matchedTraveler = { traveler: found, reservation: r };
      }
      if (found.consentAccepted && found.consentAcceptedAt && !signedTraveler) {
        signedTraveler = { traveler: found, reservation: r };
      }
      continue;
    }
    if (!matchedTraveler && normalizeDocumentIdKey(r.documentId) === key) {
      matchedTraveler = {
        traveler: {
          fullName: r.fullName,
          documentId: r.documentId,
          age: 0,
          gender: 'Prefiero no decirlo',
          email: r.email,
          nationality: 'Colombiana',
          emergencyPhone: r.emergencyPhone,
        },
        reservation: r,
      };
    }
  }

  const preferredTravelerEntry = signedTraveler || matchedTraveler;
  if (!matchedUser && !matchedGuest && !preferredTravelerEntry) return null;

  const t = preferredTravelerEntry?.traveler;
  const res = preferredTravelerEntry?.reservation;
  const birthDate = String(
    matchedUser?.birthDate || matchedGuest?.birthDate || t?.birthDate || ''
  ).trim();
  const computedAge =
    calculateAgeFromBirthDate(birthDate) ??
    (matchedUser?.age && matchedUser.age > 0
      ? matchedUser.age
      : matchedGuest?.age && matchedGuest.age > 0
      ? matchedGuest.age
      : t?.age && t.age > 0
      ? t.age
      : '');
  const rawDocType = matchedUser?.documentType || matchedGuest?.documentType || t?.documentType || 'C.C.';
  const documentType: DocumentType = DOCUMENT_TYPES.includes(rawDocType as DocumentType)
    ? (rawDocType as DocumentType)
    : 'C.C.';
  const rawGender = matchedUser?.gender || matchedGuest?.gender || t?.gender || '';
  const gender: TravelerGender | '' = TRAVELER_GENDERS.includes(rawGender as TravelerGender)
    ? (rawGender as TravelerGender)
    : '';
  const rawBloodType = matchedUser?.bloodType || matchedGuest?.bloodType || t?.bloodType || '';
  const bloodType: BloodType | '' = BLOOD_TYPES.includes(rawBloodType as BloodType)
    ? (rawBloodType as BloodType)
    : '';
  const consentAcceptedAt = String(
    matchedUser?.consentAcceptedAt ||
      matchedGuest?.consentAcceptedAt ||
      (t?.consentAccepted && t?.consentAcceptedAt ? t.consentAcceptedAt : '') ||
      ''
  ).trim();
  const consentSignatureDataUrl = sanitizeConsentSignatureDataUrl(
    matchedUser?.consentSignatureDataUrl ||
      matchedGuest?.consentSignatureDataUrl ||
      t?.consentSignatureDataUrl ||
      ''
  );
  const hasRegisteredConsent = Boolean(consentAcceptedAt);
  const profileSource: 'account' | 'guest_registry' | 'reservation' = matchedUser
    ? 'account'
    : matchedGuest
    ? 'guest_registry'
    : 'reservation';

  return {
    fullName: String(matchedUser?.fullName || matchedGuest?.fullName || t?.fullName || '').trim(),
    documentType,
    documentId: String(
      matchedUser?.documentId || matchedGuest?.documentId || t?.documentId || documentId
    ).trim(),
    documentIssuePlace: String(
      matchedUser?.documentIssuePlace ||
        matchedGuest?.documentIssuePlace ||
        t?.documentIssuePlace ||
        ''
    ).trim(),
    birthDate,
    age: computedAge,
    gender,
    departureCity: String(
      matchedUser?.city || matchedGuest?.departureCity || t?.departureCity || ''
    ).trim(),
    phone: String(matchedUser?.phone || matchedGuest?.phone || t?.phone || '').trim(),
    email: String(matchedUser?.email || matchedGuest?.email || t?.email || '')
      .trim()
      .toLowerCase(),
    eps: String(matchedUser?.eps || matchedGuest?.eps || t?.eps || '').trim(),
    bloodType,
    medicalConditions: String(
      matchedUser?.medicalConditions ||
        matchedGuest?.medicalConditions ||
        t?.medicalConditions ||
        ''
    ).trim(),
    emergencyContactName: String(
      matchedUser?.emergencyContactName ||
        matchedGuest?.emergencyContactName ||
        t?.emergencyContactName ||
        ''
    ).trim(),
    emergencyPhone: String(
      matchedUser?.emergencyPhone ||
        matchedGuest?.emergencyPhone ||
        t?.emergencyPhone ||
        res?.emergencyPhone ||
        ''
    ).trim(),
    nationality: String(
      matchedUser?.nationality || matchedGuest?.nationality || t?.nationality || 'Colombiana'
    ).trim(),
    hasRegisteredConsent,
    consentAcceptedAt: consentAcceptedAt || undefined,
    consentSignatureDataUrl: consentSignatureDataUrl || undefined,
    profileSource,
    isUnclaimedGuest: !matchedUser,
    consentVersionsCount: matchedUser
      ? matchedUser.consentVersions?.length || (matchedUser.consentAcceptedAt ? 1 : 0)
      : matchedGuest
      ? matchedGuest.versions?.length || 1
      : hasRegisteredConsent
      ? 1
      : 0,
  };
}

export interface ReservationValidationOptions {
  mealEnabled?: boolean;
  mealOptions?: string[];
  requireMinorConsent?: boolean;
  requireExtendedFields?: boolean;
  requireAdultConsent?: boolean;
  registeredConsentDocumentKeys?: ReadonlySet<string>;
}

export function validateTravelerInfo(
  traveler: {
    fullName?: string;
    documentType?: string;
    documentId?: string;
    documentIssuePlace?: string;
    birthDate?: string;
    age?: number | string;
    gender?: string;
    departureCity?: string;
    phone?: string;
    eps?: string;
    bloodType?: string;
    medicalConditions?: string;
    emergencyContactName?: string;
    emergencyPhone?: string;
    mealPreference?: string;
    email?: string;
    nationality?: string;
    isMinor?: boolean;
    minorConsentAccepted?: boolean;
    consentAccepted?: boolean;
    consentSignatureDataUrl?: string;
    hasRegisteredConsent?: boolean;
  },
  index: number,
  options?: ReservationValidationOptions
): Record<string, string> {
  const prefix = `traveler_${index}_`;
  const errors: Record<string, string> = {};
  const mealEnabled = options?.mealEnabled ?? true;
  const requireExtended = Boolean(options?.requireExtendedFields);
  const requireMinorConsent = Boolean(options?.requireMinorConsent);
  const requireAdultConsent = Boolean(options?.requireAdultConsent);

  if (!traveler.documentId || traveler.documentId.trim().length < 5) {
    errors[`${prefix}documentId`] = 'Documento de identidad obligatorio (mín. 5 dígitos).';
  }
  if (!traveler.fullName || traveler.fullName.trim().length < 3) {
    errors[`${prefix}fullName`] = 'Ingresa el nombre completo (mín. 3 caracteres).';
  }
  if (requireExtended && (!traveler.documentIssuePlace || traveler.documentIssuePlace.trim().length < 2)) {
    errors[`${prefix}documentIssuePlace`] = 'Indica el lugar de expedición del documento.';
  }

  const birthDateClean = String(traveler.birthDate || '').trim();
  const derivedAge = birthDateClean ? calculateAgeFromBirthDate(birthDateClean) : null;
  const ageNum = derivedAge !== null ? derivedAge : Number(traveler.age);

  if (requireExtended && birthDateClean && derivedAge === null) {
    errors[`${prefix}birthDate`] = 'Ingresa una fecha de nacimiento válida.';
  }
  if (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 110) {
    errors[`${prefix}age`] = 'Ingresa una fecha de nacimiento o edad válida (1 a 110 años).';
  } else if (traveler.isMinor && ageNum >= 18) {
    errors[`${prefix}age`] = 'Si es menor de edad, ingresa una edad menor a 18 años.';
  }
  if (!TRAVELER_GENDERS.includes(String(traveler.gender || '') as TravelerGender)) {
    errors[`${prefix}gender`] = 'Selecciona un género.';
  }
  if (!traveler.departureCity || traveler.departureCity.trim().length < 2) {
    errors[`${prefix}departureCity`] = 'Indica desde qué ciudad sale el viajero.';
  }
  const cleanTravelerPhone = String(traveler.phone || '').replace(/[^\d+]/g, '');
  if (cleanTravelerPhone.length < 7) {
    errors[`${prefix}phone`] = 'Ingresa un teléfono / WhatsApp válido (mín. 7 dígitos).';
  }
  if (requireExtended) {
    if (!traveler.eps || traveler.eps.trim().length < 2) {
      errors[`${prefix}eps`] = 'Indica la EPS o seguro médico vigente.';
    }
    if (!traveler.emergencyContactName || traveler.emergencyContactName.trim().length < 3) {
      errors[`${prefix}emergencyContactName`] =
        'Indica el contacto de emergencia y parentesco.';
    }
    const cleanEmerg = String(traveler.emergencyPhone || '').replace(/[^\d+]/g, '');
    if (cleanEmerg.length < 7) {
      errors[`${prefix}emergencyPhone`] = 'Ingresa un teléfono del contacto de emergencia válido.';
    }
  }
  if (mealEnabled) {
    const cleanMeal = String(traveler.mealPreference || '').trim();
    if (cleanMeal.length < 2) {
      errors[`${prefix}mealPreference`] = 'Selecciona una opción de comida para este evento.';
    } else if (
      Array.isArray(options?.mealOptions) &&
      options.mealOptions.length > 0 &&
      !options.mealOptions.some((opt) => opt.toLowerCase() === cleanMeal.toLowerCase())
    ) {
      errors[`${prefix}mealPreference`] = 'Selecciona una opción del menú habilitado para este evento.';
    }
  }
  if (!EMAIL_RE.test(String(traveler.email || '').trim())) {
    errors[`${prefix}email`] = 'Ingresa un correo electrónico válido.';
  }
  if (!traveler.nationality || traveler.nationality.trim().length < 2) {
    errors[`${prefix}nationality`] = 'Indica la nacionalidad.';
  }

  const effectiveIsMinor =
    Boolean(traveler.isMinor) || (Number.isInteger(ageNum) && ageNum >= 1 && ageNum < 18);
  if (requireMinorConsent && effectiveIsMinor && traveler.minorConsentAccepted !== true) {
    errors[`${prefix}minorConsentAccepted`] =
      'Debes aceptar el consentimiento informado y términos y condiciones como responsable del menor.';
  }

  if (requireAdultConsent && !effectiveIsMinor) {
    const docKey = normalizeDocumentIdKey(traveler.documentId);
    const alreadyRegistered = Boolean(
      (options?.registeredConsentDocumentKeys &&
        docKey.length >= 5 &&
        options.registeredConsentDocumentKeys.has(docKey)) ||
        (!options?.registeredConsentDocumentKeys && traveler.hasRegisteredConsent)
    );
    if (!alreadyRegistered) {
      if (!BLOOD_TYPES.includes(String(traveler.bloodType || '') as BloodType)) {
        errors[`${prefix}bloodType`] =
          'Selecciona el tipo de sangre (RH) del participante.';
      }
      const cleanSig = sanitizeConsentSignatureDataUrl(traveler.consentSignatureDataUrl);
      if (!cleanSig) {
        errors[`${prefix}consentSignatureDataUrl`] =
          'Dibuja la firma del nuevo participante para registrar su consentimiento informado.';
      }
      if (traveler.consentAccepted !== true) {
        errors[`${prefix}consentAccepted`] =
          'Debes marcar la casilla aceptando el consentimiento informado para este participante.';
      }
    }
  }

  return errors;
}

export function validateReservationWithTravelers(
  input: {
    bookingFor: BookingForType;
    emergencyPhone?: string;
    spots: number;
    travelers: {
      fullName: string;
      documentType?: string;
      documentId: string;
      documentIssuePlace?: string;
      birthDate?: string;
      age: number | string;
      gender: string;
      departureCity?: string;
      phone?: string;
      eps?: string;
      bloodType?: string;
      medicalConditions?: string;
      emergencyContactName?: string;
      emergencyPhone?: string;
      mealPreference?: string;
      email: string;
      nationality: string;
      isMinor?: boolean;
      minorConsentAccepted?: boolean;
      consentAccepted?: boolean;
      consentSignatureDataUrl?: string;
      hasRegisteredConsent?: boolean;
    }[];
  },
  availableSpots: number,
  options?: ReservationValidationOptions
): { errors: Record<string, string>; normalizedTravelers: TravelerInfo[] } {
  const errors: Record<string, string> = {};
  if (input.bookingFor !== 'self' && input.bookingFor !== 'other') {
    errors.bookingFor = 'Indica si la reserva es para ti o para otra persona.';
  }
  const list = Array.isArray(input.travelers) ? input.travelers : [];
  const fallbackEmergency =
    String(input.emergencyPhone || '').trim() ||
    String(list[0]?.emergencyPhone || '').trim();
  const cleanPhone = fallbackEmergency.replace(/[^\d+]/g, '');
  if (!options?.requireExtendedFields && cleanPhone.length < 7) {
    errors.emergencyPhone = 'Ingresa un teléfono de contacto de emergencia válido.';
  }
  if (!Number.isInteger(input.spots) || input.spots < 1) {
    errors.spots = 'Selecciona al menos 1 cupo.';
  } else if (input.spots > availableSpots) {
    errors.spots = `Solo hay ${availableSpots} cupos disponibles para esta salida.`;
  }

  if (Number.isInteger(input.spots) && input.spots >= 1 && list.length !== input.spots) {
    errors.travelers = `Debes completar los datos de los ${input.spots} viajeros registrados en la reserva.`;
  }

  const mealEnabled = options?.mealEnabled ?? true;
  const normalizedTravelers: TravelerInfo[] = [];
  const countToCheck = Number.isInteger(input.spots) && input.spots >= 1 ? Math.min(list.length, input.spots) : 0;
  const duplicateDocsInBooking = findDuplicateTravelerDocumentsInList(list.slice(0, countToCheck));

  for (let i = 0; i < countToCheck; i++) {
    const t = list[i] || {
      fullName: '',
      documentType: 'C.C.',
      documentId: '',
      documentIssuePlace: '',
      birthDate: '',
      age: '',
      gender: '',
      departureCity: '',
      phone: '',
      eps: '',
      bloodType: '',
      medicalConditions: '',
      emergencyContactName: '',
      emergencyPhone: '',
      mealPreference: '',
      email: '',
      nationality: '',
      isMinor: false,
      minorConsentAccepted: false,
      consentAccepted: false,
      consentSignatureDataUrl: '',
      hasRegisteredConsent: false,
    };
    const tErrors = validateTravelerInfo(t, i, options);
    Object.assign(errors, tErrors);
    if (duplicateDocsInBooking[i] !== undefined) {
      errors[`traveler_${i}_documentId`] =
        `Este número de documento está repetido con el Viajero #${duplicateDocsInBooking[i] + 1}. Cada participante debe tener un documento único.`;
    }

    const birthDateClean = String(t.birthDate || '').trim();
    const derivedAge = birthDateClean ? calculateAgeFromBirthDate(birthDateClean) : null;
    const cleanAge = derivedAge !== null ? derivedAge : Math.floor(Number(t.age) || 0);
    const docType: DocumentType = DOCUMENT_TYPES.includes(String(t.documentType || '') as DocumentType)
      ? (t.documentType as DocumentType)
      : cleanAge >= 1 && cleanAge < 18
      ? 'T.I.'
      : 'C.C.';
    const isMinorFinal = cleanAge >= 1 && cleanAge < 18;
    const travelerEmergPhone =
      String(t.emergencyPhone || '').trim().slice(0, 30) || fallbackEmergency.slice(0, 30);
    const cleanBloodType = BLOOD_TYPES.includes(String(t.bloodType || '') as BloodType)
      ? (t.bloodType as BloodType)
      : undefined;
    const cleanMedicalConditions = String(t.medicalConditions || '').trim().slice(0, 240) || undefined;
    const cleanConsentSig = sanitizeConsentSignatureDataUrl(t.consentSignatureDataUrl);
    const adultConsentSigned = !isMinorFinal && Boolean(t.consentAccepted && cleanConsentSig);

    normalizedTravelers.push({
      fullName: String(t.fullName || '').trim(),
      documentType: docType,
      documentId: String(t.documentId || '').trim(),
      documentIssuePlace: String(t.documentIssuePlace || '').trim().slice(0, 80) || undefined,
      birthDate: ISO_DATE_RE.test(birthDateClean) ? birthDateClean : undefined,
      age: cleanAge,
      gender: (TRAVELER_GENDERS.includes(String(t.gender || '') as TravelerGender)
        ? t.gender
        : 'Prefiero no decirlo') as TravelerGender,
      departureCity: String(t.departureCity || '').trim().slice(0, 80),
      phone: String(t.phone || '').trim().slice(0, 30),
      eps: String(t.eps || '').trim().slice(0, 80) || undefined,
      bloodType: cleanBloodType,
      medicalConditions: cleanMedicalConditions,
      emergencyContactName: String(t.emergencyContactName || '').trim().slice(0, 120) || undefined,
      emergencyPhone: travelerEmergPhone || undefined,
      mealPreference: mealEnabled ? String(t.mealPreference || '').trim().slice(0, 100) : '',
      email: String(t.email || '').trim().toLowerCase(),
      nationality: String(t.nationality || '').trim(),
      isMinor: isMinorFinal,
      minorConsentAccepted: isMinorFinal ? Boolean(t.minorConsentAccepted) : undefined,
      minorConsentAcceptedAt:
        isMinorFinal && t.minorConsentAccepted ? new Date().toISOString() : undefined,
      consentAccepted: adultConsentSigned ? true : undefined,
      consentAcceptedAt: adultConsentSigned ? new Date().toISOString() : undefined,
      consentSignatureDataUrl: adultConsentSigned ? cleanConsentSig : undefined,
    });
  }

  return { errors, normalizedTravelers };
}

export function validateReservationPaymentReceipt(input: {
  url?: string | null;
  kind?: string | null;
}): { ok: boolean; normalizedUrl?: string; error?: string } {
  const cleanUrl = String(input.url || '').trim();
  if (!cleanUrl) {
    return {
      ok: false,
      error: 'Debes subir la foto del comprobante de pago antes de confirmar la reserva.',
    };
  }
  const isLocalUpload = /^\/uploads\/[a-zA-Z0-9._-]+$/.test(cleanUrl);
  const isCloudReceipt = /^tribu-receipt:\/\/[a-zA-Z0-9_-]{1,128}$/.test(cleanUrl);
  const isCloudMedia = /^tribu-media:\/\/[a-zA-Z0-9_-]{1,128}$/.test(cleanUrl);
  if (!isLocalUpload && !isCloudReceipt && !isCloudMedia) {
    return {
      ok: false,
      error: 'URL de comprobante de pago no permitida. Sube la foto desde el formulario.',
    };
  }
  const cleanKind = String(input.kind || 'image').trim().toLowerCase();
  if (cleanKind !== 'image' || /\.(mp4|webm|mov|mp3|wav|ogg|pdf)$/i.test(cleanUrl)) {
    return {
      ok: false,
      error: 'El comprobante de pago debe ser un archivo de foto (JPG, PNG o WebP).',
    };
  }
  return { ok: true, normalizedUrl: cleanUrl };
}

export function extractGoogleSpreadsheetId(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{15,100})/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }
  if (/^[a-zA-Z0-9-_]{20,100}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function validateCheckoutInput(input: {
  customerName: string;
  email: string;
  phone: string;
  city: string;
  address: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.customerName.trim().length < 3) {
    errors.customerName = 'Ingresa el nombre de quien recibe el pedido.';
  }
  if (!EMAIL_RE.test(input.email.trim())) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (input.phone.replace(/[^\d+]/g, '').length < 7) {
    errors.phone = 'Ingresa un número de teléfono válido.';
  }
  if (input.city.trim().length < 2) {
    errors.city = 'Indica la ciudad o municipio de destino.';
  }
  if (input.address.trim().length < 6) {
    errors.address = 'Ingresa una dirección completa para el envío.';
  }
  return errors;
}

export function validateAuthInput(
  mode: 'login' | 'register',
  input: {
    fullName?: string;
    email: string;
    password: string;
    confirmPassword?: string;
  }
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (mode === 'register' && (!input.fullName || input.fullName.trim().length < 3)) {
    errors.fullName = 'Ingresa tu nombre completo.';
  }
  if (!EMAIL_RE.test(input.email.trim())) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (input.password.length < 8) {
    errors.password = 'La contraseña debe tener al menos 8 caracteres.';
  }
  if (mode === 'register' && input.password !== (input.confirmPassword ?? '')) {
    errors.confirmPassword = 'Las contraseñas no coinciden.';
  }
  return errors;
}

export function validateInquiryInput(input: {
  name: string;
  email: string;
  topic: string;
  message: string;
  source?: 'territorio' | 'soporte';
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.name.trim().length < 2) {
    errors.name = 'Ingresa tu nombre.';
  }
  if (!EMAIL_RE.test(input.email.trim())) {
    errors.email = 'Ingresa un correo electrónico válido.';
  }
  if (input.topic.trim().length < 2) {
    errors.topic = 'Selecciona o escribe un asunto.';
  }
  if (input.source !== 'territorio' && input.message.trim().length < 10) {
    errors.message = 'Cuéntanos un poco más (mínimo 10 caracteres).';
  }
  return errors;
}

export function validatePostInput(input: {
  title: string;
  body: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.title.trim().length < 5) {
    errors.title = 'Escribe un título de al menos 5 caracteres.';
  }
  if (input.body.trim().length < 20) {
    errors.body = 'Comparte un texto de al menos 20 caracteres.';
  }
  return errors;
}

/**
 * Generates a deterministic 21x21 QR-like visual matrix from a reservation code.
 * Includes the 3 standard finder patterns (7x7 corners) and deterministic data modules.
 */
export function buildReservationQrValue(code: string, origin?: string): string {
  const cleanCode = String(code || '').trim();
  if (!cleanCode) return '';
  const cleanOrigin = String(origin || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/\s]+$/i.test(cleanOrigin)) {
    return `${cleanOrigin}/expediciones?qr=${encodeURIComponent(cleanCode)}`;
  }
  return cleanCode;
}

export function extractReservationCodeFromInput(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const qrParam = parsed.searchParams.get('qr') || parsed.searchParams.get('code');
      if (qrParam && qrParam.trim()) {
        return qrParam.trim();
      }
    } catch {
      // Fall through to raw input
    }
  }
  return trimmed;
}

export function generateQrMatrix(code: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (rowOffset: number, colOffset: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rowOffset + r][colOffset + c] = isBorder || isCenter;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  // Deterministic hash seed from code
  let seed = 2166136261;
  for (let i = 0; i < code.length; i++) {
    seed ^= code.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  const inReserved = (r: number, c: number) => {
    const topLeft = r < 8 && c < 8;
    const topRight = r < 8 && c >= size - 8;
    const bottomLeft = r >= size - 8 && c < 8;
    const timing = r === 6 || c === 6;
    return topLeft || topRight || bottomLeft || timing;
  };

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (inReserved(r, c)) continue;
      seed ^= (r * 31 + c * 17) & 0xff;
      seed = Math.imul(seed, 16777619) >>> 0;
      grid[r][c] = (seed & 1) === 1;
    }
  }

  return grid;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_AUDIO_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_AUDIO_TRACKS = 3;

export const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const ALLOWED_VIDEO_MIME_TYPES = new Set(['video/mp4', 'video/webm']);
export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/webm',
]);

export function validateMediaFileMeta(input: {
  mimeType: string;
  sizeBytes: number;
}): { ok: boolean; kind?: 'image' | 'video' | 'audio'; error?: string } {
  const mime = input.mimeType.toLowerCase().trim();
  if (ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    if (input.sizeBytes <= 0 || input.sizeBytes > MAX_IMAGE_SIZE_BYTES) {
      return {
        ok: false,
        error: 'La imagen supera el peso máximo permitido de 5 MB (formatos JPG, PNG o WebP).',
      };
    }
    return { ok: true, kind: 'image' };
  }
  if (ALLOWED_VIDEO_MIME_TYPES.has(mime)) {
    if (input.sizeBytes <= 0 || input.sizeBytes > MAX_VIDEO_SIZE_BYTES) {
      return {
        ok: false,
        error: 'El video corto supera el peso máximo permitido de 15 MB (formatos MP4 o WebM).',
      };
    }
    return { ok: true, kind: 'video' };
  }
  if (ALLOWED_AUDIO_MIME_TYPES.has(mime)) {
    if (input.sizeBytes <= 0 || input.sizeBytes > MAX_AUDIO_SIZE_BYTES) {
      return {
        ok: false,
        error: 'La canción supera el peso máximo permitido de 15 MB (MP3, WAV, OGG o M4A).',
      };
    }
    return { ok: true, kind: 'audio' };
  }
  return {
    ok: false,
    error:
      'Formato no permitido. Usa imágenes JPG/PNG/WebP (máx. 5 MB), videos MP4/WebM o audio MP3/WAV/OGG/M4A (máx. 15 MB).',
  };
}

export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^tribu-(media|receipt):\/\/[a-zA-Z0-9_-]{1,128}$/.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateReviewInput(input: {
  authorName: string;
  expeditionName: string;
  rating: number;
  comment: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.authorName.trim().length < 2) {
    errors.authorName = 'Ingresa tu nombre.';
  }
  if (input.expeditionName.trim().length < 3) {
    errors.expeditionName = 'Indica la expedición que realizaste.';
  }
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    errors.rating = 'Selecciona una calificación entre 1 y 5 estrellas.';
  }
  if (input.comment.trim().length < 12) {
    errors.comment = 'Cuéntanos brevemente tu experiencia (mínimo 12 caracteres).';
  }
  return errors;
}

export const REFUND_METHODS: readonly import('../types/tribu').RefundMethod[] = [
  'Transferencia bancaria',
  'Nequi',
  'Daviplata',
  'Efectivo',
  'Otro',
] as const;

export function validateReservationRefundInput(input: {
  amountCOP: number | string;
  maxAllowedCOP: number;
  method: string;
  note?: string;
}): {
  ok: boolean;
  amountCOP: number;
  method: import('../types/tribu').RefundMethod;
  note: string;
  error?: string;
} {
  const maxCap = Math.max(0, Math.round(Number(input.maxAllowedCOP) || 0));
  const parsedAmount = Math.round(Number(input.amountCOP));
  const rawMethod = String(input.method || '').trim();
  const validMethod = REFUND_METHODS.includes(rawMethod as import('../types/tribu').RefundMethod)
    ? (rawMethod as import('../types/tribu').RefundMethod)
    : null;
  const cleanNote = String(input.note || '').trim().slice(0, 300);

  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return {
      ok: false,
      amountCOP: 0,
      method: validMethod || 'Transferencia bancaria',
      note: cleanNote,
      error: 'Ingresa un monto de devolución válido mayor a $0.',
    };
  }
  if (maxCap > 0 && parsedAmount > maxCap) {
    return {
      ok: false,
      amountCOP: parsedAmount,
      method: validMethod || 'Transferencia bancaria',
      note: cleanNote,
      error: `El monto a devolver no puede superar el valor máximo permitido (${formatCOP(maxCap)}).`,
    };
  }
  if (!validMethod) {
    return {
      ok: false,
      amountCOP: parsedAmount,
      method: 'Transferencia bancaria',
      note: cleanNote,
      error: 'Selecciona un método de devolución válido.',
    };
  }
  return {
    ok: true,
    amountCOP: parsedAmount,
    method: validMethod,
    note: cleanNote,
  };
}

export function computeAdminMetrics(input: {
  reservations: {
    status: string;
    paymentStatus: string;
    totalCOP: number;
    spots: number;
    refundAmountCOP?: number;
    paidAmountCOP?: number;
    balanceDueCOP?: number;
    paymentEntries?: { amountCOP: number; kind: string }[];
  }[];
  orders: { status: string; paymentStatus: string; totalCOP: number }[];
}): {
  verifiedRevenueCOP: number;
  pendingRevenueCOP: number;
  activeReservationsCount: number;
  cancelledReservationsCount: number;
  refundedReservationsCount: number;
  refundedTotalCOP: number;
  verifiedOrdersCount: number;
  totalBookedSpots: number;
} {
  let verifiedRevenueCOP = 0;
  let pendingRevenueCOP = 0;
  let activeReservationsCount = 0;
  let cancelledReservationsCount = 0;
  let refundedReservationsCount = 0;
  let refundedTotalCOP = 0;
  let totalBookedSpots = 0;

  for (const r of input.reservations) {
    if (r.status === 'Cancelada') {
      cancelledReservationsCount += 1;
      if (r.paymentStatus === 'Reembolsado') {
        refundedReservationsCount += 1;
        const refundedAmount =
          typeof r.refundAmountCOP === 'number' && Number.isFinite(r.refundAmountCOP) && r.refundAmountCOP > 0
            ? Math.round(r.refundAmountCOP)
            : Math.max(0, Math.round(r.totalCOP || 0));
        refundedTotalCOP += refundedAmount;
      }
      continue;
    }
    activeReservationsCount += 1;
    totalBookedSpots += Math.max(0, r.spots);
    const total = Math.max(0, Math.round(Number(r.totalCOP) || 0));
    let paid = 0;
    if (Array.isArray(r.paymentEntries) && r.paymentEntries.length > 0) {
      paid = r.paymentEntries.reduce((sum, entry) => {
        const status = (entry as { verificationStatus?: string }).verificationStatus;
        if (
          (entry.kind === 'abono' || entry.kind === 'pago_completo') &&
          status !== 'Pendiente' &&
          status !== 'Rechazado'
        ) {
          return sum + Math.max(0, Math.round(Number(entry.amountCOP) || 0));
        }
        return sum;
      }, 0);
      if (paid === 0 && (r.paymentStatus === 'Verificado' || r.status === 'Pagada')) {
        paid = Math.max(0, total - Math.max(0, Math.round(Number(r.balanceDueCOP) || 0)));
      }
    } else if (typeof r.paidAmountCOP === 'number' && Number.isFinite(r.paidAmountCOP) && r.paidAmountCOP > 0) {
      paid = Math.round(r.paidAmountCOP);
    } else if (r.paymentStatus === 'Verificado' || r.status === 'Pagada') {
      paid = Math.max(0, total - Math.max(0, Math.round(Number(r.balanceDueCOP) || 0)));
    }
    const cappedPaid = total > 0 ? Math.min(total, paid) : paid;
    const pendingForRes = Math.max(0, total - cappedPaid);
    verifiedRevenueCOP += cappedPaid;
    pendingRevenueCOP += pendingForRes;
  }

  let verifiedOrdersCount = 0;
  for (const o of input.orders) {
    if (o.status === 'Cancelado') continue;
    if (o.paymentStatus === 'Verificado' || o.status === 'Pagado' || o.status === 'Enviado') {
      verifiedOrdersCount += 1;
      verifiedRevenueCOP += o.totalCOP;
    } else {
      pendingRevenueCOP += o.totalCOP;
    }
  }

  return {
    verifiedRevenueCOP,
    pendingRevenueCOP,
    activeReservationsCount,
    cancelledReservationsCount,
    refundedReservationsCount,
    refundedTotalCOP,
    verifiedOrdersCount,
    totalBookedSpots,
  };
}

export interface BackgroundPatternMeta {
  id: import('../types/tribu').BackgroundPatternId;
  name: string;
  subtitle: string;
  accentHex: string;
}

export const DEFAULT_BACKGROUND_PATTERN: import('../types/tribu').BackgroundPatternId =
  'churos-viento';
export const DEFAULT_PATTERN_OPACITY = 0.55;
export const DEFAULT_PATTERN_RANDOM_INTERVAL_SEC = 30;
export const MIN_PATTERN_RANDOM_INTERVAL_SEC = 5;
export const MAX_PATTERN_RANDOM_INTERVAL_SEC = 86400;

export const BACKGROUND_PATTERNS: BackgroundPatternMeta[] = [
  {
    id: 'churos-viento',
    name: 'Churos del viento',
    subtitle: 'Espirales de brisa y hojas flotantes',
    accentHex: '#9FD6F0',
  },
  {
    id: 'lineas-topograficas',
    name: 'Líneas topográficas',
    subtitle: 'Curvas de nivel de montaña andina',
    accentHex: '#E5B85B',
  },
  {
    id: 'churos-ancestrales',
    name: 'Churos ancestrales',
    subtitle: 'Grecas y churo cósmico Pasto',
    accentHex: '#D99B26',
  },
  {
    id: 'pinturas-rupestres',
    name: 'Pinturas rupestres',
    subtitle: 'Arte rupestre y símbolos milenarios',
    accentHex: '#D9825B',
  },
  {
    id: 'olas-mar',
    name: 'Olas del mar',
    subtitle: 'Corrientes suaves del Pacífico',
    accentHex: '#6EC5D8',
  },
  {
    id: 'hojas-naturaleza',
    name: 'Hojas de naturaleza',
    subtitle: 'Helechos y follaje de bosque de niebla',
    accentHex: '#5BBF8A',
  },
  {
    id: 'frailejones',
    name: 'Frailejones',
    subtitle: 'Rosetas y siluetas del páramo vivo',
    accentHex: '#B9CE9F',
  },
  {
    id: 'volcanes',
    name: 'Volcanes',
    subtitle: 'Cumbres de Nariño y fumarolas suaves',
    accentHex: '#D4A97E',
  },
  {
    id: 'lluvia-paramo',
    name: 'Lluvia en páramo',
    subtitle: 'Brisa húmeda y ondas sobre el agua',
    accentHex: '#8EC9E8',
  },
  {
    id: 'estrellas-andinas',
    name: 'Estrellas andinas',
    subtitle: 'Constelaciones del cielo de alta montaña',
    accentHex: '#E9D9A4',
  },
  {
    id: 'luciernagas-bosque',
    name: 'Luciérnagas',
    subtitle: 'Destellos cálidos en el bosque nocturno',
    accentHex: '#F0C65B',
  },
  {
    id: 'aurora-nocturna',
    name: 'Aurora andina',
    subtitle: 'Velo luminoso de cielo alto',
    accentHex: '#7AD1B3',
  },
  {
    id: 'colibries-niebla',
    name: 'Colibríes y flores',
    subtitle: 'Aleteo ligero y pétalos en suspensión',
    accentHex: '#E2A8B8',
  },
  {
    id: 'luna-fases',
    name: 'Fases de la luna',
    subtitle: 'Órbita lunar continua y halos plateados',
    accentHex: '#DED9C8',
  },
  {
    id: 'copos-nieve',
    name: 'Copos de nieve',
    subtitle: 'Cristales de hielo variados en caída',
    accentHex: '#DCEFFF',
  },
  {
    id: 'hojas-otono',
    name: 'Hojas de otoño',
    subtitle: 'Hojas secas de distintas formas al viento',
    accentHex: '#D98C4A',
  },
  {
    id: 'flor-sakura',
    name: 'Flor de sakura',
    subtitle: 'Pétalos y flores llevados de lado por el viento',
    accentHex: '#F4B8C8',
  },
];

const VALID_BACKGROUND_PATTERN_SET = new Set<string>(BACKGROUND_PATTERNS.map((p) => p.id));

export function isValidBackgroundPatternId(
  value: unknown
): value is import('../types/tribu').BackgroundPatternId {
  return typeof value === 'string' && VALID_BACKGROUND_PATTERN_SET.has(value);
}

export function clampPatternOpacity(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_PATTERN_OPACITY;
  return Math.round(Math.min(1, Math.max(0, num)) * 100) / 100;
}

export function clampPatternRandomIntervalSec(value: unknown): number {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_PATTERN_RANDOM_INTERVAL_SEC;
  return Math.min(MAX_PATTERN_RANDOM_INTERVAL_SEC, Math.max(MIN_PATTERN_RANDOM_INTERVAL_SEC, num));
}

export function formatPatternIntervalLabel(secondsInput: unknown): string {
  const sec = clampPatternRandomIntervalSec(secondsInput);
  if (sec < 60) return `${sec} s`;
  if (sec % 3600 === 0) {
    const h = sec / 3600;
    return h === 1 ? '1 h' : `${h} h`;
  }
  if (sec % 60 === 0) {
    const m = sec / 60;
    return `${m} min`;
  }
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${m} min ${rem} s`;
}

export function normalizeBackgroundPatternPool(
  value: unknown
): import('../types/tribu').BackgroundPatternId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: import('../types/tribu').BackgroundPatternId[] = [];
  for (const item of value) {
    if (isValidBackgroundPatternId(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

export function pickNextRandomBackgroundPattern(
  currentId: import('../types/tribu').BackgroundPatternId,
  randomValue: number = Math.random(),
  pool?: import('../types/tribu').BackgroundPatternId[]
): import('../types/tribu').BackgroundPatternId {
  const normalizedPool = pool ? normalizeBackgroundPatternPool(pool) : [];
  const sourceIds: import('../types/tribu').BackgroundPatternId[] =
    normalizedPool.length > 0 ? normalizedPool : BACKGROUND_PATTERNS.map((p) => p.id);
  if (sourceIds.length === 1) return sourceIds[0];
  const candidates = sourceIds.filter((id) => id !== currentId);
  if (candidates.length === 0) return sourceIds[0] || DEFAULT_BACKGROUND_PATTERN;
  const clamped = Math.min(0.999999, Math.max(0, Number.isFinite(randomValue) ? randomValue : 0));
  const idx = Math.floor(clamped * candidates.length);
  return candidates[idx];
}

export function sanitizeWhatsAppDigits(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // Auto-prepend Colombia country code (57) for 10-digit Colombian mobile numbers starting with 3
  const normalized = digits.length === 10 && digits.startsWith('3') ? `57${digits}` : digits;
  if (normalized.length < 7 || normalized.length > 15) return '';
  return normalized;
}

export function buildWhatsAppUrl(
  phoneRaw: string | null | undefined,
  messageText: string,
  maxLength: number = 900
): string | null {
  const digits = sanitizeWhatsAppDigits(phoneRaw);
  if (!digits) return null;
  const safeLimit = Math.max(100, Math.min(3500, Math.floor(maxLength) || 900));
  const cleanText = String(messageText || '').trim().slice(0, safeLimit);
  const query = cleanText ? `?text=${encodeURIComponent(cleanText)}` : '';
  return `https://wa.me/${digits}${query}`;
}

export const MAX_DONATION_TYPES = 25;
export const MAX_DONATION_ATTACHMENTS = 5;

export const DEFAULT_DONATION_TYPES: readonly string[] = [
  'Donación económica para conservación',
  'Apoyo a comunidades y líderes de expedición locales',
  'Donación de equipos o insumos de montaña',
  'Patrocinio de reforestación y páramos',
];

export function normalizeDonationTypes(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase('es-CO');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_DONATION_TYPES) break;
  }
  return result;
}

export function getTerritoryDonationTypes(
  territory?: Pick<import('../types/tribu').TerritoryContent, 'donationTypes'> | null
): string[] {
  const custom = normalizeDonationTypes(territory?.donationTypes);
  return custom.length > 0 ? custom : [...DEFAULT_DONATION_TYPES];
}

export const MAX_TERRITORY_PARAGRAPHS = 12;
export const MAX_TERRITORY_ACTION_LINES = 12;
export const MAX_TERRITORY_ACTION_POINTS = 10;
export const MAX_TERRITORY_ECOSYSTEMS = 12;
export const MAX_TERRITORY_PRINCIPLES = 12;

export const DEFAULT_TERRITORY_ECOSYSTEMS: readonly import('../types/tribu').TerritoryEcosystem[] = [
  {
    title: 'Alta cuenca y complejos de páramo',
    locations: 'La Cocha · Patascoy · Volcán Galeras · Azufral',
    description:
      'Bosques altoandinos, lagunas glaciares y corredores de frailejones sobre los 2.700 a 4.070 metros donde se regula el ciclo hídrico regional.',
  },
  {
    title: 'Bosque de niebla y cañones andinos',
    locations: 'Piedemonte Costero · Cañón del Guáitara · Sandoná · Consacá',
    description:
      'Vertientes templadas y húmedas con altísima diversidad de aves endémicas, caficultura familiar bajo sombra y oficios artesanales ancestrales.',
  },
];

export const DEFAULT_TERRITORY_PRINCIPLES: readonly import('../types/tribu').TerritoryPrinciple[] = [
  {
    title: 'Grupos pequeños y mínimo impacto',
    body: 'Limitamos cada expedición entre 10 y 16 participantes para proteger el suelo de páramo y garantizar una escucha real del entorno.',
  },
  {
    title: 'Retribución territorial directa',
    body: 'La alimentación, el transporte rural, las entradas a reservas privadas y el acompañamiento de líderes de expedición se contratan directamente con habitantes de cada zona visitada.',
  },
  {
    title: 'Transparencia comunitaria',
    body: 'Nariño Tribu opera como plataforma de ecoturismo comunitario en construcción abierta; cada acuerdo con organizaciones se formaliza con alcance y resultados claros.',
  },
  {
    title: 'Cero residuos en montaña',
    body: 'Todo residuo generado durante la caminata regresa a la ciudad. Fomentamos termos reutilizables y envases biodegradables.',
  },
];

export const DEFAULT_TERRITORY_SECTION_TEXTS = {
  primaryCtaLabel: 'Líneas de acción',
  secondaryCtaLabel: 'Formulario de donación',
  manifestoEyebrow: 'Planteamiento',
  actionLinesEyebrow: 'Propósito territorial',
  actionLinesTitle: 'Líneas de acción territorial',
  ecosystemsEyebrow: 'Geografía viva',
  ecosystemsTitle: 'De la alta montaña al piedemonte',
  principlesEyebrow: 'Criterios de operación',
  principlesTitle: 'Cómo cuidamos cada ruta',
  donationEyebrow: 'Donaciones',
  donationTitle: 'Construyamos juntos en el territorio',
  donationIntro:
    'Tu aporte impulsa directamente procesos de conservación, reservas comunitarias, reforestación, formación de líderes de expedición y proyectos sociales en Nariño.',
  donationFormTitle: 'Formulario de donación',
  donationPaymentLabel: 'Información de pago',
  donationPaymentText: 'Nequi, Daviplata o Llave al 3162270717',
  donationPaymentCopyValue: '3162270717',
} as const;

function cleanTextField(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export interface ResolvedTerritoryContent
  extends Required<
    Omit<import('../types/tribu').TerritoryContent, 'ecosystems' | 'principles' | 'donationTypes'>
  > {
  ecosystems: import('../types/tribu').TerritoryEcosystem[];
  principles: import('../types/tribu').TerritoryPrinciple[];
  donationTypes: string[];
}

export function resolveTerritoryContent(
  territory?: Partial<import('../types/tribu').TerritoryContent> | null
): ResolvedTerritoryContent {
  const raw = territory || {};
  const fallbackStr = (val: string | undefined, fb: string) =>
    typeof val === 'string' && val.trim().length > 0 ? val.trim() : fb;

  const ecosystems = Array.isArray(raw.ecosystems)
    ? raw.ecosystems
        .map((item) => ({
          title: cleanTextField(item?.title, 160),
          locations: cleanTextField(item?.locations, 240),
          description: cleanTextField(item?.description, 800),
        }))
        .filter((item) => item.title || item.description)
        .slice(0, MAX_TERRITORY_ECOSYSTEMS)
    : DEFAULT_TERRITORY_ECOSYSTEMS.map((item) => ({ ...item }));

  const principles = Array.isArray(raw.principles)
    ? raw.principles
        .map((item) => ({
          title: cleanTextField(item?.title, 140),
          body: cleanTextField(item?.body, 600),
        }))
        .filter((item) => item.title || item.body)
        .slice(0, MAX_TERRITORY_PRINCIPLES)
    : DEFAULT_TERRITORY_PRINCIPLES.map((item) => ({ ...item }));

  const actionLines = Array.isArray(raw.actionLines)
    ? raw.actionLines
        .map((line, idx) => ({
          index: cleanTextField(line?.index, 16) || `${String(idx + 1).padStart(2, '0')}.`,
          title: cleanTextField(line?.title, 180),
          summary: cleanTextField(line?.summary, 800),
          points: Array.isArray(line?.points)
            ? line.points
                .map((pt) => cleanTextField(pt, 240))
                .filter(Boolean)
                .slice(0, MAX_TERRITORY_ACTION_POINTS)
            : [],
        }))
        .filter((line) => line.title || line.summary || line.points.length > 0)
        .slice(0, MAX_TERRITORY_ACTION_LINES)
    : [];

  const LEGACY_MANIFESTO_PARAGRAPHS = [
    'En el sur de Colombia convergen los Andes, el piedemonte costero y el nacimiento de la alta cuenca amazónica. Lo que sucede en los páramos y humedales de Nariño define el agua que recorre valles y selvas enteras.',
    'Nariño Tribu une tres planos que no pueden caminar separados: explorar el paisaje con rigor técnico, generar ingresos justos para las comunidades anfitrionas y proteger los ecosistemas frágiles que hacen posible la vida en la región.',
  ];

  const DEFAULT_MANIFESTO_PARAGRAPHS = [
    'En el sur de Colombia convergen los Andes, el piedemonte costero y el nacimiento de la alta cuenca amazónica. Lo que sucede en los páramos y humedales de Nariño define el agua que recorre valles y selvas enteras.',
    'Nariño Tribu une tres planos que no pueden caminar separados: explorar el paisaje con rigor técnico, generar ingresos justos para las comunidades anfitrionas y proteger los ecosistemas frágiles.',
    'Cada recorrido es fruto del esfuerzo colectivo de nuestra gente. Somos una cadena humana que genera empleo digno en el sur. Al elegirnos haces que el turismo sostenible florezca en cada hogar de nuestra comunidad.',
  ];

  const rawManifestoParagraphs = Array.isArray(raw.manifestoParagraphs)
    ? raw.manifestoParagraphs
        .map((p) => cleanTextField(p, 1500))
        .filter(Boolean)
        .slice(0, MAX_TERRITORY_PARAGRAPHS)
    : [];

  const isLegacyManifesto =
    rawManifestoParagraphs.length === LEGACY_MANIFESTO_PARAGRAPHS.length &&
    rawManifestoParagraphs.every((p, idx) => p === LEGACY_MANIFESTO_PARAGRAPHS[idx]);

  const manifestoParagraphs = isLegacyManifesto
    ? [...DEFAULT_MANIFESTO_PARAGRAPHS]
    : rawManifestoParagraphs;

  const LEGACY_TERRITORY_INTRO =
    'Trabajamos donde nace el agua del sur de Colombia, junto a la juventud que se forma en la montaña y las familias campesinas que sostienen los ecosistemas de Nariño.';

  const DEFAULT_TERRITORY_INTRO =
    'Detrás de cada paso en la montaña late una gran minga de trabajo digno. Cuando caminas con nosotros, no apoyas solo a una agencia: impulsas a las familias campesinas que custodian el territorio, a quienes cocinan con sabor de hogar, a los anfitriones de nuestras posadas, transportadores, líderes de expedición, logística, diseñadores y asesores que hacen posible cada ruta. Somos una red viva donde el turismo sostenible se convierte en sustento compartido para todo Nariño.';

  const rawIntro = typeof raw.intro === 'string' ? raw.intro.trim() : '';
  const resolvedIntro =
    rawIntro.length > 0 && rawIntro !== LEGACY_TERRITORY_INTRO
      ? rawIntro
      : DEFAULT_TERRITORY_INTRO;

  const LEGACY_TERRITORY_QUOTE_CORE =
    'Cuidar el agua donde nace y dignificar el trabajo de quienes protegen la montaña son el mismo camino.';

  const DEFAULT_TERRITORY_QUOTE =
    '“El latir de nuestros volcanes nos guía, pero son las manos de nuestra gente las que mantienen viva la montaña.”';

  const rawQuote = typeof raw.quote === 'string' ? raw.quote.trim() : '';
  const rawQuoteCore = rawQuote.replace(/^[“"]|[”"]$/g, '').trim();
  const resolvedQuote =
    rawQuoteCore.length > 0 && rawQuoteCore !== LEGACY_TERRITORY_QUOTE_CORE
      ? rawQuote
      : DEFAULT_TERRITORY_QUOTE;

  return {
    eyebrow: fallbackStr(raw.eyebrow, 'Iniciativa de Ecoturismo Comunitario · Pasto, Nariño — Colombia'),
    headline: fallbackStr(raw.headline, 'Territorio Nariño Tribu'),
    intro: resolvedIntro,
    primaryCtaLabel: fallbackStr(raw.primaryCtaLabel, DEFAULT_TERRITORY_SECTION_TEXTS.primaryCtaLabel),
    secondaryCtaLabel: fallbackStr(
      raw.secondaryCtaLabel,
      DEFAULT_TERRITORY_SECTION_TEXTS.secondaryCtaLabel
    ),
    manifestoEyebrow: fallbackStr(
      raw.manifestoEyebrow,
      DEFAULT_TERRITORY_SECTION_TEXTS.manifestoEyebrow
    ),
    manifestoTitle: fallbackStr(raw.manifestoTitle, 'Una sola cadena de vida'),
    manifestoParagraphs,
    quote: resolvedQuote,
    actionLinesEyebrow: fallbackStr(
      raw.actionLinesEyebrow,
      DEFAULT_TERRITORY_SECTION_TEXTS.actionLinesEyebrow
    ),
    actionLinesTitle: fallbackStr(
      raw.actionLinesTitle,
      DEFAULT_TERRITORY_SECTION_TEXTS.actionLinesTitle
    ),
    actionLines,
    ecosystemsEyebrow: fallbackStr(
      raw.ecosystemsEyebrow,
      DEFAULT_TERRITORY_SECTION_TEXTS.ecosystemsEyebrow
    ),
    ecosystemsTitle: fallbackStr(
      raw.ecosystemsTitle,
      DEFAULT_TERRITORY_SECTION_TEXTS.ecosystemsTitle
    ),
    ecosystems,
    principlesEyebrow: fallbackStr(
      raw.principlesEyebrow,
      DEFAULT_TERRITORY_SECTION_TEXTS.principlesEyebrow
    ),
    principlesTitle: fallbackStr(
      raw.principlesTitle,
      DEFAULT_TERRITORY_SECTION_TEXTS.principlesTitle
    ),
    principles,
    donationEyebrow: fallbackStr(
      raw.donationEyebrow,
      DEFAULT_TERRITORY_SECTION_TEXTS.donationEyebrow
    ),
    donationTitle: fallbackStr(raw.donationTitle, DEFAULT_TERRITORY_SECTION_TEXTS.donationTitle),
    donationIntro: fallbackStr(raw.donationIntro, DEFAULT_TERRITORY_SECTION_TEXTS.donationIntro),
    donationFormTitle: fallbackStr(
      raw.donationFormTitle,
      DEFAULT_TERRITORY_SECTION_TEXTS.donationFormTitle
    ),
    donationPaymentLabel: fallbackStr(
      raw.donationPaymentLabel,
      DEFAULT_TERRITORY_SECTION_TEXTS.donationPaymentLabel
    ),
    donationPaymentText: fallbackStr(
      raw.donationPaymentText,
      DEFAULT_TERRITORY_SECTION_TEXTS.donationPaymentText
    ),
    donationPaymentCopyValue:
      typeof raw.donationPaymentCopyValue === 'string'
        ? raw.donationPaymentCopyValue.trim().slice(0, 60)
        : DEFAULT_TERRITORY_SECTION_TEXTS.donationPaymentCopyValue,
    donationTypes: getTerritoryDonationTypes(raw),
  };
}

export function sanitizeTerritoryPatch(
  current: import('../types/tribu').TerritoryContent,
  rawInput: unknown
): import('../types/tribu').TerritoryContent {
  if (!rawInput || typeof rawInput !== 'object') return current;
  const b = rawInput as Record<string, unknown>;
  const next: import('../types/tribu').TerritoryContent = {
    ...current,
    manifestoParagraphs: [...(current.manifestoParagraphs || [])],
    actionLines: (current.actionLines || []).map((l) => ({ ...l, points: [...(l.points || [])] })),
    ...(Array.isArray(current.ecosystems)
      ? { ecosystems: current.ecosystems.map((e) => ({ ...e })) }
      : {}),
    ...(Array.isArray(current.principles)
      ? { principles: current.principles.map((p) => ({ ...p })) }
      : {}),
    ...(Array.isArray(current.donationTypes) ? { donationTypes: [...current.donationTypes] } : {}),
  };

  if (typeof b.eyebrow === 'string') next.eyebrow = b.eyebrow.trim().slice(0, 180);
  if (typeof b.headline === 'string') next.headline = b.headline.trim().slice(0, 180);
  if (typeof b.intro === 'string') next.intro = b.intro.trim().slice(0, 1200);
  if (typeof b.primaryCtaLabel === 'string')
    next.primaryCtaLabel = b.primaryCtaLabel.trim().slice(0, 80);
  if (typeof b.secondaryCtaLabel === 'string')
    next.secondaryCtaLabel = b.secondaryCtaLabel.trim().slice(0, 80);
  if (typeof b.manifestoEyebrow === 'string')
    next.manifestoEyebrow = b.manifestoEyebrow.trim().slice(0, 100);
  if (typeof b.manifestoTitle === 'string')
    next.manifestoTitle = b.manifestoTitle.trim().slice(0, 180);
  if (Array.isArray(b.manifestoParagraphs)) {
    next.manifestoParagraphs = b.manifestoParagraphs
      .map((p) => cleanTextField(p, 1500))
      .filter(Boolean)
      .slice(0, MAX_TERRITORY_PARAGRAPHS);
  }
  if (typeof b.quote === 'string') next.quote = b.quote.trim().slice(0, 500);
  if (typeof b.actionLinesEyebrow === 'string')
    next.actionLinesEyebrow = b.actionLinesEyebrow.trim().slice(0, 100);
  if (typeof b.actionLinesTitle === 'string')
    next.actionLinesTitle = b.actionLinesTitle.trim().slice(0, 180);
  if (Array.isArray(b.actionLines)) {
    next.actionLines = b.actionLines
      .slice(0, MAX_TERRITORY_ACTION_LINES)
      .map((item, idx) => {
        const line = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          index: cleanTextField(line.index, 16) || `${String(idx + 1).padStart(2, '0')}.`,
          title: cleanTextField(line.title, 180),
          summary: cleanTextField(line.summary, 800),
          points: Array.isArray(line.points)
            ? line.points
                .map((pt) => cleanTextField(pt, 240))
                .filter(Boolean)
                .slice(0, MAX_TERRITORY_ACTION_POINTS)
            : [],
        };
      })
      .filter((line) => line.title || line.summary || line.points.length > 0);
  }
  if (typeof b.ecosystemsEyebrow === 'string')
    next.ecosystemsEyebrow = b.ecosystemsEyebrow.trim().slice(0, 100);
  if (typeof b.ecosystemsTitle === 'string')
    next.ecosystemsTitle = b.ecosystemsTitle.trim().slice(0, 180);
  if (Array.isArray(b.ecosystems)) {
    next.ecosystems = b.ecosystems
      .slice(0, MAX_TERRITORY_ECOSYSTEMS)
      .map((item) => {
        const eco = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          title: cleanTextField(eco.title, 160),
          locations: cleanTextField(eco.locations, 240),
          description: cleanTextField(eco.description, 800),
        };
      })
      .filter((eco) => eco.title || eco.description);
  }
  if (typeof b.principlesEyebrow === 'string')
    next.principlesEyebrow = b.principlesEyebrow.trim().slice(0, 100);
  if (typeof b.principlesTitle === 'string')
    next.principlesTitle = b.principlesTitle.trim().slice(0, 180);
  if (Array.isArray(b.principles)) {
    next.principles = b.principles
      .slice(0, MAX_TERRITORY_PRINCIPLES)
      .map((item) => {
        const pr = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          title: cleanTextField(pr.title, 140),
          body: cleanTextField(pr.body, 600),
        };
      })
      .filter((pr) => pr.title || pr.body);
  }
  if (typeof b.donationEyebrow === 'string')
    next.donationEyebrow = b.donationEyebrow.trim().slice(0, 100);
  if (typeof b.donationTitle === 'string')
    next.donationTitle = b.donationTitle.trim().slice(0, 180);
  if (typeof b.donationIntro === 'string')
    next.donationIntro = b.donationIntro.trim().slice(0, 1200);
  if (typeof b.donationFormTitle === 'string')
    next.donationFormTitle = b.donationFormTitle.trim().slice(0, 120);
  if (typeof b.donationPaymentLabel === 'string')
    next.donationPaymentLabel = b.donationPaymentLabel.trim().slice(0, 100);
  if (typeof b.donationPaymentText === 'string')
    next.donationPaymentText = b.donationPaymentText.trim().slice(0, 260);
  if (typeof b.donationPaymentCopyValue === 'string')
    next.donationPaymentCopyValue = b.donationPaymentCopyValue.trim().slice(0, 60);
  if (Array.isArray(b.donationTypes)) {
    next.donationTypes = normalizeDonationTypes(b.donationTypes);
  }

  return next;
}

export function getInquiryAttachments(
  item: Pick<
    import('../types/tribu').Inquiry,
    'attachmentUrl' | 'attachmentKind' | 'attachmentName' | 'attachments'
  >
): import('../types/tribu').InquiryAttachment[] {
  const seen = new Set<string>();
  const result: import('../types/tribu').InquiryAttachment[] = [];
  const pushItem = (raw?: {
    url?: string;
    kind?: 'image' | 'video' | 'audio';
    name?: string;
  }) => {
    const url = String(raw?.url || '').trim();
    if (!url || seen.has(url) || !isSafeMediaUrl(url)) return;
    seen.add(url);
    result.push({
      url,
      kind: raw?.kind === 'video' || raw?.kind === 'audio' ? raw.kind : 'image',
      name: raw?.name ? String(raw.name).trim().slice(0, 80) : undefined,
    });
  };
  if (Array.isArray(item.attachments)) {
    for (const att of item.attachments) {
      pushItem(att);
      if (result.length >= MAX_DONATION_ATTACHMENTS) break;
    }
  }
  if (item.attachmentUrl && result.length < MAX_DONATION_ATTACHMENTS) {
    pushItem({
      url: item.attachmentUrl,
      kind: item.attachmentKind,
      name: item.attachmentName,
    });
  }
  return result;
}

export function getInquiryMessages(
  inquiry: Pick<
    import('../types/tribu').Inquiry,
    | 'id'
    | 'name'
    | 'message'
    | 'attachmentUrl'
    | 'attachmentKind'
    | 'attachmentName'
    | 'attachments'
    | 'createdAt'
    | 'messages'
  >
): import('../types/tribu').SupportMessage[] {
  if (Array.isArray(inquiry.messages) && inquiry.messages.length > 0) {
    return inquiry.messages;
  }
  return [
    {
      id: `msg-init-${inquiry.id}`,
      sender: 'user',
      senderName: inquiry.name,
      text: inquiry.message,
      attachmentUrl: inquiry.attachmentUrl,
      attachmentKind: inquiry.attachmentKind,
      attachmentName: inquiry.attachmentName,
      attachments: inquiry.attachments,
      createdAt: inquiry.createdAt,
    },
  ];
}

export const MAX_DONATION_AMOUNT_COP = 1_000_000_000;
export const MAX_DONATION_AMOUNT_USD = 1_000_000;

export function normalizeDonationCurrency(
  raw: unknown
): import('../types/tribu').DonationCurrency {
  return String(raw || '').trim().toUpperCase() === 'USD' ? 'USD' : 'COP';
}

export function parseDonationAmount(
  raw: unknown,
  currency: import('../types/tribu').DonationCurrency = 'COP'
): { ok: boolean; amount?: number; error?: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, amount: undefined };
  }
  const str = typeof raw === 'number' ? String(raw) : String(raw).trim();
  if (!str) {
    return { ok: true, amount: undefined };
  }

  if (str.includes('-')) {
    return { ok: false, error: 'Ingresa un valor mayor a cero.' };
  }

  const stripped = str.replace(/[\s$UScopusdCOPUSD]/g, '');
  if (!stripped || !/^[0-9.,]+$/.test(stripped)) {
    return { ok: false, error: 'Ingresa una cantidad numérica válida.' };
  }

  let normalizedNumberStr = stripped;

  if (currency === 'COP') {
    const dotGroups = stripped.split('.');
    const commaGroups = stripped.split(',');
    const isDotThousands =
      dotGroups.length > 1 &&
      !stripped.includes(',') &&
      dotGroups.slice(1).every((g) => g.length === 3);
    const isCommaThousands =
      commaGroups.length > 1 &&
      !stripped.includes('.') &&
      commaGroups.slice(1).every((g) => g.length === 3);

    if (isDotThousands || isCommaThousands) {
      normalizedNumberStr = stripped.replace(/[.,]/g, '');
    } else if (stripped.includes('.') && stripped.includes(',')) {
      const lastDot = stripped.lastIndexOf('.');
      const lastComma = stripped.lastIndexOf(',');
      if (lastComma > lastDot) {
        normalizedNumberStr = stripped.replace(/\./g, '').replace(',', '.');
      } else {
        normalizedNumberStr = stripped.replace(/,/g, '');
      }
    } else if (stripped.includes(',')) {
      normalizedNumberStr = stripped.replace(',', '.');
    }
  } else {
    if (stripped.includes('.') && stripped.includes(',')) {
      const lastDot = stripped.lastIndexOf('.');
      const lastComma = stripped.lastIndexOf(',');
      if (lastComma > lastDot) {
        normalizedNumberStr = stripped.replace(/\./g, '').replace(',', '.');
      } else {
        normalizedNumberStr = stripped.replace(/,/g, '');
      }
    } else if (stripped.includes(',')) {
      const parts = stripped.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        normalizedNumberStr = `${parts[0]}.${parts[1]}`;
      } else if (parts.slice(1).every((g) => g.length === 3)) {
        normalizedNumberStr = stripped.replace(/,/g, '');
      } else {
        return { ok: false, error: 'Ingresa una cantidad numérica válida en dólares.' };
      }
    } else if (stripped.includes('.')) {
      const parts = stripped.split('.');
      if (parts.length > 2) {
        if (parts.slice(1).every((g) => g.length === 3)) {
          normalizedNumberStr = stripped.replace(/\./g, '');
        } else {
          return { ok: false, error: 'Ingresa una cantidad numérica válida en dólares.' };
        }
      }
    }
  }

  const parsed = Number(normalizedNumberStr);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ok: false, error: 'Ingresa un valor mayor a cero.' };
  }

  const rounded = currency === 'COP' ? Math.round(parsed) : Math.round(parsed * 100) / 100;
  const maxAllowed = currency === 'COP' ? MAX_DONATION_AMOUNT_COP : MAX_DONATION_AMOUNT_USD;
  if (rounded > maxAllowed) {
    return {
      ok: false,
      error:
        currency === 'COP'
          ? 'El valor ingresado supera el límite permitido en pesos.'
          : 'El valor ingresado supera el límite permitido en dólares.',
    };
  }

  return { ok: true, amount: rounded };
}

export function formatDonationAmount(
  amount?: number,
  currency: import('../types/tribu').DonationCurrency = 'COP'
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return '';
  }
  if (currency === 'USD') {
    const hasCents = Math.abs(amount - Math.round(amount)) > 0.001;
    const formatted = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(amount);
    return `US$ ${formatted} USD`;
  }
  const formatted = new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `$ ${formatted} COP`;
}

export interface DonationMetrics {
  verifiedCOP: number;
  verifiedUSD: number;
  pendingCOP: number;
  pendingUSD: number;
  verifiedCount: number;
  pendingCount: number;
  rejectedCount: number;
  totalCount: number;
}

export function computeDonationMetrics(
  inquiries: Pick<
    import('../types/tribu').Inquiry,
    'source' | 'donationAmount' | 'donationCurrency' | 'donationPaymentStatus'
  >[]
): DonationMetrics {
  let verifiedCOP = 0;
  let verifiedUSD = 0;
  let pendingCOP = 0;
  let pendingUSD = 0;
  let verifiedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;
  let totalCount = 0;

  for (const inq of inquiries) {
    if (inq.source !== 'territorio') continue;
    totalCount += 1;
    const status = inq.donationPaymentStatus || 'Pendiente';
    const currency = normalizeDonationCurrency(inq.donationCurrency);
    const amount =
      typeof inq.donationAmount === 'number' &&
      Number.isFinite(inq.donationAmount) &&
      inq.donationAmount > 0
        ? inq.donationAmount
        : 0;

    if (status === 'Verificado') {
      verifiedCount += 1;
      if (currency === 'USD') {
        verifiedUSD = Math.round((verifiedUSD + amount) * 100) / 100;
      } else {
        verifiedCOP += Math.round(amount);
      }
    } else if (status === 'Rechazado') {
      rejectedCount += 1;
    } else {
      pendingCount += 1;
      if (currency === 'USD') {
        pendingUSD = Math.round((pendingUSD + amount) * 100) / 100;
      } else {
        pendingCOP += Math.round(amount);
      }
    }
  }

  return {
    verifiedCOP,
    verifiedUSD,
    pendingCOP,
    pendingUSD,
    verifiedCount,
    pendingCount,
    rejectedCount,
    totalCount,
  };
}

export function formatRntDisplayNumber(rntNumber?: string | null): string {
  const raw = typeof rntNumber === 'string' ? rntNumber.trim() : '';
  if (!raw) return '';
  const cleaned = raw.replace(/^(?:R\.?\s*N\.?\s*T\.?\s*(?:N[°ºo.]*)?\s*[:#-]*\s*)+/i, '').trim();
  return cleaned ? `RNT ${cleaned}` : raw;
}

export function sanitizeAboutRntCertificateUrl(rawUrl: unknown): {
  ok: boolean;
  value: string | undefined;
} {
  if (rawUrl === undefined || rawUrl === null) {
    return { ok: true, value: undefined };
  }
  if (typeof rawUrl !== 'string') {
    return { ok: false, value: undefined };
  }
  const trimmed = rawUrl.trim().slice(0, 2048);
  if (!trimmed) {
    return { ok: true, value: undefined };
  }
  if (!isSafeMediaUrl(trimmed)) {
    return { ok: false, value: undefined };
  }
  return { ok: true, value: trimmed };
}

const LEGACY_ABOUT_DESCRIPTIONS = [
  'Nariño Tribu es una red comunitaria de ecoturismo, guianza local y cultura viva en el sur de Colombia. Conectamos viajeros responsables con reservas naturales campesinas, páramos, humedales y talleres artesanales, garantizando que el turismo proteja el agua y fortalezca la economía del territorio.',
  'Nariño Tribu es una red de viajeros que nos unimos por el amor y el cuidado de las montañas para dar a conocer el ecoturismo, con guías locales, teniendo encanuta el turismo responsable para la sostenibilidad de todos y llevando la cultura viva en el sur de Colombia. Somos viajeros responsables con reservas naturales campesinas, páramos, humedales y talleres artesanales, garantizando que el turismo proteja el agua y fortalezca la economía del territorio.',
];

export const DEFAULT_ABOUT_DESCRIPTION =
  'Nuestra Tribu es una comunidad de caminantes que nos unimos por el amor y el respeto a nuestras montañas para vivir el ecoturismo en minga con la tierra. De la mano de anfitriones y guardianes locales, recorremos con responsabilidad reservas naturales, páramos, humedales y talleres artesanales en el sur de Colombia, que cada paso proteja el territorio, honre nuestra cultura viva y fortalezca la economía de quienes lo habitan.';

export function resolveAboutDescription(description?: string | null): string {
  const raw = typeof description === 'string' ? description.trim() : '';
  if (!raw) return DEFAULT_ABOUT_DESCRIPTION;
  const normalized = raw.replace(/\s+/g, ' ');
  if (LEGACY_ABOUT_DESCRIPTIONS.includes(normalized)) {
    return DEFAULT_ABOUT_DESCRIPTION;
  }
  return raw;
}

export const DEFAULT_STORE_HEADER = {
  eyebrow: 'Economía local',
  title: 'Tienda de la Tribu',
  description:
    'Tejidos de telar andino, fibras de fique, café de origen nariñense y equipamiento de montaña. Cada compra fortalece talleres rurales del departamento.',
} as const;

export interface ResolvedStoreHeader {
  eyebrow: string;
  title: string;
  description: string;
}

export function resolveStoreHeaderContent(
  about?: Partial<import('../types/tribu').AboutContent> | null
): ResolvedStoreHeader {
  const eyebrow =
    typeof about?.storeEyebrow === 'string' && about.storeEyebrow.trim().length > 0
      ? about.storeEyebrow.trim()
      : DEFAULT_STORE_HEADER.eyebrow;
  const title =
    typeof about?.storeTitle === 'string' && about.storeTitle.trim().length > 0
      ? about.storeTitle.trim()
      : DEFAULT_STORE_HEADER.title;
  const description =
    typeof about?.storeDescription === 'string' && about.storeDescription.trim().length > 0
      ? about.storeDescription.trim()
      : DEFAULT_STORE_HEADER.description;
  return { eyebrow, title, description };
}

export function sanitizeStoreHeaderPatch(rawInput: unknown): {
  storeEyebrow?: string;
  storeTitle?: string;
  storeDescription?: string;
} {
  if (!rawInput || typeof rawInput !== 'object') return {};
  const b = rawInput as Record<string, unknown>;
  const patch: {
    storeEyebrow?: string;
    storeTitle?: string;
    storeDescription?: string;
  } = {};
  if (typeof b.storeEyebrow === 'string') {
    patch.storeEyebrow = b.storeEyebrow.trim().slice(0, 80);
  }
  if (typeof b.storeTitle === 'string') {
    patch.storeTitle = b.storeTitle.trim().slice(0, 120);
  }
  if (typeof b.storeDescription === 'string') {
    patch.storeDescription = b.storeDescription.trim().slice(0, 800);
  }
  return patch;
}

export type CompanionDocGateState =
  | 'not_required'
  | 'unverified'
  | 'verifying'
  | 'duplicate_blocked'
  | 'pending_found_confirm'
  | 'unlocked_new_user'
  | 'unlocked_existing_partial';

/**
 * Determines whether a traveler spot for another person (companion spot or
 * bookingFor === 'other') must verify its document ID in the system BEFORE
 * unlocking all personal, medical, and consent fields.
 */
export function getCompanionDocGateState(params: {
  requiresDocVerificationFirst: boolean;
  isVerifying: boolean;
  hasDocumentError: boolean;
  alreadyInEventCode?: string;
  hasPendingFoundProfile: boolean;
  lookupStatus: 'idle' | 'found_with_consent' | 'found_without_consent' | 'not_found';
  autoFilledFromSystem: boolean;
}): {
  state: CompanionDocGateState;
  canFillOtherFields: boolean;
} {
  if (!params.requiresDocVerificationFirst) {
    return { state: 'not_required', canFillOtherFields: true };
  }
  if (params.hasDocumentError || Boolean(params.alreadyInEventCode)) {
    return { state: 'duplicate_blocked', canFillOtherFields: false };
  }
  if (params.isVerifying) {
    return { state: 'verifying', canFillOtherFields: false };
  }
  if (params.hasPendingFoundProfile) {
    return { state: 'pending_found_confirm', canFillOtherFields: false };
  }
  if (params.lookupStatus === 'not_found') {
    return { state: 'unlocked_new_user', canFillOtherFields: true };
  }
  if (
    (params.lookupStatus === 'found_without_consent' ||
      params.lookupStatus === 'found_with_consent') &&
    params.autoFilledFromSystem
  ) {
    return { state: 'unlocked_existing_partial', canFillOtherFields: true };
  }
  return { state: 'unverified', canFillOtherFields: false };
}




