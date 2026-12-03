import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AdminEndpoint, ApiKeyRecord, RequestLogEntry } from '../src/types/api.ts';

export interface StoredAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface StoredApiKey extends ApiKeyRecord {
  keyHash: string;
}

export interface StoreData {
  adminCredential: StoredAdminCredential | null;
  endpoints: AdminEndpoint[];
  apiKeys: StoredApiKey[];
  logs: RequestLogEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const SEED_ENDPOINTS: AdminEndpoint[] = [
  {
    id: 'ep-text-analyze',
    name: 'Text Analyzer & Slugify',
    slug: 'text-analyze',
    method: 'GET',
    category: 'Text & NLP',
    description: 'Calculates word count, character totals, reading time, URL slug, and top keywords.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'text-analyze',
    sourceCode: `// Built-in native handler: text-analyze
async function handler(req) {
  const text = req.query.text || '';
  const words = text.trim().split(/\\s+/).filter(Boolean);
  return {
    wordCount: words.length,
    characters: text.length,
    estimatedReadSeconds: Math.max(1, Math.round((words.length / 200) * 60))
  };
}`,
    parameters: [
      {
        name: 'text',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'RouteGate powers fast developer API endpoints with built-in key authentication.',
        description: 'Input text string to analyze.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        characters: 78,
        charactersNoSpaces: 68,
        wordCount: 11,
        sentenceCount: 1,
        estimatedReadSeconds: 3,
        slug: 'routegate-powers-fast-developer-api-endpoints-with-built-in-key',
        topKeywords: [{ word: 'routegate', count: 1 }],
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'ep-uuid-batch',
    name: 'UUID & Token Batch Generator',
    slug: 'uuid-batch',
    method: 'GET',
    category: 'Security & Crypto',
    description: 'Generates up to 50 cryptographically secure UUID v4 identifiers or 32-char hex tokens.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'uuid-batch',
    sourceCode: `// Built-in native handler: uuid-batch
async function handler(req, helpers) {
  const count = Math.min(Number(req.query.count || 5), 50);
  return {
    count,
    items: Array.from({ length: count }, () => helpers.uuid())
  };
}`,
    parameters: [
      {
        name: 'count',
        location: 'query',
        type: 'number',
        required: false,
        defaultValue: '5',
        description: 'Number of identifiers to generate (1 to 50).',
      },
      {
        name: 'format',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'uuid',
        description: 'Output format: uuid or hex.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        count: 2,
        format: 'uuid',
        generatedAt: '2026-12-03T10:00:00.000Z',
        items: ['550e8400-e29b-41d4-a716-446655440000', '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'],
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:05:00.000Z',
    updatedAt: '2026-12-01T09:05:00.000Z',
  },
  {
    id: 'ep-json-validate',
    name: 'JSON Inspector & Minifier',
    slug: 'json-validate',
    method: 'POST',
    category: 'Developer Tools',
    description: 'Validates JSON payloads, computes key counts and nesting depth, and returns minified output.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'json-validate',
    sourceCode: `// Built-in native handler: json-validate
async function handler(req) {
  const serialized = JSON.stringify(req.body);
  return { valid: true, byteLength: serialized.length, minified: serialized };
}`,
    parameters: [],
    exampleBody: JSON.stringify(
      {
        service: 'routegate',
        region: 'asia-east1',
        endpoints: ['text-analyze', 'uuid-batch'],
        active: true,
      },
      null,
      2,
    ),
    exampleResponse: JSON.stringify(
      {
        valid: true,
        byteLength: 88,
        totalKeys: 4,
        maxDepth: 3,
        minified: '{"service":"routegate","region":"asia-east1","endpoints":["text-analyze","uuid-batch"],"active":true}',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:10:00.000Z',
    updatedAt: '2026-12-01T09:10:00.000Z',
  },
  {
    id: 'ep-hash-digest',
    name: 'Cryptographic Hash Digest',
    slug: 'hash-digest',
    method: 'GET',
    category: 'Security & Crypto',
    description: 'Computes SHA-256, SHA-512, SHA-1, or MD5 digests for any string input.',
    authRequired: true,
    mode: 'native',
    nativeHandlerId: 'hash-digest',
    sourceCode: `// Built-in native handler: hash-digest
async function handler(req, helpers) {
  return {
    algorithm: 'sha256',
    digest: helpers.sha256(req.query.input || '')
  };
}`,
    parameters: [
      {
        name: 'input',
        location: 'query',
        type: 'string',
        required: true,
        defaultValue: 'hello-routegate',
        description: 'Plaintext string to hash.',
      },
      {
        name: 'algorithm',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'sha256',
        description: 'Hash algorithm (sha256, sha512, sha1, md5).',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        algorithm: 'sha256',
        inputLength: 15,
        digest: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:15:00.000Z',
    updatedAt: '2026-12-01T09:15:00.000Z',
  },
  {
    id: 'ep-timestamp-convert',
    name: 'Unix & ISO Timestamp Converter',
    slug: 'timestamp-convert',
    method: 'GET',
    category: 'Utilities',
    description: 'Normalizes Unix seconds, milliseconds, or ISO-8601 dates into standard time formats.',
    authRequired: false,
    mode: 'native',
    nativeHandlerId: 'timestamp-convert',
    sourceCode: `// Built-in native handler: timestamp-convert
async function handler(req) {
  const date = req.query.value ? new Date(req.query.value) : new Date();
  return { iso8601: date.toISOString(), unixSeconds: Math.floor(date.getTime() / 1000) };
}`,
    parameters: [
      {
        name: 'value',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: '',
        description: 'Optional Unix seconds, milliseconds, or ISO date. Defaults to current server time.',
      },
    ],
    exampleResponse: JSON.stringify(
      {
        iso8601: '2026-12-03T10:20:00.000Z',
        unixSeconds: 1796293200,
        unixMilliseconds: 1796293200000,
        utcString: 'Thu, 03 Dec 2026 10:20:00 GMT',
      },
      null,
      2,
    ),
    enabled: true,
    totalCalls: 0,
    createdAt: '2026-12-01T09:20:00.000Z',
    updatedAt: '2026-12-01T09:20:00.000Z',
  },
];

let memoryStore: StoreData | null = null;
const rateWindows = new Map<string, number[]>();

function ensureStoreLoaded(): StoreData {
  if (memoryStore) {
    return memoryStore;
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as StoreData;
      memoryStore = {
        adminCredential: parsed.adminCredential ?? null,
        endpoints: Array.isArray(parsed.endpoints) ? parsed.endpoints : [...SEED_ENDPOINTS],
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
        logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      };
      return memoryStore;
    } catch {
      // Fallback to fresh store if file was corrupted
    }
  }

  memoryStore = {
    adminCredential: null,
    endpoints: [...SEED_ENDPOINTS],
    apiKeys: [],
    logs: [],
  };
  persistStore(memoryStore);
  return memoryStore;
}

function persistStore(store: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function getStore(): StoreData {
  return ensureStoreLoaded();
}

export function saveStore(): void {
  if (memoryStore) {
    persistStore(memoryStore);
  }
}

export function checkKeyRateLimit(keyId: string, limitPerMin: number): { allowed: boolean; remaining: number } {
  if (limitPerMin <= 0) {
    return { allowed: true, remaining: 999999 };
  }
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

export function appendRequestLog(entry: RequestLogEntry): void {
  const store = ensureStoreLoaded();
  store.logs.unshift(entry);
  if (store.logs.length > 250) {
    store.logs.length = 250;
  }
  saveStore();
}
