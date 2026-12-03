import crypto from 'node:crypto';
import {
  MOVIEBOX_HOSTS,
  callMovieBoxApi,
  resolveSubjectByTitle,
} from './moviebox.ts';

export interface NativeHandlerInput {
  method: string;
  query: Record<string, string>;
  body: unknown;
}

export interface NativeHandlerResult {
  status: number;
  data: unknown;
}

export type NativeHandlerFn = (input: NativeHandlerInput) => Promise<NativeHandlerResult> | NativeHandlerResult;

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
    if (typeof query[key] === 'string' && query[key].trim() !== '') {
      return query[key].trim();
    }
    const bVal = body[key];
    if (typeof bVal === 'string' && bVal.trim() !== '') {
      return bVal.trim();
    }
    if (typeof bVal === 'number' && Number.isFinite(bVal)) {
      return String(bVal);
    }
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

export const NATIVE_HANDLERS: Record<string, NativeHandlerFn> = {
  // =========================================================================
  // MovieBox Direct Upstream APIs (19 Main Endpoints + Status)
  // =========================================================================

  'mb-home': async ({ query }) => {
    const host = query.host?.trim() || 'movie-box.co';
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi(`/wefeed-h5api-bff/home?host=${encodeURIComponent(host)}`, {
      method: 'GET',
      lang,
    });
  },

  'mb-search': async ({ query, body }) => {
    const bodyObj = asBodyObj(body);
    const keyword = pickStr(query, bodyObj, ['q', 'keyword']);
    if (!keyword) {
      return {
        status: 400,
        data: { error: 'Missing required parameter: q (or keyword)' },
      };
    }
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);
    const subjectType = pickInt(query, bodyObj, ['subjectType', 'type'], 0, 0, 20);
    const lang = pickStr(query, bodyObj, ['lang'], 'en');

    return await callMovieBoxApi('/wefeed-h5api-bff/subject/search', {
      method: 'POST',
      lang,
      requireGuestToken: true,
      body: {
        keyword,
        page,
        perPage,
        subjectType,
      },
    });
  },

  'mb-suggest': async ({ query, body }) => {
    const bodyObj = asBodyObj(body);
    const keyword = pickStr(query, bodyObj, ['q', 'keyword']);
    if (!keyword) {
      return {
        status: 400,
        data: { error: 'Missing required parameter: q (or keyword)' },
      };
    }
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 10, 1, 50);
    const lang = pickStr(query, bodyObj, ['lang'], 'en');

    return await callMovieBoxApi('/wefeed-h5api-bff/subject/search-suggest', {
      method: 'POST',
      lang,
      body: {
        keyword,
        perPage,
      },
    });
  },

  'mb-hot-search': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi('/wefeed-h5api-bff/subject/everyone-search', {
      method: 'GET',
      lang,
    });
  },

  'mb-trending': async ({ query }) => {
    const bodyObj = asBodyObj(undefined);
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 28, 1, 100);
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi(
      `/wefeed-h5api-bff/subject/trending?page=${page}&perPage=${perPage}`,
      { method: 'GET', lang },
    );
  },

  'mb-ranking': async ({ query }) => {
    const bodyObj = asBodyObj(undefined);
    const id = query.id?.trim() || '872031290915189720';
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 20, 1, 100);
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi(
      `/wefeed-h5api-bff/ranking-list/content?id=${encodeURIComponent(id)}&page=${page}&perPage=${perPage}`,
      { method: 'GET', lang },
    );
  },

  'mb-filter': async ({ query, body }) => {
    const bodyObj = asBodyObj(body);
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);
    const catRaw = pickStr(query, bodyObj, ['channelId', 'cat'], '1');
    const channelId = mapCategoryToChannelId(catRaw);
    const genre = pickStr(query, bodyObj, ['genre'], '');
    const country = pickStr(query, bodyObj, ['country'], '');
    const year = pickStr(query, bodyObj, ['year'], '');
    const sort = pickStr(query, bodyObj, ['sort'], 'ForYou');
    const lang = pickStr(query, bodyObj, ['lang'], 'en');

    const payload: Record<string, unknown> = {
      page,
      perPage,
      channelId,
      sort,
    };
    if (genre) payload.genre = genre;
    if (country) payload.country = country;
    if (year) payload.year = year;

    return await callMovieBoxApi('/wefeed-h5api-bff/subject/filter', {
      method: 'POST',
      lang,
      body: payload,
    });
  },

  'mb-filter-options': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi('/wefeed-h5api-bff/filter', {
      method: 'GET',
      lang,
    });
  },

  'mb-platform': async ({ query }) => {
    const bodyObj = asBodyObj(undefined);
    const platform = query.platform?.trim() || 'Netflix';
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    // Upstream MovieBox rejects perPage > 6 with HTTP 400
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 6, 1, 6);
    const lang = query.lang?.trim() || 'en';

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/platform/play-list?page=${page}&perPage=${perPage}&platform=${encodeURIComponent(platform)}`,
      { method: 'GET', lang },
    );
  },

  'mb-details': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
    let detailPath = query.detailPath?.trim() || query.slug?.trim() || '';
    const title = query.title?.trim() || query.q?.trim() || '';

    if (!subjectId && title) {
      const resolved = await resolveSubjectByTitle(title, lang);
      if (!resolved) {
        return { status: 404, data: { error: `No title found matching "${title}".` } };
      }
      subjectId = resolved.subjectId;
      detailPath = resolved.detailPath;
    }

    if (!subjectId) {
      return {
        status: 400,
        data: { error: 'Provide either ?title= or ?subjectId= (with optional ?detailPath=).' },
      };
    }

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/detail?detailPath=${encodeURIComponent(detailPath)}&subjectId=${encodeURIComponent(subjectId)}`,
      { method: 'GET', lang },
    );
  },

  'mb-stream': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
    let detailPath = query.detailPath?.trim() || query.slug?.trim() || '';
    const title = query.title?.trim() || query.q?.trim() || '';

    if (!subjectId && title) {
      const resolved = await resolveSubjectByTitle(title, lang);
      if (!resolved) {
        return { status: 404, data: { error: `No title found matching "${title}".` } };
      }
      subjectId = resolved.subjectId;
      detailPath = resolved.detailPath;
    }

    if (!subjectId) {
      return {
        status: 400,
        data: { error: 'Provide either ?title= or ?subjectId= & ?detailPath=.' },
      };
    }

    const se = pickInt(query, bodyObj, ['se', 'season'], 0, 0, 200);
    const ep = pickInt(query, bodyObj, ['ep', 'episode'], 0, 0, 2000);
    const streamSignType = pickInt(query, bodyObj, ['streamSignType'], 1, 0, 10);
    const referer = detailPath
      ? `${MOVIEBOX_HOSTS.classicWeb}/movies/${detailPath}?id=${subjectId}`
      : `${MOVIEBOX_HOSTS.classicWeb}/`;

    const result = await callMovieBoxApi(
      `/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}&streamSignType=${streamSignType}`,
      {
        method: 'GET',
        lang,
        referer,
      },
    );

    if (typeof result.data === 'object' && result.data !== null) {
      return {
        status: result.status,
        data: {
          ...(result.data as Record<string, unknown>),
          subjectId,
          detailPath,
          playbackHeaders: {
            Referer: `${MOVIEBOX_HOSTS.classicWeb}/`,
          },
        },
      };
    }
    return result;
  },

  'mb-captions': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    let subjectId = query.subjectId?.trim() || '';
    let streamId = query.streamId?.trim() || query.id?.trim() || '';
    let detailPath = query.detailPath?.trim() || '';
    const format = query.format?.trim() || 'MP4';
    const title = query.title?.trim() || query.q?.trim() || '';

    if ((!subjectId || !streamId) && title) {
      const resolved = await resolveSubjectByTitle(title, lang);
      if (!resolved) {
        return { status: 404, data: { error: `No title found matching "${title}".` } };
      }
      subjectId = resolved.subjectId;
      detailPath = resolved.detailPath;

      const se = pickInt(query, bodyObj, ['se', 'season'], 0, 0, 200);
      const ep = pickInt(query, bodyObj, ['ep', 'episode'], 0, 0, 2000);
      const playRes = await callMovieBoxApi(
        `/wefeed-h5api-bff/subject/play?subjectId=${encodeURIComponent(subjectId)}&se=${se}&ep=${ep}&detailPath=${encodeURIComponent(detailPath)}&streamSignType=1`,
        {
          method: 'GET',
          lang,
          referer: `${MOVIEBOX_HOSTS.classicWeb}/movies/${detailPath}?id=${subjectId}`,
        },
      );
      const playData = playRes.data as { data?: { streams?: Array<{ id?: string }> } };
      streamId = String(playData?.data?.streams?.[0]?.id || '');
    }

    if (!subjectId || !streamId) {
      return {
        status: 400,
        data: { error: 'Provide ?subjectId= & ?streamId= (or ?title= to auto-resolve).' },
      };
    }

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/subject/caption?format=${encodeURIComponent(format)}&id=${encodeURIComponent(streamId)}&subjectId=${encodeURIComponent(subjectId)}&detailPath=${encodeURIComponent(detailPath)}`,
      { method: 'GET', lang },
    );
  },

  'mb-related': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
    const title = query.title?.trim() || query.q?.trim() || '';

    if (!subjectId && title) {
      const resolved = await resolveSubjectByTitle(title, lang);
      if (!resolved) {
        return { status: 404, data: { error: `No title found matching "${title}".` } };
      }
      subjectId = resolved.subjectId;
    }

    if (!subjectId) {
      return { status: 400, data: { error: 'Provide ?subjectId= or ?title=.' } };
    }

    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 18, 1, 100);

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/subject/detail-rec?subjectId=${encodeURIComponent(subjectId)}&page=${page}&perPage=${perPage}`,
      { method: 'GET', lang },
    );
  },

  'mb-comments': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    let subjectId = query.subjectId?.trim() || query.id?.trim() || '';
    const title = query.title?.trim() || query.q?.trim() || '';

    if (!subjectId && title) {
      const resolved = await resolveSubjectByTitle(title, lang);
      if (!resolved) {
        return { status: 404, data: { error: `No title found matching "${title}".` } };
      }
      subjectId = resolved.subjectId;
    }

    if (!subjectId) {
      return { status: 400, data: { error: 'Provide ?subjectId= or ?title=.' } };
    }

    const page = pickInt(query, bodyObj, ['page'], 0, 0, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 20, 1, 100);

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/post/list/subject?id=${encodeURIComponent(subjectId)}&page=${page}&perPage=${perPage}`,
      { method: 'GET', lang },
    );
  },

  'mb-staff': async ({ query }) => {
    const staffId = query.staffId?.trim() || query.id?.trim() || '';
    if (!staffId) {
      return { status: 400, data: { error: 'Missing required parameter: staffId' } };
    }
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);
    const type = (query.type || 'both').toLowerCase();

    if (type === 'list') {
      return await callMovieBoxApi(
        `/wefeed-h5api-bff/staff/subject-list?perPage=${perPage}&page=${page}&staffId=${encodeURIComponent(staffId)}`,
        { method: 'GET', lang },
      );
    }

    if (type === 'info') {
      return await callMovieBoxApi(
        `/wefeed-h5api-bff/staff/staff-related?staffId=${encodeURIComponent(staffId)}`,
        { method: 'GET', lang },
      );
    }

    const [listRes, infoRes] = await Promise.all([
      callMovieBoxApi(
        `/wefeed-h5api-bff/staff/subject-list?perPage=${perPage}&page=${page}&staffId=${encodeURIComponent(staffId)}`,
        { method: 'GET', lang },
      ),
      callMovieBoxApi(
        `/wefeed-h5api-bff/staff/staff-related?staffId=${encodeURIComponent(staffId)}`,
        { method: 'GET', lang },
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
  },

  'mb-upcoming': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    const bodyObj = asBodyObj(undefined);
    const page = pickInt(query, bodyObj, ['page'], 1, 1, 500);
    const perPage = pickInt(query, bodyObj, ['perPage', 'limit'], 24, 1, 100);

    return await callMovieBoxApi(
      `/wefeed-h5api-bff/upcoming-subject-list?page=${page}&perPage=${perPage}`,
      { method: 'GET', lang },
    );
  },

  'mb-bottom-tabs': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi('/wefeed-h5api-bff/tab/get-bottom-tab-list', {
      method: 'GET',
      lang,
    });
  },

  'mb-sports-matches': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi('/wefeed-h5api-bff/live/match-list-v5', {
      baseUrl: MOVIEBOX_HOSTS.sportsApi,
      method: 'GET',
      lang,
    });
  },

  'mb-sports-leagues': async ({ query }) => {
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi('/wefeed-h5api-bff/live/league-tab', {
      baseUrl: MOVIEBOX_HOSTS.sportsApi,
      method: 'GET',
      lang,
    });
  },

  'mb-app-info': async ({ query }) => {
    const appName = query.appName?.trim() || 'moviebox';
    const lang = query.lang?.trim() || 'en';
    return await callMovieBoxApi(
      `/wefeed-h5api-bff/app/get-latest-app-pkgs?appName=${encodeURIComponent(appName)}`,
      { method: 'GET', lang },
    );
  },

  'mb-status': () => {
    return {
      status: 200,
      data: {
        ok: true,
        service: 'RouteGate MovieBox API Gateway',
        timestamp: new Date().toISOString(),
        upstreams: MOVIEBOX_HOSTS,
      },
    };
  },

  // =========================================================================
  // Built-in Utility Handlers
  // =========================================================================

  'text-analyze': ({ query, body }) => {
    const bodyObj = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    const rawText = typeof query.text === 'string'
      ? query.text
      : typeof bodyObj.text === 'string'
        ? bodyObj.text
        : '';

    const trimmed = rawText.trim();
    if (!trimmed) {
      return {
        status: 400,
        data: { error: 'Missing required parameter: text' },
      };
    }

    const words = trimmed.split(/\s+/).filter(Boolean);
    const sentences = trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 0);
    const slug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 64);

    const freq: Record<string, number> = {};
    for (const w of words) {
      const clean = w.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (clean.length >= 3) {
        freq[clean] = (freq[clean] || 0) + 1;
      }
    }
    const topKeywords = Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word, count]) => ({ word, count }));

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
  },

  'uuid-batch': ({ query }) => {
    const rawCount = Number(query.count ?? '5');
    const count = Number.isFinite(rawCount) ? Math.min(Math.max(1, Math.floor(rawCount)), 50) : 5;
    const format = query.format === 'hex' ? 'hex' : 'uuid';

    const items = Array.from({ length: count }, () =>
      format === 'hex' ? crypto.randomBytes(16).toString('hex') : crypto.randomUUID(),
    );

    return {
      status: 200,
      data: {
        count: items.length,
        format,
        generatedAt: new Date().toISOString(),
        items,
      },
    };
  },

  'json-validate': ({ body }) => {
    const payload = typeof body === 'object' && body !== null ? body : null;
    if (!payload) {
      return {
        status: 400,
        data: { valid: false, error: 'Request body must be a valid JSON object or array.' },
      };
    }

    const stats = { keys: 0, maxDepth: 0 };
    function walk(node: unknown, depth: number) {
      if (depth > stats.maxDepth) stats.maxDepth = depth;
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
      } else if (node !== null && typeof node === 'object') {
        const entries = Object.entries(node as Record<string, unknown>);
        stats.keys += entries.length;
        for (const [, val] of entries) walk(val, depth + 1);
      }
    }
    walk(payload, 1);

    const serialized = JSON.stringify(payload);
    return {
      status: 200,
      data: {
        valid: true,
        byteLength: Buffer.byteLength(serialized, 'utf8'),
        totalKeys: stats.keys,
        maxDepth: stats.maxDepth,
        minified: serialized,
      },
    };
  },

  'hash-digest': ({ query }) => {
    const input = typeof query.input === 'string' ? query.input : '';
    const algo = (query.algorithm || 'sha256').toLowerCase();
    const allowed = new Set(['sha256', 'sha512', 'sha1', 'md5']);

    if (!input) {
      return {
        status: 400,
        data: { error: 'Missing required query parameter: input' },
      };
    }
    if (!allowed.has(algo)) {
      return {
        status: 400,
        data: { error: 'Unsupported algorithm. Use sha256, sha512, sha1, or md5.' },
      };
    }

    const digest = crypto.createHash(algo).update(input, 'utf8').digest('hex');
    return {
      status: 200,
      data: {
        algorithm: algo,
        inputLength: input.length,
        digest,
      },
    };
  },

  'timestamp-convert': ({ query }) => {
    const rawValue = query.value?.trim();
    let date: Date;

    if (!rawValue) {
      date = new Date();
    } else if (/^\d{10}$/.test(rawValue)) {
      date = new Date(Number(rawValue) * 1000);
    } else if (/^\d{13}$/.test(rawValue)) {
      date = new Date(Number(rawValue));
    } else {
      date = new Date(rawValue);
    }

    if (Number.isNaN(date.getTime())) {
      return {
        status: 400,
        data: { error: 'Unrecognized timestamp or ISO date string.' },
      };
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
  },
};
