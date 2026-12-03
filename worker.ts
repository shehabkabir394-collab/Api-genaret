import type {
  AdminEndpoint,
  AdminStatus,
  ApiKeyRecord,
  EndpointMode,
  EndpointParam,
  HttpMethod,
  PublicEndpoint,
  RequestLogEntry,
} from './src/types/api.ts';

interface KVStoreBinding {
  get(key: string, type?: 'text'): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  STORE_KV?: KVStoreBinding;
  ASSETS?: AssetsBinding;
  ADMIN_PASSCODE?: string;
  SESSION_SECRET?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

interface StoreData {
  adminCredential: StoredAdminCredential | null;
  endpoints: AdminEndpoint[];
  apiKeys: StoredApiKey[];
  sessionSecret?: string;
}

// =============================================================================
// Pure TypeScript MD5 (RFC 1321) for MovieBox X-Client-Token on Workers
// =============================================================================
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const padLen = ((56 - ((bytes.length + 1) % 64)) + 64) % 64;
  const buf = new Uint8Array(bytes.length + 1 + padLen + 8);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 8, bitLen >>> 0, true);
  view.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < buf.length; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const dTemp = D;
      D = C;
      C = B;
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      const s = MD5_S[i];
      const rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
      B = (B + rot) >>> 0;
      A = dTemp;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
}

// =============================================================================
// Web Crypto Helpers
// =============================================================================
function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function randomHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

async function digestHex(algo: 'SHA-1' | 'SHA-256' | 'SHA-512', input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest(algo, data);
  return toHex(new Uint8Array(buf));
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hashPassword(password: string): Promise<{ salt: string; hash: string }> {
  const salt = randomHex(16);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    key,
    256,
  );
  return { salt, hash: toHex(new Uint8Array(bits)) };
}

async function verifyPassword(password: string, salt: string, expectedHash: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: new TextEncoder().encode(salt),
        iterations: 100_000,
        hash: 'SHA-256',
      },
      key,
      256,
    );
    return timingSafeEqualBytes(new Uint8Array(bits), fromHex(expectedHash));
  } catch {
    return false;
  }
}

async function verifyPasscodeMatch(input: string, expected: string): Promise<boolean> {
  const a = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)));
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(expected)));
  return timingSafeEqualBytes(a, b);
}

async function signHmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return toBase64Url(new Uint8Array(sig));
}

const revokedTokens = new Set<string>();

interface TokenPayload {
  sub: string;
  jti: string;
  exp: number;
}

async function issueAdminToken(secret: string, subject = 'admin'): Promise<string> {
  const payload: TokenPayload = {
    sub: subject,
    jti: crypto.randomUUID(),
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await signHmac(secret, encoded);
  return `${encoded}.${signature}`;
}

async function verifyAdminToken(secret: string, token: string): Promise<TokenPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, providedSig] = parts;
    const expectedSig = await signHmac(secret, encoded);
    if (!timingSafeEqualBytes(new TextEncoder().encode(providedSig), new TextEncoder().encode(expectedSig))) {
      return null;
    }
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(encoded))) as TokenPayload;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp < Date.now()) {
      return null;
    }
    if (revokedTokens.has(decoded.jti)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

async function generateRawApiKey(isSandbox: boolean): Promise<{
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}> {
  const prefix = isSandbox ? 'rg_test_' : 'rg_live_';
  const rawKey = `${prefix}${randomHex(20)}`;
  const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;
  const keyHash = await digestHex('SHA-256', rawKey);
  return { rawKey, keyPrefix, keyHash };
}

// =============================================================================
// Outbound SSRF Guard (Worker-compatible)
// =============================================================================
function isPrivateIp(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(lower)) return true;
  return false;
}

function validateSafeOutboundUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isPrivateIp(hostname)
  ) {
    throw new Error('Private, local, or reserved hosts are blocked.');
  }
  return parsed;
}

// =============================================================================
// MovieBox Upstream Client (Web-standard fetch + MD5 X-Client-Token)
// =============================================================================
const MOVIEBOX_HOSTS = {
  primaryApi: 'https://h5-api.aoneroom.com',
  latestWeb: 'https://moviebox01.com',
  classicWeb: 'https://movie-box.co',
  sportsApi: 'https://h5-sport-api.aoneroom.com',
  staticCdns: ['https://pbcdnw.aoneroom.com', 'https://pbcdn.aoneroom.com'],
} as const;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let cachedGuestToken = '';
let cachedTokenFetchedAt = 0;
const TOKEN_TTL_MS = 25 * 60 * 1000;

function generateClientToken(): string {
  const ts = Math.floor(Date.now() / 1000);
  const reversed = String(ts).split('').reverse().join('');
  return `${ts},${md5Hex(reversed)}`;
}

function buildMovieBoxHeaders(options?: {
  lang?: string;
  referer?: string;
  bearerToken?: string;
}): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Referer: options?.referer || `${MOVIEBOX_HOSTS.latestWeb}/`,
    'X-Client-Info': JSON.stringify({ timezone: 'Asia/Dhaka' }),
    'X-Vip-Restrict': '0',
    'X-No-High-Risk-Restrict': '1',
    'X-Request-Lang': options?.lang || 'en',
  };
  if (options?.bearerToken) {
    headers.Authorization = `Bearer ${options.bearerToken}`;
  } else {
    headers['X-Client-Token'] = generateClientToken();
  }
  return headers;
}

function captureTokenFromResponse(res: Response): void {
  const xUserRaw = res.headers.get('x-user');
  if (!xUserRaw) return;
  try {
    const parsed = JSON.parse(xUserRaw) as { token?: string };
    if (typeof parsed.token === 'string' && parsed.token.length > 0) {
      cachedGuestToken = parsed.token;
      cachedTokenFetchedAt = Date.now();
    }
  } catch {
    // Ignore malformed header
  }
}

async function ensureGuestToken(forceRefresh = false, lang = 'en'): Promise<string> {
  if (!forceRefresh && cachedGuestToken && Date.now() - cachedTokenFetchedAt < TOKEN_TTL_MS) {
    return cachedGuestToken;
  }
  const res = await fetch(`${MOVIEBOX_HOSTS.primaryApi}/wefeed-h5api-bff/tab/get-bottom-tab-list`, {
    method: 'GET',
    headers: buildMovieBoxHeaders({ lang }),
  });
  captureTokenFromResponse(res);
  if (!cachedGuestToken) {
    const homeRes = await fetch(`${MOVIEBOX_HOSTS.primaryApi}/wefeed-h5api-bff/home?host=movie-box.co`, {
      method: 'GET',
      headers: buildMovieBoxHeaders({ lang }),
    });
    captureTokenFromResponse(homeRes);
  }
  return cachedGuestToken;
}

async function callMovieBoxApi(
  endpointPath: string,
  options: {
    baseUrl?: string;
    method?: 'GET' | 'POST';
    body?: unknown;
    lang?: string;
    referer?: string;
    requireGuestToken?: boolean;
  } = {},
): Promise<{ status: number; data: unknown }> {
  const baseUrl = options.baseUrl || MOVIEBOX_HOSTS.primaryApi;
  const method = options.method || 'GET';
  const lang = options.lang || 'en';
  const url = `${baseUrl}${endpointPath}`;

  if (options.requireGuestToken) {
    await ensureGuestToken(false, lang);
  }

  const execute = async (bearerToken?: string): Promise<{ httpStatus: number; json: unknown }> => {
    const headers = buildMovieBoxHeaders({
      lang,
      referer: options.referer,
      bearerToken,
    });
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'POST' && options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    captureTokenFromResponse(res);
    const text = await res.text();
    try {
      return { httpStatus: res.status, json: JSON.parse(text) };
    } catch {
      return { httpStatus: res.status, json: { raw: text } };
    }
  };

  let attempt = await execute(options.requireGuestToken ? cachedGuestToken : undefined);
  const jsonObj = (typeof attempt.json === 'object' && attempt.json !== null
    ? attempt.json
    : {}) as { code?: number; message?: string };

  if (
    attempt.httpStatus === 401 ||
    (jsonObj.code === 400 && typeof jsonObj.message === 'string' && jsonObj.message.toLowerCase().includes('token'))
  ) {
    const freshToken = await ensureGuestToken(true, lang);
    if (freshToken) {
      attempt = await execute(freshToken);
    }
  }

  return {
    status: attempt.httpStatus >= 200 && attempt.httpStatus <= 599 ? attempt.httpStatus : 200,
    data: attempt.json,
  };
}

async function resolveSubjectByTitle(
  title: string,
  lang = 'en',
): Promise<{ subjectId: string; detailPath: string; title: string } | null> {
  const res = await callMovieBoxApi('/wefeed-h5api-bff/subject/search', {
    method: 'POST',
    lang,
    requireGuestToken: true,
    body: { keyword: title, page: 1, perPage: 5, subjectType: 0 },
  });
  const payload = res.data as {
    data?: { items?: Array<{ subjectId?: string; detailPath?: string; title?: string }> };
  };
  const first = payload?.data?.items?.[0];
  if (!first?.subjectId) return null;
  return {
    subjectId: String(first.subjectId),
    detailPath: String(first.detailPath || ''),
    title: String(first.title || title),
  };
}

// =============================================================================
// Native Endpoint Execution
// =============================================================================
function asBodyObj(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function pickStr(
  query: Record<string, string>,
  body: Record<string, unknown>,
  keys: string[],
  fallback = '',
): string {
  for (const key of keys) {
    if (typeof query[key] === 'string' && query[key].trim() !== '') return query[key].trim();
    const bVal = body[key];
    if (typeof bVal === 'string' && bVal.trim() !== '') return bVal.trim();
    if (typeof bVal === 'number' && Number.isFinite(bVal)) return String(bVal);
  }
  return fallback;
}

function pickInt(
  query: Record<string, string>,
  body: Record<string, unknown>,
  keys: string[],
  fallback: number,
  min = 0,
  max = 1000,
): number {
  const raw = pickStr(query, body, keys, '');
  if (raw === '') return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(min, Math.floor(num)), max);
}

function mapCategoryToChannelId(cat: string): number {
  const normalized = cat.toLowerCase();
  if (normalized === '1' || normalized === 'movie' || normalized === 'movies') return 1;
  if (normalized === '2' || normalized === 'tv' || normalized === 'series' || normalized === 'tv-series') return 2;
  if (normalized === '6' || normalized === 'anime') return 6;
  if (normalized === '7' || normalized === 'short' || normalized === 'short-drama' || normalized === 'drama') return 7;
  const num = Number(cat);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 1;
}

async function runNativeHandler(
  handlerId: string,
  ctx: { method: string; query: Record<string, string>; body: unknown },
): Promise<{ status: number; data: unknown }> {
  const { query, body } = ctx;
  const bodyObj = asBodyObj(body);
  const lang = pickStr(query, bodyObj, ['lang'], 'en');

  switch (handlerId) {
    case 'mb-home': {
      const host = query.host?.trim() || 'movie-box.co';
      return callMovieBoxApi(`/wefeed-h5api-bff/home?host=${encodeURIComponent(host)}`, { lang });
    }
    case 'mb-search': {
      const keyword = pickStr(query, bodyObj, ['q', 'keyword']);
      if (!keyword) return { status: 400, data: { error: 'Missing required parameter: q (or keyword)' } };
      return callMovieBoxApi('/wefeed-h5api-bff/subject/search', {
        method: 'POST',
        lang,
        requireGuestToken: true,
        body: {
          keyword,
          page: pickInt(query, bodyObj, ['page'], 1, 1, 500),
          perPage: pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100),
          subjectType: pickInt(query, bodyObj, ['subjectType', 'type'], 0, 0, 20),
        },
      });
    }
    case 'mb-suggest': {
      const keyword = pickStr(query, bodyObj, ['q', 'keyword']);
      if (!keyword) return { status: 400, data: { error: 'Missing required parameter: q (or keyword)' } };
      return callMovieBoxApi('/wefeed-h5api-bff/subject/search-suggest', {
        method: 'POST',
        lang,
        body: {
          keyword,
          perPage: pickInt(query, bodyObj, ['perPage', 'limit'], 10, 1, 50),
        },
      });
    }
    case 'mb-hot-search':
      return callMovieBoxApi('/wefeed-h5api-bff/subject/everyone-search', { lang });
    case 'mb-trending': {
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 28, 1, 100);
      return callMovieBoxApi(`/wefeed-h5api-bff/subject/trending?page=${page}&perPage=${perPage}`, { lang });
    }
    case 'mb-ranking': {
      const id = query.id?.trim() || '872031290915189720';
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 20, 1, 100);
      return callMovieBoxApi(
        `/wefeed-h5api-bff/ranking-list/content?id=${encodeURIComponent(id)}&page=${page}&perPage=${perPage}`,
        { lang },
      );
    }
    case 'mb-filter': {
      const payload: Record<string, unknown> = {
        page: pickInt(query, bodyObj, ['page'], 1, 1, 500),
        perPage: pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100),
        channelId: mapCategoryToChannelId(pickStr(query, bodyObj, ['channelId', 'cat'], '1')),
        sort: pickStr(query, bodyObj, ['sort'], 'ForYou'),
      };
      const genre = pickStr(query, bodyObj, ['genre']);
      const country = pickStr(query, bodyObj, ['country']);
      const year = pickStr(query, bodyObj, ['year']);
      if (genre) payload.genre = genre;
      if (country) payload.country = country;
      if (year) payload.year = year;
      return callMovieBoxApi('/wefeed-h5api-bff/subject/filter', { method: 'POST', lang, body: payload });
    }
    case 'mb-filter-options':
      return callMovieBoxApi('/wefeed-h5api-bff/filter', { lang });
    case 'mb-platform': {
      const platform = query.platform?.trim() || 'Netflix';
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 6, 1, 6);
      return callMovieBoxApi(
        `/wefeed-h5api-bff/platform/play-list?page=${page}&perPage=${perPage}&platform=${encodeURIComponent(platform)}`,
        { lang },
      );
    }
    case 'mb-details': {
      let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
      let detailPath = query.detailPath?.trim() || query.slug?.trim() || '';
      const title = query.title?.trim() || query.q?.trim() || '';
      if (!subjectId && title) {
        const resolved = await resolveSubjectByTitle(title, lang);
        if (!resolved) return { status: 404, data: { error: `No title found matching "${title}".` } };
        subjectId = resolved.subjectId;
        detailPath = resolved.detailPath;
      }
      if (!subjectId) {
        return { status: 400, data: { error: 'Provide either ?title= or ?subjectId= (with optional ?detailPath=).' } };
      }
      return callMovieBoxApi(
        `/wefeed-h5api-bff/detail?detailPath=${encodeURIComponent(detailPath)}&subjectId=${encodeURIComponent(subjectId)}`,
        { lang },
      );
    }
    case 'mb-stream': {
      let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
      let detailPath = query.detailPath?.trim() || query.slug?.trim() || '';
      const title = query.title?.trim() || query.q?.trim() || '';
      if (!subjectId && title) {
        const resolved = await resolveSubjectByTitle(title, lang);
        if (!resolved) return { status: 404, data: { error: `No title found matching "${title}".` } };
        subjectId = resolved.subjectId;
        detailPath = resolved.detailPath;
      }
      if (!subjectId) {
        return { status: 400, data: { error: 'Provide either ?title= or ?subjectId= & ?detailPath=.' } };
      }
      const se = pickInt(query, bodyObj, ['se', 'season'], 0, 0, 200);
      const ep = pickInt(query, bodyObj, ['ep', 'episode'], 0, 0, 2000);
      const streamSignType = pickInt(query, bodyObj, ['streamSignType'], 1, 0, 10);
      const referer = detailPath
        ? `${MOVIEBOX_HOSTS.classicWeb}/movies/${detailPath}?id=${subjectId}`
        : `${MOVIEBOX_HOSTS.classicWeb}/`;
      const result = await callMovieBoxApi(
        `/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}&streamSignType=${streamSignType}`,
        { lang, referer },
      );
      if (typeof result.data === 'object' && result.data !== null) {
        return {
          status: result.status,
          data: {
            ...(result.data as Record<string, unknown>),
            subjectId,
            detailPath,
            playbackHeaders: { Referer: `${MOVIEBOX_HOSTS.classicWeb}/` },
          },
        };
      }
      return result;
    }
    case 'mb-captions': {
      let subjectId = query.subjectId?.trim() || '';
      let streamId = query.streamId?.trim() || query.id?.trim() || '';
      let detailPath = query.detailPath?.trim() || '';
      const format = query.format?.trim() || 'MP4';
      const title = query.title?.trim() || query.q?.trim() || '';
      if ((!subjectId || !streamId) && title) {
        const resolved = await resolveSubjectByTitle(title, lang);
        if (!resolved) return { status: 404, data: { error: `No title found matching "${title}".` } };
        subjectId = resolved.subjectId;
        detailPath = resolved.detailPath;
        const se = pickInt(query, bodyObj, ['se', 'season'], 0, 0, 200);
        const ep = pickInt(query, bodyObj, ['ep', 'episode'], 0, 0, 2000);
        const playRes = await callMovieBoxApi(
          `/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}&streamSignType=1`,
          { lang, referer: `${MOVIEBOX_HOSTS.classicWeb}/movies/${detailPath}?id=${subjectId}` },
        );
        const playData = playRes.data as { data?: { streams?: Array<{ id?: string }> } };
        streamId = String(playData?.data?.streams?.[0]?.id || '');
      }
      if (!subjectId || !streamId) {
        return { status: 400, data: { error: 'Provide ?subjectId= & ?streamId= (or ?title= to auto-resolve).' } };
      }
      return callMovieBoxApi(
        `/wefeed-h5api-bff/subject/caption?format=${encodeURIComponent(format)}&id=${encodeURIComponent(streamId)}&subjectId=${encodeURIComponent(subjectId)}&detailPath=${encodeURIComponent(detailPath)}`,
        { lang },
      );
    }
    case 'mb-related': {
      let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
      const title = query.title?.trim() || query.q?.trim() || '';
      if (!subjectId && title) {
        const resolved = await resolveSubjectByTitle(title, lang);
        if (!resolved) return { status: 404, data: { error: `No title found matching "${title}".` } };
        subjectId = resolved.subjectId;
      }
      if (!subjectId) return { status: 400, data: { error: 'Provide ?subjectId= or ?title=.' } };
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 18, 1, 100);
      return callMovieBoxApi(
        `/wefeed-h5api-bff/subject/detail-rec?subjectId=${encodeURIComponent(subjectId)}&page=${page}&perPage=${perPage}`,
        { lang },
      );
    }
    case 'mb-comments': {
      let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
      const title = query.title?.trim() || query.q?.trim() || '';
      if (!subjectId && title) {
        const resolved = await resolveSubjectByTitle(title, lang);
        if (!resolved) return { status: 404, data: { error: `No title found matching "${title}".` } };
        subjectId = resolved.subjectId;
      }
      if (!subjectId) return { status: 400, data: { error: 'Provide ?subjectId= or ?title=.' } };
      const page = pickInt(query, bodyObj, ['page'], 0, 0, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 20, 1, 100);
      return callMovieBoxApi(
        `/wefeed-h5api-bff/post/list/subject?id=${encodeURIComponent(subjectId)}&page=${page}&perPage=${perPage}`,
        { lang },
      );
    }
    case 'mb-staff': {
      const staffId = query.staffId?.trim() || query.id?.trim() || '';
      if (!staffId) return { status: 400, data: { error: 'Missing required parameter: staffId' } };
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);
      const type = (query.type || 'both').toLowerCase();
      if (type === 'list') {
        return callMovieBoxApi(
          `/wefeed-h5api-bff/staff/subject-list?perPage=${perPage}&page=${page}&staffId=${encodeURIComponent(staffId)}`,
          { lang },
        );
      }
      if (type === 'info') {
        return callMovieBoxApi(
          `/wefeed-h5api-bff/staff/staff-related?staffId=${encodeURIComponent(staffId)}`,
          { lang },
        );
      }
      const [listRes, infoRes] = await Promise.all([
        callMovieBoxApi(
          `/wefeed-h5api-bff/staff/subject-list?perPage=${perPage}&page=${page}&staffId=${encodeURIComponent(staffId)}`,
          { lang },
        ),
        callMovieBoxApi(
          `/wefeed-h5api-bff/staff/staff-related?staffId=${encodeURIComponent(staffId)}`,
          { lang },
        ),
      ]);
      return {
        status: listRes.status,
        data: {
          code: 0,
          message: 'ok',
          staffInfo: (infoRes.data as { data?: unknown })?.data ?? infoRes.data,
          filmography: (listRes.data as { data?: unknown })?.data ?? listRes.data,
        },
      };
    }
    case 'mb-upcoming': {
      const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
      const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);
      return callMovieBoxApi(`/wefeed-h5api-bff/upcoming-subject-list?page=${page}&perPage=${perPage}`, { lang });
    }
    case 'mb-bottom-tabs':
      return callMovieBoxApi('/wefeed-h5api-bff/tab/get-bottom-tab-list', { lang });
    case 'mb-sports-matches':
      return callMovieBoxApi('/wefeed-h5api-bff/live/match-list-v5', {
        baseUrl: MOVIEBOX_HOSTS.sportsApi,
        lang,
      });
    case 'mb-sports-leagues':
      return callMovieBoxApi('/wefeed-h5api-bff/live/league-tab', {
        baseUrl: MOVIEBOX_HOSTS.sportsApi,
        lang,
      });
    case 'mb-app-info': {
      const appName = query.appName?.trim() || 'moviebox';
      return callMovieBoxApi(
        `/wefeed-h5api-bff/app/get-latest-app-pkgs?appName=${encodeURIComponent(appName)}`,
        { lang },
      );
    }
    case 'mb-status':
      return {
        status: 200,
        data: {
          ok: true,
          runtime: 'cloudflare-workers',
          service: 'RouteGate MovieBox API Gateway',
          timestamp: new Date().toISOString(),
          upstreams: MOVIEBOX_HOSTS,
        },
      };
    case 'text-analyze': {
      const rawText = typeof query.text === 'string'
        ? query.text
        : typeof bodyObj.text === 'string'
          ? bodyObj.text
          : '';
      const trimmed = rawText.trim();
      if (!trimmed) return { status: 400, data: { error: 'Missing required parameter: text' } };
      const words = trimmed.split(/\s+/).filter(Boolean);
      const sentences = trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 0);
      const slug = trimmed.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 64);
      const freq: Record<string, number> = {};
      for (const w of words) {
        const clean = w.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (clean.length >= 3) freq[clean] = (freq[clean] || 0) + 1;
      }
      const topKeywords = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([word, count]) => ({ word, count }));
      return {
        status: 200,
        data: {
          characters: rawText.length,
          charactersNoSpaces: rawText.replace(/\s/g, '').length,
          wordCount: words.length,
          sentenceCount: sentences.length,
          estimatedReadSeconds: Math.max(1, Math.round((words.length / 200) * 60)),
          slug,
          topKeywords,
        },
      };
    }
    case 'uuid-batch': {
      const rawCount = Number(query.count ?? '5');
      const count = Number.isFinite(rawCount) ? Math.min(Math.max(1, Math.floor(rawCount)), 50) : 5;
      const format = query.format === 'hex' ? 'hex' : 'uuid';
      const items = Array.from({ length: count }, () => (format === 'hex' ? randomHex(16) : crypto.randomUUID()));
      return { status: 200, data: { count: items.length, format, generatedAt: new Date().toISOString(), items } };
    }
    case 'json-validate': {
      const payload = typeof body === 'object' && body !== null ? body : null;
      if (!payload) return { status: 400, data: { valid: false, error: 'Request body must be a valid JSON object or array.' } };
      const stats = { keys: 0, maxDepth: 0 };
      const walk = (node: unknown, depth: number) => {
        if (depth > stats.maxDepth) stats.maxDepth = depth;
        if (Array.isArray(node)) {
          for (const item of node) walk(item, depth + 1);
        } else if (node !== null && typeof node === 'object') {
          const entries = Object.entries(node as Record<string, unknown>);
          stats.keys += entries.length;
          for (const [, val] of entries) walk(val, depth + 1);
        }
      };
      walk(payload, 1);
      const serialized = JSON.stringify(payload);
      return {
        status: 200,
        data: {
          valid: true,
          byteLength: new TextEncoder().encode(serialized).byteLength,
          totalKeys: stats.keys,
          maxDepth: stats.maxDepth,
          minified: serialized,
        },
      };
    }
    case 'hash-digest': {
      const input = typeof query.input === 'string' ? query.input : '';
      const algo = (query.algorithm || 'sha256').toLowerCase();
      if (!input) return { status: 400, data: { error: 'Missing required query parameter: input' } };
      let digest = '';
      if (algo === 'md5') digest = md5Hex(input);
      else if (algo === 'sha1') digest = await digestHex('SHA-1', input);
      else if (algo === 'sha256') digest = await digestHex('SHA-256', input);
      else if (algo === 'sha512') digest = await digestHex('SHA-512', input);
      else return { status: 400, data: { error: 'Unsupported algorithm. Use sha256, sha512, sha1, or md5.' } };
      return { status: 200, data: { algorithm: algo, inputLength: input.length, digest } };
    }
    case 'timestamp-convert': {
      const rawValue = query.value?.trim();
      let date: Date;
      if (!rawValue) date = new Date();
      else if (/^\d{10}$/.test(rawValue)) date = new Date(Number(rawValue) * 1000);
      else if (/^\d{13}$/.test(rawValue)) date = new Date(Number(rawValue));
      else date = new Date(rawValue);
      if (Number.isNaN(date.getTime())) {
        return { status: 400, data: { error: 'Unrecognized timestamp or ISO date string.' } };
      }
      return {
        status: 200,
        data: {
          iso8601: date.toISOString(),
          unixSeconds: Math.floor(date.getTime() / 1000),
          unixMilliseconds: date.getTime(),
          utcString: date.toUTCString(),
        },
      };
    }
    default:
      return { status: 500, data: { error: 'Native handler not registered.' } };
  }
}

// =============================================================================
// Seed Endpoints & KV Store
// =============================================================================
const SEED_ENDPOINTS: AdminEndpoint[] = [
  {
    id: 'ep-mb-home',
    name: 'MovieBox Home Feed',
    slug: 'home',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Fetches banners, shelves, OTT platforms, short TV, and coming soon lists.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-home',
    parameters: [
      { name: 'host', location: 'query', type: 'string', required: false, defaultValue: 'movie-box.co', description: 'MovieBox host parameter.' },
      { name: 'lang', location: 'query', type: 'string', required: false, defaultValue: 'en', description: 'Request language.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:00:00.000Z',
    updatedAt: '2026-12-03T10:00:00.000Z',
  },
  {
    id: 'ep-mb-search',
    name: 'MovieBox Search',
    slug: 'search',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Searches movies, TV series, anime, K-Drama, Bangla, and Hindi titles (GET or POST).',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-search',
    parameters: [
      { name: 'q', location: 'query', type: 'string', required: true, defaultValue: 'Inception', description: 'Search keyword.' },
      { name: 'page', location: 'query', type: 'number', required: false, defaultValue: '1', description: 'Page number.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '24', description: 'Results per page.' },
      { name: 'subjectType', location: 'query', type: 'number', required: false, defaultValue: '0', description: '0=All, 1=Movie, 2=TV Series, 6=Anime, 7=Short Drama.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:01:00.000Z',
    updatedAt: '2026-12-03T10:01:00.000Z',
  },
  {
    id: 'ep-mb-suggest',
    name: 'MovieBox Search Auto-Suggest',
    slug: 'suggest',
    method: 'GET',
    category: 'MovieBox Core',
    description: 'Returns live autocomplete search suggestions for a keyword.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-suggest',
    parameters: [
      { name: 'q', location: 'query', type: 'string', required: true, defaultValue: 'Squid', description: 'Partial keyword.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '10', description: 'Max suggestions.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:02:00.000Z',
    updatedAt: '2026-12-03T10:02:00.000Z',
  },
  {
    id: 'ep-mb-hot-search',
    name: 'Hot / Everyone Searching',
    slug: 'hot-search',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches popular and currently trending search keywords.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-hot-search',
    parameters: [{ name: 'lang', location: 'query', type: 'string', required: false, defaultValue: 'en', description: 'Language.' }],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:03:00.000Z',
    updatedAt: '2026-12-03T10:03:00.000Z',
  },
  {
    id: 'ep-mb-trending',
    name: 'Global Trending Now',
    slug: 'trending',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches globally trending movies and series with pagination.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-trending',
    parameters: [
      { name: 'page', location: 'query', type: 'number', required: false, defaultValue: '1', description: 'Page number.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '28', description: 'Items per page.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:04:00.000Z',
    updatedAt: '2026-12-03T10:04:00.000Z',
  },
  {
    id: 'ep-mb-ranking',
    name: 'Official Ranking List / Top Charts',
    slug: 'ranking',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Fetches curated top chart ranking lists by ranking ID.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-ranking',
    parameters: [
      { name: 'id', location: 'query', type: 'string', required: false, defaultValue: '872031290915189720', description: 'Ranking list ID.' },
      { name: 'page', location: 'query', type: 'number', required: false, defaultValue: '1', description: 'Page number.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '20', description: 'Items per page.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:05:00.000Z',
    updatedAt: '2026-12-03T10:05:00.000Z',
  },
  {
    id: 'ep-mb-filter',
    name: 'Browse & Filter Catalog',
    slug: 'filter',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Filters catalog by channel/category, genre, country, year, and sort order.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-filter',
    parameters: [
      { name: 'channelId', location: 'query', type: 'string', required: false, defaultValue: '1', description: '1=Movie, 2=Series, 6=Anime, 7=Short Drama.' },
      { name: 'genre', location: 'query', type: 'string', required: false, defaultValue: 'Action', description: 'Genre.' },
      { name: 'country', location: 'query', type: 'string', required: false, defaultValue: 'India', description: 'Country.' },
      { name: 'year', location: 'query', type: 'string', required: false, defaultValue: '2026', description: 'Year.' },
      { name: 'sort', location: 'query', type: 'string', required: false, defaultValue: 'ForYou', description: 'ForYou | Hottest | Latest | Rating.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:06:00.000Z',
    updatedAt: '2026-12-03T10:06:00.000Z',
  },
  {
    id: 'ep-mb-filter-options',
    name: 'Filter Options Tree',
    slug: 'filter-options',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Returns all available channels, genres, countries, and release years.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-filter-options',
    parameters: [{ name: 'lang', location: 'query', type: 'string', required: false, defaultValue: 'en', description: 'Language.' }],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:07:00.000Z',
    updatedAt: '2026-12-03T10:07:00.000Z',
  },
  {
    id: 'ep-mb-platform',
    name: 'OTT Platform Playlist',
    slug: 'platform',
    method: 'GET',
    category: 'MovieBox OTT',
    description: 'Fetches OTT platform playlists (Netflix, PrimeVideo, Disney, Hoichoi, Zee5; max perPage=6).',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-platform',
    parameters: [
      { name: 'platform', location: 'query', type: 'string', required: false, defaultValue: 'Netflix', description: 'Platform name.' },
      { name: 'page', location: 'query', type: 'number', required: false, defaultValue: '1', description: 'Page number.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '6', description: 'Max 6.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:08:00.000Z',
    updatedAt: '2026-12-03T10:08:00.000Z',
  },
  {
    id: 'ep-mb-details',
    name: 'Movie / Series Full Details',
    slug: 'details',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches full metadata, seasons, episodes, cast, dubs, and trailers by title or subjectId.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-details',
    parameters: [
      { name: 'title', location: 'query', type: 'string', required: false, defaultValue: 'Inception', description: 'Title to auto-resolve.' },
      { name: 'subjectId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'MovieBox subjectId.' },
      { name: 'detailPath', location: 'query', type: 'string', required: false, defaultValue: '', description: 'MovieBox detailPath.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:09:00.000Z',
    updatedAt: '2026-12-03T10:09:00.000Z',
  },
  {
    id: 'ep-mb-stream',
    name: 'Direct MP4 Play Streams',
    slug: 'stream',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches direct MP4 play URLs (360p-1080p) by title or subjectId.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-stream',
    parameters: [
      { name: 'title', location: 'query', type: 'string', required: false, defaultValue: 'Inception', description: 'Title to auto-resolve.' },
      { name: 'subjectId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'MovieBox subjectId.' },
      { name: 'detailPath', location: 'query', type: 'string', required: false, defaultValue: '', description: 'MovieBox detailPath.' },
      { name: 'se', location: 'query', type: 'number', required: false, defaultValue: '0', description: 'Season (0 for movies).' },
      { name: 'ep', location: 'query', type: 'number', required: false, defaultValue: '0', description: 'Episode (0 for movies).' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:10:00.000Z',
    updatedAt: '2026-12-03T10:10:00.000Z',
  },
  {
    id: 'ep-mb-captions',
    name: 'Subtitles & Captions (.srt)',
    slug: 'captions',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches official subtitle files (.srt) for a stream.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-captions',
    parameters: [
      { name: 'title', location: 'query', type: 'string', required: false, defaultValue: 'Inception', description: 'Title to auto-resolve.' },
      { name: 'subjectId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'subjectId.' },
      { name: 'streamId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'streamId.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:11:00.000Z',
    updatedAt: '2026-12-03T10:11:00.000Z',
  },
  {
    id: 'ep-mb-related',
    name: 'Related & Similar Movies',
    slug: 'related',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches recommended similar titles.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-related',
    parameters: [
      { name: 'title', location: 'query', type: 'string', required: false, defaultValue: 'Inception', description: 'Title to auto-resolve.' },
      { name: 'subjectId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'subjectId.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:12:00.000Z',
    updatedAt: '2026-12-03T10:12:00.000Z',
  },
  {
    id: 'ep-mb-comments',
    name: 'User Comments & Reviews',
    slug: 'comments',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches user comments and community reviews.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-comments',
    parameters: [
      { name: 'title', location: 'query', type: 'string', required: false, defaultValue: 'Inception', description: 'Title to auto-resolve.' },
      { name: 'subjectId', location: 'query', type: 'string', required: false, defaultValue: '', description: 'subjectId.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:13:00.000Z',
    updatedAt: '2026-12-03T10:13:00.000Z',
  },
  {
    id: 'ep-mb-staff',
    name: 'Actor & Director Filmography',
    slug: 'staff',
    method: 'GET',
    category: 'MovieBox Media',
    description: 'Fetches actor/director info and credits by staffId.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-staff',
    parameters: [
      { name: 'staffId', location: 'query', type: 'string', required: true, defaultValue: '3272684782454465152', description: 'Staff ID.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:14:00.000Z',
    updatedAt: '2026-12-03T10:14:00.000Z',
  },
  {
    id: 'ep-mb-upcoming',
    name: 'Upcoming / Coming Soon Calendar',
    slug: 'upcoming',
    method: 'GET',
    category: 'MovieBox Discovery',
    description: 'Lists upcoming releases.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-upcoming',
    parameters: [
      { name: 'page', location: 'query', type: 'number', required: false, defaultValue: '1', description: 'Page.' },
      { name: 'perPage', location: 'query', type: 'number', required: false, defaultValue: '24', description: 'Per page.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:15:00.000Z',
    updatedAt: '2026-12-03T10:15:00.000Z',
  },
  {
    id: 'ep-mb-bottom-tabs',
    name: 'Bottom Tabs Config',
    slug: 'bottom-tabs',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Fetches navigation bottom tab configuration.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-bottom-tabs',
    parameters: [],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:16:00.000Z',
    updatedAt: '2026-12-03T10:16:00.000Z',
  },
  {
    id: 'ep-mb-sports-matches',
    name: 'Live Sports & Football Matches',
    slug: 'sports/matches',
    method: 'GET',
    category: 'MovieBox Sports',
    description: 'Fetches live football and sports match streams.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-sports-matches',
    parameters: [],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:17:00.000Z',
    updatedAt: '2026-12-03T10:17:00.000Z',
  },
  {
    id: 'ep-mb-sports-leagues',
    name: 'Sports Leagues Tabs',
    slug: 'sports/leagues',
    method: 'GET',
    category: 'MovieBox Sports',
    description: 'Fetches available live sports leagues.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-sports-leagues',
    parameters: [],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:18:00.000Z',
    updatedAt: '2026-12-03T10:18:00.000Z',
  },
  {
    id: 'ep-mb-app-info',
    name: 'Latest App Packages (APK Info)',
    slug: 'app-info',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Fetches latest MovieBox Android APK package info.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'mb-app-info',
    parameters: [
      { name: 'appName', location: 'query', type: 'string', required: false, defaultValue: 'moviebox', description: 'App name.' },
    ],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:19:00.000Z',
    updatedAt: '2026-12-03T10:19:00.000Z',
  },
  {
    id: 'ep-mb-status',
    name: 'Gateway & Upstream Status',
    slug: 'status',
    method: 'GET',
    category: 'MovieBox Utility',
    description: 'Public health and upstream host status check.',
    authRequired: false,
    mode: 'native',
    nativeHandlerId: 'mb-status',
    parameters: [],
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-03T10:20:00.000Z',
    updatedAt: '2026-12-03T10:20:00.000Z',
  },
];

const KV_STORE_KEY = 'routegate:store:v1';
let memoryFallbackStore: StoreData | null = null;
const memoryLogs: RequestLogEntry[] = [];
const rateWindows = new Map<string, number[]>();

async function loadStore(env: WorkerEnv): Promise<StoreData> {
  if (env.STORE_KV) {
    const raw = await env.STORE_KV.get(KV_STORE_KEY, 'text');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoreData;
        const existingEndpoints = Array.isArray(parsed.endpoints) ? parsed.endpoints : [];
        const existingIds = new Set(existingEndpoints.map((e) => e.id));
        const missing = SEED_ENDPOINTS.filter((e) => !existingIds.has(e.id));
        return {
          adminCredential: parsed.adminCredential ?? null,
          endpoints: [...missing, ...existingEndpoints],
          apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
          sessionSecret: parsed.sessionSecret,
        };
      } catch {
        // Fallback to clean store
      }
    }
    const fresh: StoreData = {
      adminCredential: null,
      endpoints: SEED_ENDPOINTS.map((e) => ({ ...e })),
      apiKeys: [],
      sessionSecret: randomHex(32),
    };
    await env.STORE_KV.put(KV_STORE_KEY, JSON.stringify(fresh));
    return fresh;
  }

  if (!memoryFallbackStore) {
    memoryFallbackStore = {
      adminCredential: null,
      endpoints: SEED_ENDPOINTS.map((e) => ({ ...e })),
      apiKeys: [],
      sessionSecret: randomHex(32),
    };
  }
  return memoryFallbackStore;
}

async function saveStore(env: WorkerEnv, store: StoreData): Promise<void> {
  if (env.STORE_KV) {
    await env.STORE_KV.put(KV_STORE_KEY, JSON.stringify(store));
  } else {
    memoryFallbackStore = store;
  }
}

async function getSessionSecret(env: WorkerEnv, store: StoreData): Promise<string> {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) {
    return env.SESSION_SECRET;
  }
  if (!store.sessionSecret) {
    store.sessionSecret = randomHex(32);
    await saveStore(env, store);
  }
  return store.sessionSecret;
}

// =============================================================================
// HTTP Helpers
// =============================================================================
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-api-key, Authorization',
};

function jsonResponse(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function getBearerToken(request: Request): string {
  const auth = request.headers.get('authorization');
  if (!auth || !auth.startsWith('Bearer ')) return '';
  return auth.slice('Bearer '.length).trim();
}

function toPublicEndpoint(ep: AdminEndpoint): PublicEndpoint {
  return {
    id: ep.id,
    name: ep.name,
    slug: ep.slug,
    method: ep.method,
    category: ep.category,
    description: ep.description,
    authRequired: ep.authRequired,
    mode: ep.mode,
    parameters: ep.parameters,
    exampleBody: ep.exampleBody,
    exampleResponse: ep.exampleResponse,
    enabled: ep.enabled,
    totalCalls: ep.totalCalls,
    createdAt: ep.createdAt,
    updatedAt: ep.updatedAt,
  };
}

function toSafeKeyRecord(k: StoredApiKey): ApiKeyRecord {
  return {
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    active: k.active,
    isSandbox: k.isSandbox,
    rateLimitPerMin: k.rateLimitPerMin,
    totalCalls: k.totalCalls,
    allowedEndpointIds: k.allowedEndpointIds,
    expiresAt: k.expiresAt,
    createdAt: k.createdAt,
    lastUsedAt: k.lastUsedAt,
  };
}

function sanitizeSlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-z0-9/-]/g, '-')
    .replace(/\/+/g, '/')
    .replace(/-+/g, '-')
    .replace(/^\/+|\/+$/g, '');
}

function sanitizeParams(raw: unknown): EndpointParam[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: EndpointParam[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const location = obj.location === 'body' || obj.location === 'header' ? obj.location : 'query';
    const type = obj.type === 'number' || obj.type === 'boolean' || obj.type === 'json' ? obj.type : 'string';
    cleaned.push({
      name: name.slice(0, 64),
      location,
      type,
      required: Boolean(obj.required),
      defaultValue: typeof obj.defaultValue === 'string' ? obj.defaultValue.slice(0, 500) : '',
      description: typeof obj.description === 'string' ? obj.description.slice(0, 240) : '',
    });
  }
  return cleaned;
}

function checkRateLimit(keyId: string, limitPerMin: number): { allowed: boolean; remaining: number } {
  if (limitPerMin <= 0) return { allowed: true, remaining: 999999 };
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (rateWindows.get(keyId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= limitPerMin) {
    rateWindows.set(keyId, timestamps);
    return { allowed: false, remaining: 0 };
  }
  timestamps.push(now);
  rateWindows.set(keyId, timestamps);
  return { allowed: true, remaining: Math.max(0, limitPerMin - timestamps.length) };
}

function appendLog(entry: RequestLogEntry): void {
  memoryLogs.unshift(entry);
  if (memoryLogs.length > 250) memoryLogs.length = 250;
}

function interpolateTemplate(
  template: string,
  ctx: { query: Record<string, string>; body: unknown },
): unknown {
  const bodyRecord = typeof ctx.body === 'object' && ctx.body !== null ? (ctx.body as Record<string, unknown>) : {};
  const replaced = template.replace(/\{\{\s*(query|body)\.([a-zA-Z0-9_.-]+)\s*\}\}/g, (_m, source, key) => {
    const rawVal = source === 'query' ? ctx.query[key] : bodyRecord[key];
    if (rawVal === undefined || rawVal === null) return '';
    return String(rawVal).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
  });
  try {
    return JSON.parse(replaced);
  } catch {
    return { raw: replaced };
  }
}

async function readJsonBody(request: Request): Promise<unknown> {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
    return undefined;
  }
  const ct = request.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return undefined;
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

// =============================================================================
// Worker Fetch Handler
// =============================================================================
const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'DELETE']);
const VALID_MODES = new Set<EndpointMode>(['native', 'sandbox_js', 'proxy', 'static_json']);

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return jsonResponse({
        ok: true,
        message: 'RouteGate Cloudflare Worker API is active. Build frontend with npm run build to serve /tester.',
      });
    }

    const store = await loadStore(env);
    const secret = await getSessionSecret(env, store);
    const envPasscode = (env.ADMIN_PASSCODE || '').trim();

    // Health
    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, runtime: 'cloudflare-workers', kvBound: Boolean(env.STORE_KV), timestamp: new Date().toISOString() });
    }

    // Public endpoints
    if (pathname === '/api/public/endpoints' && request.method === 'GET') {
      return jsonResponse({
        endpoints: store.endpoints.filter((ep) => ep.enabled).map(toPublicEndpoint),
      });
    }

    // Public sandbox key
    if (pathname === '/api/public/sandbox-key' && request.method === 'POST') {
      const now = Date.now();
      store.apiKeys = store.apiKeys.filter(
        (k) => !(k.isSandbox && k.expiresAt && new Date(k.expiresAt).getTime() <= now),
      );
      const activeSandbox = store.apiKeys.filter((k) => k.isSandbox && k.active);
      if (activeSandbox.length >= 60) {
        const oldest = activeSandbox[activeSandbox.length - 1];
        store.apiKeys = store.apiKeys.filter((k) => k.id !== oldest.id);
      }
      const body = (await readJsonBody(request)) as { name?: string } | undefined;
      const labelRaw = typeof body?.name === 'string' ? body.name.trim() : '';
      const name = labelRaw ? `Sandbox · ${labelRaw.slice(0, 32)}` : 'Tester Sandbox Key';
      const { rawKey, keyPrefix, keyHash } = await generateRawApiKey(true);
      const record: StoredApiKey = {
        id: `key-${crypto.randomUUID().slice(0, 8)}`,
        name,
        keyPrefix,
        keyHash,
        active: true,
        isSandbox: true,
        rateLimitPerMin: 30,
        totalCalls: 0,
        allowedEndpointIds: [],
        expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
      };
      store.apiKeys.unshift(record);
      await saveStore(env, store);
      return jsonResponse({ rawKey, key: toSafeKeyRecord(record) }, 201);
    }

    // Admin status
    if (pathname === '/api/admin/status' && request.method === 'GET') {
      const token = getBearerToken(request);
      const verified = token ? await verifyAdminToken(secret, token) : null;
      const status: AdminStatus = {
        configured: envPasscode.length > 0 || store.adminCredential !== null,
        envOverride: envPasscode.length > 0,
        authenticated: verified !== null,
      };
      return jsonResponse(status);
    }

    // Admin claim
    if (pathname === '/api/admin/claim' && request.method === 'POST') {
      if (envPasscode.length > 0 || store.adminCredential !== null) {
        return jsonResponse({ error: 'Admin access is already configured.' }, 409);
      }
      const body = (await readJsonBody(request)) as { password?: string } | undefined;
      const password = typeof body?.password === 'string' ? body.password : '';
      if (password.length < 8 || password.length > 128) {
        return jsonResponse({ error: 'Password must be between 8 and 128 characters.' }, 400);
      }
      const { salt, hash } = await hashPassword(password);
      store.adminCredential = { salt, hash, claimedAt: new Date().toISOString() };
      await saveStore(env, store);
      const token = await issueAdminToken(secret, 'admin');
      return jsonResponse({
        token,
        status: { configured: true, envOverride: false, authenticated: true } satisfies AdminStatus,
      }, 201);
    }

    // Admin login
    if (pathname === '/api/admin/login' && request.method === 'POST') {
      const body = (await readJsonBody(request)) as { password?: string } | undefined;
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!password) return jsonResponse({ error: 'Password is required.' }, 400);

      let valid = false;
      if (envPasscode.length > 0) {
        valid = await verifyPasscodeMatch(password, envPasscode);
      } else if (store.adminCredential) {
        valid = await verifyPassword(password, store.adminCredential.salt, store.adminCredential.hash);
      } else {
        return jsonResponse({ error: 'No admin password configured yet. Claim admin access first.' }, 400);
      }
      if (!valid) return jsonResponse({ error: 'Invalid admin password.' }, 401);

      const token = await issueAdminToken(secret, 'admin');
      return jsonResponse({
        token,
        status: { configured: true, envOverride: envPasscode.length > 0, authenticated: true } satisfies AdminStatus,
      });
    }

    // Admin logout
    if (pathname === '/api/admin/logout' && request.method === 'POST') {
      const token = getBearerToken(request);
      if (token) {
        const verified = await verifyAdminToken(secret, token);
        if (verified?.jti) revokedTokens.add(verified.jti);
      }
      return jsonResponse({ ok: true });
    }

    // Protected Admin Routes
    if (pathname.startsWith('/api/admin/')) {
      const token = getBearerToken(request);
      const verified = token ? await verifyAdminToken(secret, token) : null;
      if (!verified) return jsonResponse({ error: 'Admin authentication required.' }, 401);

      if (pathname === '/api/admin/endpoints' && request.method === 'GET') {
        return jsonResponse({ endpoints: store.endpoints });
      }

      if (pathname === '/api/admin/endpoints' && request.method === 'POST') {
        const body = asBodyObj(await readJsonBody(request));
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const slug = sanitizeSlug(body.slug);
        const method = typeof body.method === 'string' ? (body.method.toUpperCase() as HttpMethod) : 'GET';
        const mode = typeof body.mode === 'string' ? (body.mode as EndpointMode) : 'proxy';
        const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'Custom';
        const description = typeof body.description === 'string' ? body.description.trim() : '';

        if (!name || name.length > 80) return jsonResponse({ error: 'Endpoint name is required (max 80 chars).' }, 400);
        if (!slug || !/^[a-z0-9](?:[a-z0-9/-]{0,61}[a-z0-9])?$/.test(slug) || slug.includes('//')) {
          return jsonResponse({ error: 'Invalid slug format.' }, 400);
        }
        if (!VALID_METHODS.has(method)) return jsonResponse({ error: 'Unsupported HTTP method.' }, 400);
        if (!VALID_MODES.has(mode) || mode === 'native') {
          return jsonResponse({ error: 'Mode must be proxy, static_json, or sandbox_js.' }, 400);
        }
        if (store.endpoints.some((ep) => ep.slug === slug && ep.method === method)) {
          return jsonResponse({ error: `An endpoint for ${method} /api/v1/${slug} already exists.` }, 409);
        }
        const upstreamUrl = typeof body.upstreamUrl === 'string' ? body.upstreamUrl.trim() : '';
        if (mode === 'proxy') {
          try {
            validateSafeOutboundUrl(upstreamUrl);
          } catch (err) {
            return jsonResponse({ error: err instanceof Error ? err.message : 'Invalid upstream URL.' }, 400);
          }
        }
        const nowIso = new Date().toISOString();
        const newEndpoint: AdminEndpoint = {
          id: `ep-${crypto.randomUUID().slice(0, 8)}`,
          name,
          slug,
          method,
          category: category.slice(0, 40),
          description: description.slice(0, 300),
          authRequired: body.authRequired !== false,
          mode,
          sourceCode: typeof body.sourceCode === 'string' ? body.sourceCode : undefined,
          upstreamUrl: mode === 'proxy' ? upstreamUrl : undefined,
          staticPayload: typeof body.staticPayload === 'string' ? body.staticPayload : undefined,
          parameters: sanitizeParams(body.parameters),
          exampleBody: typeof body.exampleBody === 'string' ? body.exampleBody : undefined,
          exampleResponse: typeof body.exampleResponse === 'string' ? body.exampleResponse : undefined,
          enabled: body.enabled !== false,
          totalCalls: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.endpoints.unshift(newEndpoint);
        await saveStore(env, store);
        return jsonResponse({ endpoint: newEndpoint }, 201);
      }

      if (pathname.startsWith('/api/admin/endpoints/')) {
        const id = pathname.slice('/api/admin/endpoints/'.length);
        const idx = store.endpoints.findIndex((ep) => ep.id === id);
        if (idx === -1) return jsonResponse({ error: 'Endpoint not found.' }, 404);
        if (request.method === 'DELETE') {
          store.endpoints.splice(idx, 1);
          await saveStore(env, store);
          return jsonResponse({ ok: true });
        }
        if (request.method === 'PUT') {
          const target = store.endpoints[idx];
          const body = asBodyObj(await readJsonBody(request));
          if (typeof body.name === 'string' && body.name.trim()) target.name = body.name.trim().slice(0, 80);
          if (typeof body.category === 'string' && body.category.trim()) target.category = body.category.trim().slice(0, 40);
          if (typeof body.description === 'string') target.description = body.description.trim().slice(0, 300);
          if (typeof body.authRequired === 'boolean') target.authRequired = body.authRequired;
          if (typeof body.enabled === 'boolean') target.enabled = body.enabled;
          if (Array.isArray(body.parameters)) target.parameters = sanitizeParams(body.parameters);
          if (typeof body.exampleBody === 'string') target.exampleBody = body.exampleBody;
          if (typeof body.exampleResponse === 'string') target.exampleResponse = body.exampleResponse;
          if (target.mode !== 'native') {
            if (typeof body.slug === 'string') {
              const nextSlug = sanitizeSlug(body.slug);
              if (!nextSlug || !/^[a-z0-9](?:[a-z0-9/-]{0,61}[a-z0-9])?$/.test(nextSlug) || nextSlug.includes('//')) {
                return jsonResponse({ error: 'Invalid slug format.' }, 400);
              }
              target.slug = nextSlug;
            }
            if (typeof body.method === 'string') {
              const nextMethod = body.method.toUpperCase() as HttpMethod;
              if (!VALID_METHODS.has(nextMethod)) return jsonResponse({ error: 'Unsupported HTTP method.' }, 400);
              target.method = nextMethod;
            }
            if (typeof body.mode === 'string' && VALID_MODES.has(body.mode as EndpointMode) && body.mode !== 'native') {
              target.mode = body.mode as EndpointMode;
            }
            if (typeof body.sourceCode === 'string') target.sourceCode = body.sourceCode;
            if (typeof body.staticPayload === 'string') target.staticPayload = body.staticPayload;
            if (typeof body.upstreamUrl === 'string') {
              const nextUrl = body.upstreamUrl.trim();
              if (target.mode === 'proxy') {
                try {
                  validateSafeOutboundUrl(nextUrl);
                } catch (err) {
                  return jsonResponse({ error: err instanceof Error ? err.message : 'Invalid upstream URL.' }, 400);
                }
              }
              target.upstreamUrl = nextUrl;
            }
          }
          target.updatedAt = new Date().toISOString();
          await saveStore(env, store);
          return jsonResponse({ endpoint: target });
        }
      }

      if (pathname === '/api/admin/keys' && request.method === 'GET') {
        return jsonResponse({ keys: store.apiKeys.map(toSafeKeyRecord) });
      }

      if (pathname === '/api/admin/keys' && request.method === 'POST') {
        const body = asBodyObj(await readJsonBody(request));
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 64) return jsonResponse({ error: 'Key name is required (max 64 chars).' }, 400);
        const rateLimitRaw = Number(body.rateLimitPerMin ?? 60);
        const rateLimitPerMin = Number.isFinite(rateLimitRaw) ? Math.min(Math.max(0, Math.floor(rateLimitRaw)), 10000) : 60;
        const allowedEndpointIds = Array.isArray(body.allowedEndpointIds)
          ? body.allowedEndpointIds.filter((id): id is string => typeof id === 'string')
          : [];
        let expiresAt: string | null = null;
        if (typeof body.expiresInDays === 'number' && body.expiresInDays > 0) {
          expiresAt = new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
        }
        const { rawKey, keyPrefix, keyHash } = await generateRawApiKey(false);
        const newKey: StoredApiKey = {
          id: `key-${crypto.randomUUID().slice(0, 8)}`,
          name,
          keyPrefix,
          keyHash,
          active: true,
          isSandbox: false,
          rateLimitPerMin,
          totalCalls: 0,
          allowedEndpointIds,
          expiresAt,
          createdAt: new Date().toISOString(),
          lastUsedAt: null,
        };
        store.apiKeys.unshift(newKey);
        await saveStore(env, store);
        return jsonResponse({ rawKey, key: toSafeKeyRecord(newKey) }, 201);
      }

      if (pathname.startsWith('/api/admin/keys/')) {
        const id = pathname.slice('/api/admin/keys/'.length);
        const idx = store.apiKeys.findIndex((k) => k.id === id);
        if (idx === -1) return jsonResponse({ error: 'API key not found.' }, 404);
        if (request.method === 'DELETE') {
          store.apiKeys.splice(idx, 1);
          await saveStore(env, store);
          return jsonResponse({ ok: true });
        }
        if (request.method === 'PATCH') {
          const keyRecord = store.apiKeys[idx];
          const body = asBodyObj(await readJsonBody(request));
          if (typeof body.active === 'boolean') keyRecord.active = body.active;
          if (typeof body.name === 'string' && body.name.trim()) keyRecord.name = body.name.trim().slice(0, 64);
          if (typeof body.rateLimitPerMin === 'number' && Number.isFinite(body.rateLimitPerMin)) {
            keyRecord.rateLimitPerMin = Math.min(Math.max(0, Math.floor(body.rateLimitPerMin)), 10000);
          }
          if (Array.isArray(body.allowedEndpointIds)) {
            keyRecord.allowedEndpointIds = body.allowedEndpointIds.filter((v): v is string => typeof v === 'string');
          }
          await saveStore(env, store);
          return jsonResponse({ key: toSafeKeyRecord(keyRecord) });
        }
      }

      if (pathname === '/api/admin/logs') {
        if (request.method === 'GET') return jsonResponse({ logs: memoryLogs });
        if (request.method === 'DELETE') {
          memoryLogs.length = 0;
          return jsonResponse({ ok: true });
        }
      }
    }

    // Live Gateway Routes (/api/v1/*)
    if (pathname.startsWith('/api/v1/')) {
      const startedAt = Date.now();
      const slug = sanitizeSlug(pathname.slice('/api/v1/'.length));
      const method = request.method.toUpperCase() as HttpMethod;

      const slugMatches = store.endpoints.filter((ep) => ep.slug === slug && ep.enabled);
      if (!slugMatches.length) {
        return jsonResponse({ error: `Endpoint /api/v1/${slug} not found or disabled.` }, 404);
      }

      const endpoint =
        slugMatches.find((ep) => ep.method === method) ??
        (method === 'POST'
          ? slugMatches.find((ep) => ep.mode === 'native' && ['search', 'suggest', 'filter'].includes(ep.slug))
          : undefined);
      if (!endpoint) {
        return jsonResponse(
          { error: `Method ${method} not allowed for /api/v1/${slug}. Expected ${slugMatches.map((e) => e.method).join(', ')}.` },
          405,
        );
      }

      const extraHeaders: Record<string, string> = {};
      let matchedKey: StoredApiKey | null = null;
      if (endpoint.authRequired) {
        const headerKey = request.headers.get('x-api-key')?.trim() || '';
        const queryKey = (
          url.searchParams.get('apikey') ??
          url.searchParams.get('apiKey') ??
          url.searchParams.get('api_key') ??
          ''
        ).trim();
        const bearerRaw = getBearerToken(request);
        const bearerKey = bearerRaw.startsWith('rg_') ? bearerRaw : '';
        const rawKey = headerKey || queryKey || bearerKey;

        if (!rawKey) {
          appendLog({
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            endpointSlug: endpoint.slug,
            method,
            statusCode: 401,
            durationMs: Math.max(1, Date.now() - startedAt),
            keyName: 'Missing Key',
            keyId: null,
          });
          return jsonResponse({ error: 'API key required. Pass x-api-key header or ?apiKey= query parameter.' }, 401);
        }

        const providedHash = await digestHex('SHA-256', rawKey);
        matchedKey = store.apiKeys.find((k) => k.keyHash === providedHash) || null;
        if (!matchedKey) {
          appendLog({
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            endpointSlug: endpoint.slug,
            method,
            statusCode: 401,
            durationMs: Math.max(1, Date.now() - startedAt),
            keyName: 'Invalid Key',
            keyId: null,
          });
          return jsonResponse({ error: 'Invalid API key.' }, 401);
        }

        if (!matchedKey.active) return jsonResponse({ error: 'This API key has been disabled.' }, 403);
        if (matchedKey.expiresAt && new Date(matchedKey.expiresAt).getTime() <= Date.now()) {
          return jsonResponse({ error: 'This API key has expired.' }, 403);
        }
        if (matchedKey.allowedEndpointIds.length > 0 && !matchedKey.allowedEndpointIds.includes(endpoint.id)) {
          return jsonResponse({ error: 'This API key is not authorized for the requested endpoint.' }, 403);
        }

        const rateStatus = checkRateLimit(matchedKey.id, matchedKey.rateLimitPerMin);
        extraHeaders['X-RateLimit-Limit'] = String(matchedKey.rateLimitPerMin);
        extraHeaders['X-RateLimit-Remaining'] = String(rateStatus.remaining);
        if (!rateStatus.allowed) {
          appendLog({
            id: `log-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            endpointSlug: endpoint.slug,
            method,
            statusCode: 429,
            durationMs: Math.max(1, Date.now() - startedAt),
            keyName: matchedKey.name,
            keyId: matchedKey.id,
          });
          return jsonResponse({ error: `Rate limit exceeded (${matchedKey.rateLimitPerMin} requests/min).` }, 429, extraHeaders);
        }
      }

      const flatQuery: Record<string, string> = {};
      url.searchParams.forEach((v, k) => {
        if (!(k in flatQuery)) flatQuery[k] = v;
      });
      const body = await readJsonBody(request);

      try {
        let result: { status: number; data: unknown };
        if (endpoint.mode === 'native') {
          result = await runNativeHandler(endpoint.nativeHandlerId || '', { method, query: flatQuery, body });
        } else if (endpoint.mode === 'proxy') {
          if (!endpoint.upstreamUrl) {
            result = { status: 500, data: { error: 'Upstream proxy URL is missing.' } };
          } else {
            const target = validateSafeOutboundUrl(endpoint.upstreamUrl);
            for (const [k, v] of Object.entries(flatQuery)) {
              if (!['apikey', 'apiKey', 'api_key'].includes(k)) target.searchParams.set(k, v);
            }
            const hasBody = method !== 'GET' && method !== 'DELETE' && body !== undefined;
            const upstreamRes = await fetch(target.toString(), {
              method,
              headers: {
                accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
                ...(hasBody ? { 'content-type': 'application/json' } : {}),
              },
              body: hasBody ? JSON.stringify(body) : undefined,
            });
            const rawText = await upstreamRes.text();
            try {
              result = { status: upstreamRes.status, data: JSON.parse(rawText) };
            } catch {
              result = { status: upstreamRes.status, data: { raw: rawText } };
            }
          }
        } else if (endpoint.mode === 'static_json') {
          result = { status: 200, data: interpolateTemplate(endpoint.staticPayload || '{"ok":true}', { query: flatQuery, body }) };
        } else {
          result = {
            status: 501,
            data: { error: 'Custom JS sandbox endpoints require the Node.js runtime; use Upstream Proxy or Template JSON on Cloudflare Workers.' },
          };
        }

        const durationMs = Math.max(1, Date.now() - startedAt);
        extraHeaders['X-Response-Time-Ms'] = String(durationMs);
        appendLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          endpointSlug: endpoint.slug,
          method,
          statusCode: result.status,
          durationMs,
          keyName: matchedKey ? matchedKey.name : 'Public Access',
          keyId: matchedKey ? matchedKey.id : null,
        });
        return jsonResponse(result.data, result.status, extraHeaders);
      } catch (err) {
        const durationMs = Math.max(1, Date.now() - startedAt);
        appendLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          endpointSlug: endpoint.slug,
          method,
          statusCode: 500,
          durationMs,
          keyName: matchedKey ? matchedKey.name : 'Public Access',
          keyId: matchedKey ? matchedKey.id : null,
        });
        return jsonResponse(
          { error: 'Endpoint execution failed.', message: err instanceof Error ? err.message : 'Unexpected error' },
          500,
          extraHeaders,
        );
      }
    }

    return jsonResponse({ error: 'API route not found.' }, 404);
  },
};
