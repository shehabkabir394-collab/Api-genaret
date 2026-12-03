import crypto from 'node:crypto';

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

export const NATIVE_HANDLERS: Record<string, NativeHandlerFn> = {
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
