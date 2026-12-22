import type {
  ElectronicBillingConfig,
  Order,
  Reservation,
  SiteConfig,
} from '../types/tribu.ts';
import { computeReservationPaymentSummary } from './paymentLedger.ts';
import { formatSequentialInvoiceNumber } from './invoiceSequence.ts';
import { formatDepartureDisplayDate } from './tribuLogic.ts';

export const DEFAULT_ELECTRONIC_BILLING_CONFIG: ElectronicBillingConfig = {
  legalName: 'NARIÑO TRIBU',
  commercialName: 'Nariño Tribu',
  nit: '1085271483',
  dv: '6',
  documentType: 'C.C.',
  taxpayerType: 'Operador Turístico Comunitario',
  taxRegime: 'Régimen Ordinario',
  taxResponsibilities: '05 - Impto. renta y compl. régimen ordinario',
  ciiuCode: '4799',
  ciiuDescription: 'Comercio al por menor y operación ecoturística comunitaria',
  address: 'Cr28a Calle 17 - 22 Oficina 101',
  city: 'Pasto',
  department: 'Nariño',
  country: 'Colombia',
  phone: '3178510777',
  email: 'santiago11franco11@gmail.com',
  invoicePrefix: 'FACT',
  dianResolutionNumber: '',
  dianResolutionDate: '',
  dianResolutionValidMonths: 24,
  dianRangeFrom: '1',
  dianRangeTo: '5000',
  technicalKey: '',
  softwareProvider: 'Nariño Tribu · Módulo Comprobante de Pago',
  defaultPaymentMeans: 'Transferencia bancaria / Nequi / Daviplata / Llave',
};

function cleanString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function upgradeLegacyBillingValue(
  value: string,
  pattern: RegExp,
  replacement: string
): string {
  return pattern.test(value) ? replacement : value;
}

export function resolveElectronicBillingConfig(
  siteConfig?: Partial<SiteConfig> | null
): ElectronicBillingConfig {
  const raw = siteConfig?.electronicBilling;
  const brand = cleanString(siteConfig?.brandName, 80, DEFAULT_ELECTRONIC_BILLING_CONFIG.commercialName);
  const resolvedLegalName = upgradeLegacyBillingValue(
    cleanString(raw?.legalName, 140, DEFAULT_ELECTRONIC_BILLING_CONFIG.legalName),
    /nayibe|guerrero\s+riascos/i,
    DEFAULT_ELECTRONIC_BILLING_CONFIG.legalName
  );
  const resolvedTaxpayerType = upgradeLegacyBillingValue(
    cleanString(raw?.taxpayerType, 80, DEFAULT_ELECTRONIC_BILLING_CONFIG.taxpayerType),
    /persona\s+natural|sucesi[oó]n\s+il[ií]quida/i,
    DEFAULT_ELECTRONIC_BILLING_CONFIG.taxpayerType
  );
  const resolvedTaxRegime = upgradeLegacyBillingValue(
    cleanString(raw?.taxRegime, 80, DEFAULT_ELECTRONIC_BILLING_CONFIG.taxRegime),
    /\biva\b/i,
    DEFAULT_ELECTRONIC_BILLING_CONFIG.taxRegime
  );
  const resolvedTaxResponsibilities =
    typeof raw?.taxResponsibilities === 'string'
      ? raw.taxResponsibilities.trim() === ''
        ? ''
        : upgradeLegacyBillingValue(
            raw.taxResponsibilities.trim().replace(/\s+/g, ' ').slice(0, 160),
            /05\s*-\s*impto\.\s*renta\s*·\s*49\s*-\s*no\s+responsable\s+de\s+iva/i,
            DEFAULT_ELECTRONIC_BILLING_CONFIG.taxResponsibilities
          )
      : DEFAULT_ELECTRONIC_BILLING_CONFIG.taxResponsibilities;
  const resolvedAddress = upgradeLegacyBillingValue(
    cleanString(raw?.address, 140, DEFAULT_ELECTRONIC_BILLING_CONFIG.address),
    /marid[ií]az|cl\s*18\s*34/i,
    DEFAULT_ELECTRONIC_BILLING_CONFIG.address
  );
  const resolvedEmail = upgradeLegacyBillingValue(
    cleanString(raw?.email, 120, DEFAULT_ELECTRONIC_BILLING_CONFIG.email),
    /nayibe\.guerrero/i,
    DEFAULT_ELECTRONIC_BILLING_CONFIG.email
  );

  return {
    legalName: resolvedLegalName,
    commercialName: cleanString(raw?.commercialName, 100, brand),
    nit: cleanString(raw?.nit, 24, DEFAULT_ELECTRONIC_BILLING_CONFIG.nit).replace(/[^\d]/g, '') || DEFAULT_ELECTRONIC_BILLING_CONFIG.nit,
    dv: cleanString(raw?.dv, 4, DEFAULT_ELECTRONIC_BILLING_CONFIG.dv).replace(/[^\d]/g, '') || DEFAULT_ELECTRONIC_BILLING_CONFIG.dv,
    documentType: cleanString(raw?.documentType, 24, DEFAULT_ELECTRONIC_BILLING_CONFIG.documentType),
    taxpayerType: resolvedTaxpayerType,
    taxRegime: resolvedTaxRegime,
    taxResponsibilities: resolvedTaxResponsibilities,
    ciiuCode: cleanString(raw?.ciiuCode, 12, DEFAULT_ELECTRONIC_BILLING_CONFIG.ciiuCode),
    ciiuDescription: cleanString(
      raw?.ciiuDescription,
      160,
      DEFAULT_ELECTRONIC_BILLING_CONFIG.ciiuDescription || ''
    ),
    address: resolvedAddress,
    city: cleanString(raw?.city, 60, DEFAULT_ELECTRONIC_BILLING_CONFIG.city),
    department: cleanString(raw?.department, 60, DEFAULT_ELECTRONIC_BILLING_CONFIG.department),
    country: cleanString(raw?.country, 60, DEFAULT_ELECTRONIC_BILLING_CONFIG.country),
    phone: cleanString(raw?.phone, 30, DEFAULT_ELECTRONIC_BILLING_CONFIG.phone),
    email: resolvedEmail,
    invoicePrefix:
      cleanString(raw?.invoicePrefix, 10, DEFAULT_ELECTRONIC_BILLING_CONFIG.invoicePrefix)
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, '') || DEFAULT_ELECTRONIC_BILLING_CONFIG.invoicePrefix,
    dianResolutionNumber:
      typeof raw?.dianResolutionNumber === 'string'
        ? raw.dianResolutionNumber.trim().slice(0, 40)
        : DEFAULT_ELECTRONIC_BILLING_CONFIG.dianResolutionNumber,
    dianResolutionDate:
      typeof raw?.dianResolutionDate === 'string'
        ? raw.dianResolutionDate.trim().slice(0, 30)
        : DEFAULT_ELECTRONIC_BILLING_CONFIG.dianResolutionDate,
    dianResolutionValidMonths:
      typeof raw?.dianResolutionValidMonths === 'number' &&
      Number.isFinite(raw.dianResolutionValidMonths)
        ? Math.min(60, Math.max(1, Math.floor(raw.dianResolutionValidMonths)))
        : DEFAULT_ELECTRONIC_BILLING_CONFIG.dianResolutionValidMonths,
    dianRangeFrom:
      cleanString(raw?.dianRangeFrom, 20, DEFAULT_ELECTRONIC_BILLING_CONFIG.dianRangeFrom).replace(
        /[^\d]/g,
        ''
      ) || DEFAULT_ELECTRONIC_BILLING_CONFIG.dianRangeFrom,
    dianRangeTo:
      cleanString(raw?.dianRangeTo, 20, DEFAULT_ELECTRONIC_BILLING_CONFIG.dianRangeTo).replace(
        /[^\d]/g,
        ''
      ) || DEFAULT_ELECTRONIC_BILLING_CONFIG.dianRangeTo,
    technicalKey:
      typeof raw?.technicalKey === 'string'
        ? raw.technicalKey.trim().slice(0, 100)
        : DEFAULT_ELECTRONIC_BILLING_CONFIG.technicalKey,
    softwareProvider: cleanString(
      raw?.softwareProvider,
      120,
      DEFAULT_ELECTRONIC_BILLING_CONFIG.softwareProvider
    ),
    defaultPaymentMeans: cleanString(
      raw?.defaultPaymentMeans,
      120,
      DEFAULT_ELECTRONIC_BILLING_CONFIG.defaultPaymentMeans
    ),
  };
}

export function sanitizeElectronicBillingPatch(
  current: ElectronicBillingConfig | undefined,
  patch: unknown
): ElectronicBillingConfig {
  const base = resolveElectronicBillingConfig({ electronicBilling: current });
  if (!patch || typeof patch !== 'object') return base;
  const p = patch as Record<string, unknown>;
  const merged: Partial<ElectronicBillingConfig> = {
    ...base,
    ...(typeof p.legalName === 'string' ? { legalName: p.legalName } : {}),
    ...(typeof p.commercialName === 'string' ? { commercialName: p.commercialName } : {}),
    ...(typeof p.nit === 'string' ? { nit: p.nit } : {}),
    ...(typeof p.dv === 'string' ? { dv: p.dv } : {}),
    ...(typeof p.documentType === 'string' ? { documentType: p.documentType } : {}),
    ...(typeof p.taxpayerType === 'string' ? { taxpayerType: p.taxpayerType } : {}),
    ...(typeof p.taxRegime === 'string' ? { taxRegime: p.taxRegime } : {}),
    ...(typeof p.taxResponsibilities === 'string'
      ? { taxResponsibilities: p.taxResponsibilities }
      : {}),
    ...(typeof p.ciiuCode === 'string' ? { ciiuCode: p.ciiuCode } : {}),
    ...(typeof p.ciiuDescription === 'string' ? { ciiuDescription: p.ciiuDescription } : {}),
    ...(typeof p.address === 'string' ? { address: p.address } : {}),
    ...(typeof p.city === 'string' ? { city: p.city } : {}),
    ...(typeof p.department === 'string' ? { department: p.department } : {}),
    ...(typeof p.country === 'string' ? { country: p.country } : {}),
    ...(typeof p.phone === 'string' ? { phone: p.phone } : {}),
    ...(typeof p.email === 'string' ? { email: p.email } : {}),
    ...(typeof p.invoicePrefix === 'string' ? { invoicePrefix: p.invoicePrefix } : {}),
    ...(typeof p.dianResolutionNumber === 'string'
      ? { dianResolutionNumber: p.dianResolutionNumber }
      : {}),
    ...(typeof p.dianResolutionDate === 'string'
      ? { dianResolutionDate: p.dianResolutionDate }
      : {}),
    ...(p.dianResolutionValidMonths !== undefined
      ? { dianResolutionValidMonths: Number(p.dianResolutionValidMonths) }
      : {}),
    ...(typeof p.dianRangeFrom === 'string' ? { dianRangeFrom: p.dianRangeFrom } : {}),
    ...(typeof p.dianRangeTo === 'string' ? { dianRangeTo: p.dianRangeTo } : {}),
    ...(typeof p.technicalKey === 'string' ? { technicalKey: p.technicalKey } : {}),
    ...(typeof p.softwareProvider === 'string' ? { softwareProvider: p.softwareProvider } : {}),
    ...(typeof p.defaultPaymentMeans === 'string'
      ? { defaultPaymentMeans: p.defaultPaymentMeans }
      : {}),
  };
  return resolveElectronicBillingConfig({ electronicBilling: merged as ElectronicBillingConfig });
}

export function formatNitWithDv(config: Pick<ElectronicBillingConfig, 'nit' | 'dv'>): string {
  const nit = String(config.nit || DEFAULT_ELECTRONIC_BILLING_CONFIG.nit).trim();
  const dv = String(config.dv || '').trim();
  return dv ? `${nit}-${dv}` : nit;
}

export function formatDianResolutionSummary(config: ElectronicBillingConfig): string {
  const prefix = config.invoicePrefix || 'FACT';
  const range = `Prefijo ${prefix} del ${config.dianRangeFrom || '1'} al ${config.dianRangeTo || '5000'}`;
  if (config.dianResolutionNumber) {
    const datePart = config.dianResolutionDate ? ` del ${config.dianResolutionDate}` : '';
    const validPart = config.dianResolutionValidMonths
      ? ` · Vigencia ${config.dianResolutionValidMonths} meses`
      : '';
    return `Resolución DIAN N.º ${config.dianResolutionNumber}${datePart} · ${range}${validPart}`;
  }
  return `Numeración electrónica ${range} · Titular RUT NIT ${formatNitWithDv(config)}`;
}

/**
 * Pure TypeScript FIPS 180-4 SHA-384 (produces 96-hex lowercase digest matching DIAN CUFE length).
 * Synchronous and dependency-free for identical execution in Node.js tests and browser PDF/email builders.
 */
const SHA512_K_HI = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  0xca273ece, 0xd186b8c7, 0xeada7dd6, 0xf57d4f7f, 0x06f067aa, 0x0a637dc5, 0x113f9804, 0x1b710b35,
  0x28db77f5, 0x32caab7b, 0x3c9ebe0a, 0x431d67c4, 0x4cc5d4be, 0x597f299c, 0x5fcb6fab, 0x6c44198c,
]);

const SHA512_K_LO = new Uint32Array([
  0xd728ae22, 0x23ef65cd, 0xec4d3b2f, 0x8189dbbc, 0xf348b538, 0xb605d019, 0xaf194f9b, 0xda6d8118,
  0xa3030242, 0x45706fbe, 0x4ee4b28c, 0xd5ffb4e2, 0xf27b896f, 0x3b1696b1, 0x25c71235, 0xcf692694,
  0x9ef14ad2, 0x384f25e3, 0x8b8cd5b5, 0x77ac9c65, 0x592b0275, 0x6ea6e483, 0xbd41fbd4, 0x831153b5,
  0xee66dfab, 0x2db43210, 0x98fb213f, 0xbeef0ee4, 0x3da88fc2, 0x930aa725, 0xe003826f, 0x0a0e6e70,
  0x46d22ffc, 0x5c26c926, 0x5ac42aed, 0x9d95b3df, 0x8baf63de, 0x3c77b2a8, 0x47edaee6, 0x1482353b,
  0x4cf10364, 0xbc423001, 0xd0f89791, 0x0654be30, 0xd6ef5218, 0x5565a910, 0x5771202a, 0x32bbd1b8,
  0xb8d2d0c8, 0x5141ab53, 0xdf8eeb99, 0xe19b48a8, 0xc5c95a63, 0xe3418acb, 0x7763e373, 0xd6b2b8a3,
  0x5defb2fc, 0x43172f60, 0xa1f0ab72, 0x1a6439ec, 0x23631e28, 0xde82bde9, 0xb2c67915, 0xe372532b,
  0xea26619c, 0x21c0c207, 0xcde0eb1e, 0xee6ed178, 0x72176fba, 0xa2c898a6, 0xbef90dae, 0x131c471b,
  0x23047d84, 0x40c72493, 0x15c9bebc, 0x9c100d4c, 0xcb3e42b6, 0xfc657e2a, 0x3ad6faec, 0x4a475817,
]);

export function sha384Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 17) / 128) * 128;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  const hiLen = Math.floor(bitLen / 0x100000000);
  const loLen = bitLen >>> 0;
  dv.setUint32(paddedLen - 8, hiLen, false);
  dv.setUint32(paddedLen - 4, loLen, false);

  // Initial SHA-384 IV (FIPS 180-4)
  const hHi = new Uint32Array([
    0xcbbb9d5d, 0x629a292a, 0x9159015a, 0x152fecd8,
    0x67332667, 0x8eb44a87, 0xdb0c2e0d, 0x47b5481d,
  ]);
  const hLo = new Uint32Array([
    0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939,
    0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4,
  ]);

  const wHi = new Uint32Array(80);
  const wLo = new Uint32Array(80);

  const rotr64 = (hi: number, lo: number, n: number): [number, number] => {
    if (n === 0) return [hi >>> 0, lo >>> 0];
    if (n < 32) {
      return [
        ((hi >>> n) | (lo << (32 - n))) >>> 0,
        ((lo >>> n) | (hi << (32 - n))) >>> 0,
      ];
    }
    const s = n - 32;
    return [
      ((lo >>> s) | (hi << (32 - s))) >>> 0,
      ((hi >>> s) | (lo << (32 - s))) >>> 0,
    ];
  };

  const shr64 = (hi: number, lo: number, n: number): [number, number] => {
    if (n < 32) {
      return [hi >>> n, ((lo >>> n) | (hi << (32 - n))) >>> 0];
    }
    return [0, hi >>> (n - 32)];
  };

  const add2 = (aHi: number, aLo: number, bHi: number, bLo: number): [number, number] => {
    const lo = (aLo >>> 0) + (bLo >>> 0);
    const carry = lo > 0xffffffff ? 1 : 0;
    const hi = ((aHi >>> 0) + (bHi >>> 0) + carry) >>> 0;
    return [hi, lo >>> 0];
  };

  for (let offset = 0; offset < paddedLen; offset += 128) {
    for (let i = 0; i < 16; i++) {
      wHi[i] = dv.getUint32(offset + i * 8, false);
      wLo[i] = dv.getUint32(offset + i * 8 + 4, false);
    }
    for (let i = 16; i < 80; i++) {
      const [s0aHi, s0aLo] = rotr64(wHi[i - 15], wLo[i - 15], 1);
      const [s0bHi, s0bLo] = rotr64(wHi[i - 15], wLo[i - 15], 8);
      const [s0cHi, s0cLo] = shr64(wHi[i - 15], wLo[i - 15], 7);
      const s0Hi = (s0aHi ^ s0bHi ^ s0cHi) >>> 0;
      const s0Lo = (s0aLo ^ s0bLo ^ s0cLo) >>> 0;

      const [s1aHi, s1aLo] = rotr64(wHi[i - 2], wLo[i - 2], 19);
      const [s1bHi, s1bLo] = rotr64(wHi[i - 2], wLo[i - 2], 61);
      const [s1cHi, s1cLo] = shr64(wHi[i - 2], wLo[i - 2], 6);
      const s1Hi = (s1aHi ^ s1bHi ^ s1cHi) >>> 0;
      const s1Lo = (s1aLo ^ s1bLo ^ s1cLo) >>> 0;

      let [sumHi, sumLo] = add2(wHi[i - 16], wLo[i - 16], s0Hi, s0Lo);
      [sumHi, sumLo] = add2(sumHi, sumLo, wHi[i - 7], wLo[i - 7]);
      [sumHi, sumLo] = add2(sumHi, sumLo, s1Hi, s1Lo);
      wHi[i] = sumHi;
      wLo[i] = sumLo;
    }

    let aHi = hHi[0], aLo = hLo[0];
    let bHi = hHi[1], bLo = hLo[1];
    let cHi = hHi[2], cLo = hLo[2];
    let dHi = hHi[3], dLo = hLo[3];
    let eHi = hHi[4], eLo = hLo[4];
    let fHi = hHi[5], fLo = hLo[5];
    let gHi = hHi[6], gLo = hLo[6];
    let hhHi = hHi[7], hhLo = hLo[7];

    for (let i = 0; i < 80; i++) {
      const [e1Hi, e1Lo] = rotr64(eHi, eLo, 14);
      const [e2Hi, e2Lo] = rotr64(eHi, eLo, 18);
      const [e3Hi, e3Lo] = rotr64(eHi, eLo, 41);
      const S1Hi = (e1Hi ^ e2Hi ^ e3Hi) >>> 0;
      const S1Lo = (e1Lo ^ e2Lo ^ e3Lo) >>> 0;

      const chHi = ((eHi & fHi) ^ (~eHi & gHi)) >>> 0;
      const chLo = ((eLo & fLo) ^ (~eLo & gLo)) >>> 0;

      let [t1Hi, t1Lo] = add2(hhHi, hhLo, S1Hi, S1Lo);
      [t1Hi, t1Lo] = add2(t1Hi, t1Lo, chHi, chLo);
      [t1Hi, t1Lo] = add2(t1Hi, t1Lo, SHA512_K_HI[i], SHA512_K_LO[i]);
      [t1Hi, t1Lo] = add2(t1Hi, t1Lo, wHi[i], wLo[i]);

      const [a1Hi, a1Lo] = rotr64(aHi, aLo, 28);
      const [a2Hi, a2Lo] = rotr64(aHi, aLo, 34);
      const [a3Hi, a3Lo] = rotr64(aHi, aLo, 39);
      const S0Hi = (a1Hi ^ a2Hi ^ a3Hi) >>> 0;
      const S0Lo = (a1Lo ^ a2Lo ^ a3Lo) >>> 0;

      const majHi = ((aHi & bHi) ^ (aHi & cHi) ^ (bHi & cHi)) >>> 0;
      const majLo = ((aLo & bLo) ^ (aLo & cLo) ^ (bLo & cLo)) >>> 0;

      const [t2Hi, t2Lo] = add2(S0Hi, S0Lo, majHi, majLo);

      hhHi = gHi; hhLo = gLo;
      gHi = fHi; gLo = fLo;
      fHi = eHi; fLo = eLo;
      [eHi, eLo] = add2(dHi, dLo, t1Hi, t1Lo);
      dHi = cHi; dLo = cLo;
      cHi = bHi; cLo = bLo;
      bHi = aHi; bLo = aLo;
      [aHi, aLo] = add2(t1Hi, t1Lo, t2Hi, t2Lo);
    }

    [hHi[0], hLo[0]] = add2(hHi[0], hLo[0], aHi, aLo);
    [hHi[1], hLo[1]] = add2(hHi[1], hLo[1], bHi, bLo);
    [hHi[2], hLo[2]] = add2(hHi[2], hLo[2], cHi, cLo);
    [hHi[3], hLo[3]] = add2(hHi[3], hLo[3], dHi, dLo);
    [hHi[4], hLo[4]] = add2(hHi[4], hLo[4], eHi, eLo);
    [hHi[5], hLo[5]] = add2(hHi[5], hLo[5], fHi, fLo);
    [hHi[6], hLo[6]] = add2(hHi[6], hLo[6], gHi, gLo);
    [hHi[7], hLo[7]] = add2(hHi[7], hLo[7], hhHi, hhLo);
  }

  // SHA-384 outputs the first 6 64-bit words = 48 bytes = 96 hex characters
  let hex = '';
  for (let i = 0; i < 6; i++) {
    hex += (hHi[i] >>> 0).toString(16).padStart(8, '0');
    hex += (hLo[i] >>> 0).toString(16).padStart(8, '0');
  }
  return hex;
}

const UNITS_ES = [
  '',
  'UN',
  'DOS',
  'TRES',
  'CUATRO',
  'CINCO',
  'SEIS',
  'SIETE',
  'OCHO',
  'NUEVE',
  'DIEZ',
  'ONCE',
  'DOCE',
  'TRECE',
  'CATORCE',
  'QUINCE',
  'DIECISÉIS',
  'DIECISIETE',
  'DIECIOCHO',
  'DIECINUEVE',
  'VEINTE',
  'VEINTIÚN',
  'VEINTIDÓS',
  'VEINTITRÉS',
  'VEINTICUATRO',
  'VEINTICINCO',
  'VEINTISÉIS',
  'VEINTISIETE',
  'VEINTIOCHO',
  'VEINTINUEVE',
];

const TENS_ES = [
  '',
  'DIEZ',
  'VEINTE',
  'TREINTA',
  'CUARENTA',
  'CINCUENTA',
  'SESENTA',
  'SETENTA',
  'OCHENTA',
  'NOVENTA',
];

const HUNDREDS_ES = [
  '',
  'CIENTO',
  'DOSCIENTOS',
  'TRESCIENTOS',
  'CUATROCIENTOS',
  'QUINIENTOS',
  'SEISCIENTOS',
  'SETECIENTOS',
  'OCHOCIENTOS',
  'NOVECIENTOS',
];

function convertBelow1000(n: number): string {
  const num = Math.floor(n);
  if (num === 0) return '';
  if (num === 100) return 'CIEN';
  const hundreds = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(HUNDREDS_ES[hundreds]);
  if (rem > 0) {
    if (rem < 30) {
      parts.push(UNITS_ES[rem]);
    } else {
      const ten = Math.floor(rem / 10);
      const unit = rem % 10;
      if (unit === 0) {
        parts.push(TENS_ES[ten]);
      } else {
        parts.push(`${TENS_ES[ten]} Y ${UNITS_ES[unit]}`);
      }
    }
  }
  return parts.join(' ').trim();
}

export function numberToSpanishWordsCOP(amountInput: number): string {
  const amount = Math.max(0, Math.round(Number(amountInput) || 0));
  if (amount === 0) return 'CERO PESOS M/CTE';

  const millions = Math.floor(amount / 1_000_000);
  const remainderAfterMillions = amount % 1_000_000;
  const thousands = Math.floor(remainderAfterMillions / 1_000);
  const units = remainderAfterMillions % 1_000;

  const segments: string[] = [];
  if (millions > 0) {
    if (millions === 1) {
      segments.push('UN MILLÓN');
    } else {
      segments.push(`${convertBelow1000(millions)} MILLONES`);
    }
  }
  if (thousands > 0) {
    if (thousands === 1) {
      segments.push('MIL');
    } else {
      segments.push(`${convertBelow1000(thousands)} MIL`);
    }
  }
  if (units > 0) {
    segments.push(convertBelow1000(units));
  }

  let words = segments.join(' ').replace(/\s+/g, ' ').trim();
  if (words.endsWith('UN')) {
    words = `${words}O`;
  }
  const suffix =
    amount === 1
      ? 'PESO M/CTE'
      : remainderAfterMillions === 0 && millions >= 1
      ? 'DE PESOS M/CTE'
      : 'PESOS M/CTE';
  return `${words} ${suffix}`;
}

export interface InvoiceLineItem {
  code: string;
  description: string;
  quantity: number;
  unitPriceCOP: number;
  discountCOP: number;
  taxRatePercent: number;
  taxAmountCOP: number;
  lineTotalCOP: number;
}

export interface ElectronicInvoiceDocumentData {
  documentTypeLabel: string;
  invoiceNumber: string;
  invoiceSequenceNumber?: string;
  referenceCode: string;
  issueDateISO: string;
  issueDateDisplay: string;
  dueDateISO: string;
  cufe: string;
  dianQrValue: string;
  portalQrValue?: string;
  dianResolutionSummary: string;
  emitter: ElectronicBillingConfig;
  emitterNitWithDv: string;
  rntNumber: string;
  customer: {
    name: string;
    documentType: string;
    documentId: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    taxRegime: string;
  };
  lines: InvoiceLineItem[];
  grossSubtotalCOP: number;
  totalDiscountCOP: number;
  discountBreakdown: Array<{ label: string; amountCOP: number }>;
  netBeforeTaxCOP: number;
  ivaPercent: number;
  ivaAmountCOP: number;
  incAmountCOP: number;
  totalCOP: number;
  totalInWords: string;
  paymentForm: 'Contado' | 'Crédito / Abono parcial';
  paymentMeans: string;
  paidAmountCOP: number;
  remainingBalanceCOP: number;
  overpaidCOP: number;
  paymentStatusLabel: string;
  invoiceStatusBadge: string;
  legalVatNote: string;
}

function formatIssueDateTimePARTS(iso?: string): {
  dateISO: string;
  timeStr: string;
  display: string;
} {
  const parsed = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  // Format in Colombia time (-05:00) deterministically when possible
  const colMillis = safe.getTime() - 5 * 60 * 60 * 1000;
  const col = new Date(colMillis);
  const y = col.getUTCFullYear();
  const m = String(col.getUTCMonth() + 1).padStart(2, '0');
  const d = String(col.getUTCDate()).padStart(2, '0');
  const hh = String(col.getUTCHours()).padStart(2, '0');
  const mm = String(col.getUTCMinutes()).padStart(2, '0');
  const ss = String(col.getUTCSeconds()).padStart(2, '0');
  const dateISO = `${y}-${m}-${d}`;
  const timeStr = `${hh}:${mm}:${ss}-05:00`;
  const display = `${dateISO} ${hh}:${mm} (-05:00)`;
  return { dateISO, timeStr, display };
}

export function computeInvoiceCufe(params: {
  invoiceNumber: string;
  issueDateISO: string;
  issueTimeStr: string;
  netAmountCOP: number;
  ivaAmountCOP?: number;
  totalCOP: number;
  emitterNit: string;
  customerDocumentId: string;
  technicalKey?: string;
}): string {
  const valFac = Math.max(0, Math.round(params.netAmountCOP)).toFixed(2);
  const valIva = Math.max(0, Math.round(params.ivaAmountCOP || 0)).toFixed(2);
  const valTot = Math.max(0, Math.round(params.totalCOP)).toFixed(2);
  const techKey =
    (params.technicalKey || '').trim() ||
    `TRIBU-FE-${params.emitterNit || '1085271483'}`;
  const seed = [
    params.invoiceNumber,
    params.issueDateISO,
    params.issueTimeStr,
    valFac,
    '01',
    valIva,
    '04',
    '0.00',
    '03',
    '0.00',
    valTot,
    params.emitterNit,
    params.customerDocumentId || '222222222222',
    techKey,
    '1',
  ].join('');
  return sha384Hex(seed);
}

export function buildDianQrPayload(params: {
  invoiceNumber: string;
  issueDateISO: string;
  emitterNit: string;
  customerDocumentId: string;
  netAmountCOP: number;
  ivaAmountCOP: number;
  totalCOP: number;
  cufe: string;
  verificationUrl?: string;
}): string {
  const lines = [
    `NumFac: ${params.invoiceNumber}`,
    `FecFac: ${params.issueDateISO}`,
    `NitFac: ${params.emitterNit}`,
    `DocAdq: ${params.customerDocumentId || '222222222222'}`,
    `ValFac: ${Math.max(0, Math.round(params.netAmountCOP)).toFixed(2)}`,
    `ValIva: ${Math.max(0, Math.round(params.ivaAmountCOP)).toFixed(2)}`,
    `ValOtroIm: 0.00`,
    `ValTotal: ${Math.max(0, Math.round(params.totalCOP)).toFixed(2)}`,
    `CUFE: ${params.cufe}`,
  ];
  if (params.verificationUrl) {
    lines.push(`URL: ${params.verificationUrl}`);
  }
  return lines.join('\n');
}

export function formatInvoiceNumberForEmitter(
  rawCodeOrInvoice: string,
  emitter: ElectronicBillingConfig
): string {
  const prefix = (emitter.invoicePrefix || 'FACT').toUpperCase().replace(/[^A-Z0-9-]/g, '') || 'FACT';
  const clean = String(rawCodeOrInvoice || 'TRIBU')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '');
  if (!clean) return `${prefix}-TRIBU`;
  if (clean.startsWith('FACT-')) {
    return prefix === 'FACT' ? clean : `${prefix}-${clean.slice(5)}`;
  }
  if (clean.startsWith(`${prefix}-`)) {
    return clean;
  }
  return `${prefix}-${clean}`;
}

export function buildReservationElectronicInvoice(
  reservation: Reservation,
  options?: {
    siteConfig?: Partial<SiteConfig> | null;
    expeditionDateISO?: string;
    portalQrUrl?: string;
    todayISO?: string;
    latestInvoiceNumber?: string;
  }
): ElectronicInvoiceDocumentData {
  const emitter = resolveElectronicBillingConfig(options?.siteConfig);
  const rntNumber = String(options?.siteConfig?.about?.rntNumber || '').trim();
  const paySummary = computeReservationPaymentSummary(
    {
      ...reservation,
      departureDateISO: reservation.departureDateISO || options?.expeditionDateISO,
    },
    options?.todayISO
  );

  const invoiceNumber = formatInvoiceNumberForEmitter(
    options?.latestInvoiceNumber || paySummary.invoiceNumber || reservation.code,
    emitter
  );

  const totalCOP = Math.max(0, Math.round(Number(reservation.totalCOP) || 0));
  const firstTripDiscount = Math.max(0, Math.round(Number(reservation.firstTripDiscountAmountCOP) || 0));
  const minorDiscount = Math.max(0, Math.round(Number(reservation.minorDiscountAmountCOP) || 0));
  const groupDiscount = Math.max(0, Math.round(Number(reservation.discountAmountCOP) || 0));
  const specialDiscount = Math.max(0, Math.round(Number(reservation.specialDiscountAmountCOP) || 0));

  const discountBreakdown: Array<{ label: string; amountCOP: number }> = [];
  if (specialDiscount > 0) {
    discountBreakdown.push({
      label: 'Descuento especial — cupos adicionales',
      amountCOP: specialDiscount,
    });
  }
  if (firstTripDiscount > 0) {
    discountBreakdown.push({
      label: `Bono primer viaje — cupo principal (-${reservation.firstTripDiscountPercent || 0}%)`,
      amountCOP: firstTripDiscount,
    });
  }
  if (minorDiscount > 0) {
    discountBreakdown.push({
      label: `Tarifa diferencial menores (-${reservation.minorDiscountPercent || 0}%)`,
      amountCOP: minorDiscount,
    });
  }
  if (groupDiscount > 0) {
    discountBreakdown.push({
      label: `Descuento grupal (-${reservation.discountPercent || 0}%)`,
      amountCOP: groupDiscount,
    });
  }

  const rawSubtotal = Math.max(0, Math.round(Number(reservation.subtotalCOP) || 0));
  const sumExplicitDiscounts = discountBreakdown.reduce((acc, d) => acc + d.amountCOP, 0);
  const grossSubtotalCOP =
    rawSubtotal >= totalCOP
      ? rawSubtotal
      : totalCOP + sumExplicitDiscounts;
  const totalDiscountCOP = Math.max(0, grossSubtotalCOP - totalCOP);

  // Reconcile if explicit discount lines don't add up exactly to (gross - total)
  if (totalDiscountCOP > 0 && sumExplicitDiscounts !== totalDiscountCOP) {
    const diff = totalDiscountCOP - sumExplicitDiscounts;
    if (diff > 0) {
      discountBreakdown.push({ label: 'Ajuste / descuento promocional aplicado', amountCOP: diff });
    }
  } else if (totalDiscountCOP === 0) {
    discountBreakdown.length = 0;
  }

  const spots = Math.max(1, Math.round(Number(reservation.spots) || 1));
  const departureDisplay = formatDepartureDisplayDate(
    reservation.departureDateISO || options?.expeditionDateISO,
    reservation.dateLabel
  ).fullText;

  const isPrivateGuide = reservation.bookingCategory === 'private-guide';
  const lineQty = isPrivateGuide ? Math.max(1, Math.round(Number(reservation.privateDays) || 1)) : spots;
  const unitPriceCOP = Math.round(grossSubtotalCOP / lineQty);
  const description = isPrivateGuide
    ? `Acompañamiento privado (${reservation.privateRouteLabel || reservation.expeditionTitle}) · Líder de Expedición: ${
        reservation.guideName || 'Asignado'
      } · Fecha: ${departureDisplay} · ${spots} caminante(s)`
    : `Expedición ecoturística: ${reservation.expeditionTitle} · Salida: ${departureDisplay} · Encuentro: ${
        reservation.meetingPoint || 'Por confirmar'
      }`;

  const lines: InvoiceLineItem[] = [
    {
      code: isPrivateGuide
        ? `GUIA-${String(reservation.guideId || 'PRIV').toUpperCase().slice(0, 14)}`
        : `EXP-${String(reservation.expeditionId || reservation.code).toUpperCase().slice(0, 14)}`,
      description,
      quantity: lineQty,
      unitPriceCOP,
      discountCOP: totalDiscountCOP,
      taxRatePercent: 0,
      taxAmountCOP: 0,
      lineTotalCOP: totalCOP,
    },
  ];

  const { dateISO, timeStr, display } = formatIssueDateTimePARTS(
    reservation.invoiceIssuedAt || reservation.createdAt
  );
  const dueDateISO = paySummary.deadlineDateISO || dateISO;
  const customerDocId = String(reservation.documentId || '').trim() || '222222222222';
  const primaryTraveler = reservation.travelers?.[0];
  const customerPhone =
    String(primaryTraveler?.phone || reservation.emergencyPhone || '').trim() || 'No registrado';
  const customerCity =
    String(primaryTraveler?.departureCity || 'Pasto, Nariño').trim() || 'Pasto, Nariño';

  const cufe = computeInvoiceCufe({
    invoiceNumber,
    issueDateISO: dateISO,
    issueTimeStr: timeStr,
    netAmountCOP: totalCOP,
    ivaAmountCOP: 0,
    totalCOP,
    emitterNit: emitter.nit,
    customerDocumentId: customerDocId,
    technicalKey: emitter.technicalKey,
  });

  const dianQrValue = buildDianQrPayload({
    invoiceNumber,
    issueDateISO: dateISO,
    emitterNit: emitter.nit,
    customerDocumentId: customerDocId,
    netAmountCOP: totalCOP,
    ivaAmountCOP: 0,
    totalCOP,
    cufe,
    verificationUrl: options?.portalQrUrl,
  });

  const paidAmountCOP = paySummary.paidAmountCOP;
  const remainingBalanceCOP = paySummary.remainingBalanceCOP;
  const overpaidCOP = Math.max(0, paidAmountCOP - totalCOP);
  const paymentForm: 'Contado' | 'Crédito / Abono parcial' = paySummary.hasAbono
    ? 'Crédito / Abono parcial'
    : 'Contado';

  const invoiceStatusBadge = paySummary.isCancelled
    ? 'ANULADA / CANCELADA'
    : paySummary.isFullyPaid
    ? 'PAGO VALIDADO'
    : paySummary.hasAbono
    ? 'ABONO VALIDADO'
    : 'PENDIENTE DE VERIFICACIÓN';

  return {
    documentTypeLabel: 'COMPROBANTE DE PAGO',
    invoiceNumber,
    invoiceSequenceNumber: formatSequentialInvoiceNumber(reservation.invoiceSequence) || undefined,
    referenceCode: reservation.code,
    issueDateISO: dateISO,
    issueDateDisplay: display,
    dueDateISO,
    cufe,
    dianQrValue,
    portalQrValue: options?.portalQrUrl || reservation.code,
    dianResolutionSummary: formatDianResolutionSummary(emitter),
    emitter,
    emitterNitWithDv: formatNitWithDv(emitter),
    rntNumber,
    customer: {
      name:
        reservation.bookingFor === 'other' && reservation.bookedByName
          ? `${reservation.fullName} (Titular compra: ${reservation.bookedByName})`
          : reservation.fullName,
      documentType: primaryTraveler?.documentType || 'C.C.',
      documentId: customerDocId,
      email: reservation.email || reservation.bookedByEmail || 'Sin correo',
      phone: customerPhone,
      address: customerCity,
      city: customerCity,
      taxRegime: 'Consumidor final',
    },
    lines,
    grossSubtotalCOP,
    totalDiscountCOP,
    discountBreakdown,
    netBeforeTaxCOP: totalCOP,
    ivaPercent: 0,
    ivaAmountCOP: 0,
    incAmountCOP: 0,
    totalCOP,
    totalInWords: numberToSpanishWordsCOP(totalCOP),
    paymentForm,
    paymentMeans: emitter.defaultPaymentMeans,
    paidAmountCOP,
    remainingBalanceCOP,
    overpaidCOP,
    paymentStatusLabel: reservation.paymentStatus || 'Pendiente',
    invoiceStatusBadge,
    legalVatNote: '',
  };
}

export function buildOrderElectronicInvoice(
  order: Order,
  options?: {
    siteConfig?: Partial<SiteConfig> | null;
  }
): ElectronicInvoiceDocumentData {
  const emitter = resolveElectronicBillingConfig(options?.siteConfig);
  const rntNumber = String(options?.siteConfig?.about?.rntNumber || '').trim();
  const invoiceNumber = formatInvoiceNumberForEmitter(order.orderNumber, emitter);

  const lines: InvoiceLineItem[] = order.items.map((item, idx) => {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const unit = Math.max(0, Math.round(Number(item.priceCOP) || 0));
    return {
      code: String(item.productId || `PROD-${idx + 1}`).toUpperCase().slice(0, 14),
      description: `${item.name}${item.variant ? ` (${item.variant})` : ''}`,
      quantity: qty,
      unitPriceCOP: unit,
      discountCOP: 0,
      taxRatePercent: 0,
      taxAmountCOP: 0,
      lineTotalCOP: unit * qty,
    };
  });

  const shippingCOP = Math.max(0, Math.round(Number(order.shippingCOP) || 0));
  if (shippingCOP > 0) {
    lines.push({
      code: 'ENVIO-NAC',
      description: `Servicio de envío y logística hacia ${order.city || 'Colombia'}`,
      quantity: 1,
      unitPriceCOP: shippingCOP,
      discountCOP: 0,
      taxRatePercent: 0,
      taxAmountCOP: 0,
      lineTotalCOP: shippingCOP,
    });
  }

  const linesSum = lines.reduce((acc, item) => acc + item.lineTotalCOP, 0);
  const totalCOP = Math.max(0, Math.round(Number(order.totalCOP) || linesSum));
  const grossSubtotalCOP = Math.max(linesSum, totalCOP);
  const totalDiscountCOP = Math.max(0, grossSubtotalCOP - totalCOP);

  const { dateISO, timeStr, display } = formatIssueDateTimePARTS(order.createdAt);
  const cufe = computeInvoiceCufe({
    invoiceNumber,
    issueDateISO: dateISO,
    issueTimeStr: timeStr,
    netAmountCOP: totalCOP,
    ivaAmountCOP: 0,
    totalCOP,
    emitterNit: emitter.nit,
    customerDocumentId: '222222222222',
    technicalKey: emitter.technicalKey,
  });

  const dianQrValue = buildDianQrPayload({
    invoiceNumber,
    issueDateISO: dateISO,
    emitterNit: emitter.nit,
    customerDocumentId: '222222222222',
    netAmountCOP: totalCOP,
    ivaAmountCOP: 0,
    totalCOP,
    cufe,
  });

  const isPaid = order.status === 'Pagado' || order.status === 'Enviado' || order.paymentStatus === 'Verificado';
  const paidAmountCOP = isPaid ? totalCOP : 0;
  const remainingBalanceCOP = order.status === 'Cancelado' ? 0 : Math.max(0, totalCOP - paidAmountCOP);

  return {
    documentTypeLabel: 'COMPROBANTE DE PAGO',
    invoiceNumber,
    invoiceSequenceNumber: formatSequentialInvoiceNumber(order.invoiceSequence) || undefined,
    referenceCode: order.orderNumber,
    issueDateISO: dateISO,
    issueDateDisplay: display,
    dueDateISO: dateISO,
    cufe,
    dianQrValue,
    dianResolutionSummary: formatDianResolutionSummary(emitter),
    emitter,
    emitterNitWithDv: formatNitWithDv(emitter),
    rntNumber,
    customer: {
      name: order.customerName,
      documentType: 'C.C.',
      documentId: 'Consumidor final',
      email: order.email,
      phone: order.phone || 'No registrado',
      address: `${order.address}, ${order.city}`,
      city: order.city,
      taxRegime: 'Consumidor final',
    },
    lines,
    grossSubtotalCOP,
    totalDiscountCOP,
    discountBreakdown:
      totalDiscountCOP > 0 ? [{ label: 'Descuento aplicado', amountCOP: totalDiscountCOP }] : [],
    netBeforeTaxCOP: totalCOP,
    ivaPercent: 0,
    ivaAmountCOP: 0,
    incAmountCOP: 0,
    totalCOP,
    totalInWords: numberToSpanishWordsCOP(totalCOP),
    paymentForm: 'Contado',
    paymentMeans: order.paymentMethod || emitter.defaultPaymentMeans,
    paidAmountCOP,
    remainingBalanceCOP,
    overpaidCOP: 0,
    paymentStatusLabel: order.paymentStatus || order.status,
    invoiceStatusBadge:
      order.status === 'Cancelado'
        ? 'ANULADA / CANCELADA'
        : isPaid
        ? 'PAGO VALIDADO'
        : 'PENDIENTE DE PAGO',
    legalVatNote: '',
  };
}
