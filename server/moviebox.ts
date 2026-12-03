import crypto from 'node:crypto';

export const MOVIEBOX_HOSTS = {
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

export function generateClientToken(): string {
  const ts = Math.floor(Date.now() / 1000);
  const reversed = String(ts).split('').reverse().join('');
  const md5 = crypto.createHash('md5').update(reversed).digest('hex');
  return `${ts},${md5}`;
}

export function buildMovieBoxHeaders(options?: {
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
    // Ignore malformed x-user header
  }
}

async function ensureGuestToken(forceRefresh = false, lang = 'en'): Promise<string> {
  if (!forceRefresh && cachedGuestToken && Date.now() - cachedTokenFetchedAt < TOKEN_TTL_MS) {
    return cachedGuestToken;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${MOVIEBOX_HOSTS.primaryApi}/wefeed-h5api-bff/tab/get-bottom-tab-list`, {
      method: 'GET',
      headers: buildMovieBoxHeaders({ lang }),
      signal: controller.signal,
    });
    captureTokenFromResponse(res);

    if (!cachedGuestToken) {
      const homeRes = await fetch(`${MOVIEBOX_HOSTS.primaryApi}/wefeed-h5api-bff/home?host=movie-box.co`, {
        method: 'GET',
        headers: buildMovieBoxHeaders({ lang }),
        signal: controller.signal,
      });
      captureTokenFromResponse(homeRes);
    }
  } finally {
    clearTimeout(timer);
  }

  return cachedGuestToken;
}

export interface MovieBoxCallOptions {
  baseUrl?: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  lang?: string;
  referer?: string;
  requireGuestToken?: boolean;
}

export interface MovieBoxCallResult {
  status: number;
  data: unknown;
}

export async function callMovieBoxApi(
  endpointPath: string,
  options: MovieBoxCallOptions = {},
): Promise<MovieBoxCallResult> {
  const baseUrl = options.baseUrl || MOVIEBOX_HOSTS.primaryApi;
  const method = options.method || 'GET';
  const lang = options.lang || 'en';
  const url = `${baseUrl}${endpointPath}`;

  if (options.requireGuestToken) {
    await ensureGuestToken(false, lang);
  }

  const execute = async (bearerToken?: string): Promise<{ httpStatus: number; json: unknown }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const headers = buildMovieBoxHeaders({
        lang,
        referer: options.referer,
        bearerToken,
      });

      const res = await fetch(url, {
        method,
        headers,
        body: method === 'POST' && options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      captureTokenFromResponse(res);
      const text = await res.text();
      try {
        return { httpStatus: res.status, json: JSON.parse(text) };
      } catch {
        return { httpStatus: res.status, json: { raw: text } };
      }
    } finally {
      clearTimeout(timer);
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

  const status = attempt.httpStatus >= 200 && attempt.httpStatus <= 599 ? attempt.httpStatus : 200;
  return {
    status,
    data: attempt.json,
  };
}

export interface ResolvedSubject {
  subjectId: string;
  detailPath: string;
  title: string;
  subjectType?: number;
}

export async function resolveSubjectByTitle(
  title: string,
  lang = 'en',
  subjectType = 0,
): Promise<ResolvedSubject | null> {
  const res = await callMovieBoxApi('/wefeed-h5api-bff/subject/search', {
    method: 'POST',
    lang,
    requireGuestToken: true,
    body: {
      keyword: title,
      page: 1,
      perPage: 5,
      subjectType,
    },
  });

  const payload = res.data as {
    code?: number;
    data?: {
      items?: Array<{
        subjectId?: string;
        detailPath?: string;
        title?: string;
        subjectType?: number;
      }>;
    };
  };

  const first = payload?.data?.items?.[0];
  if (!first?.subjectId) {
    return null;
  }

  return {
    subjectId: String(first.subjectId),
    detailPath: String(first.detailPath || ''),
    title: String(first.title || title),
    subjectType: first.subjectType,
  };
}
