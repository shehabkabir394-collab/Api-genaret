import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type {
  AdminEndpoint,
  AdminStatus,
  ApiKeyRecord,
  EndpointMode,
  EndpointParam,
  HttpMethod,
  PublicEndpoint,
} from './src/types/api.ts';
import { executeEndpoint } from './server/gateway.ts';
import {
  generateRawApiKey,
  hashApiKey,
  hashPassword,
  issueAdminToken,
  revokeAdminToken,
  validateSafeOutboundUrl,
  verifyAdminToken,
  verifyPasscodeMatch,
  verifyPassword,
} from './server/security.ts';
import { appendRequestLog, checkKeyRateLimit, getStore, saveStore } from './server/store.ts';
import type { StoredApiKey } from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'DELETE']);
const VALID_MODES = new Set<EndpointMode>(['native', 'sandbox_js', 'proxy', 'static_json']);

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

function getBearerToken(req: Request): string {
  const auth = req.header('authorization');
  if (!auth || !auth.startsWith('Bearer ')) {
    return '';
  }
  return auth.slice('Bearer '.length).trim();
}

function getAdminStatus(req: Request): AdminStatus {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const store = getStore();
  const configured = envPasscode.length > 0 || store.adminCredential !== null;
  const token = getBearerToken(req);
  const authenticated = token ? verifyAdminToken(token) !== null : false;
  return {
    configured,
    envOverride: envPasscode.length > 0,
    authenticated,
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  const verified = token ? verifyAdminToken(token) : null;
  if (!verified) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  next();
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
    const type =
      obj.type === 'number' || obj.type === 'boolean' || obj.type === 'json' ? obj.type : 'string';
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // Public endpoints catalog for /tester
  app.get('/api/public/endpoints', (_req, res) => {
    const store = getStore();
    const activeEndpoints = store.endpoints.filter((ep) => ep.enabled).map(toPublicEndpoint);
    res.json({ endpoints: activeEndpoints });
  });

  // Public temporary sandbox key generator for /tester visitors
  app.post('/api/public/sandbox-key', (req, res) => {
    const store = getStore();
    const now = Date.now();

    // Prune expired sandbox keys
    store.apiKeys = store.apiKeys.filter(
      (k) => !(k.isSandbox && k.expiresAt && new Date(k.expiresAt).getTime() <= now),
    );

    const activeSandboxKeys = store.apiKeys.filter((k) => k.isSandbox && k.active);
    if (activeSandboxKeys.length >= 60) {
      // Remove oldest sandbox key to bound storage
      const oldest = activeSandboxKeys[activeSandboxKeys.length - 1];
      store.apiKeys = store.apiKeys.filter((k) => k.id !== oldest.id);
    }

    const labelRaw = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const name = labelRaw ? `Sandbox · ${labelRaw.slice(0, 32)}` : 'Tester Sandbox Key';
    const { rawKey, keyPrefix, keyHash } = generateRawApiKey(true);
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();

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
      expiresAt,
      createdAt,
      lastUsedAt: null,
    };

    store.apiKeys.unshift(record);
    saveStore();

    res.status(201).json({
      rawKey,
      key: toSafeKeyRecord(record),
    });
  });

  // Admin authentication routes
  app.get('/api/admin/status', (req, res) => {
    res.json(getAdminStatus(req));
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const store = getStore();

    if (envPasscode.length > 0 || store.adminCredential !== null) {
      res.status(409).json({ error: 'Admin access is already configured.' });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    store.adminCredential = {
      salt,
      hash,
      claimedAt: new Date().toISOString(),
    };
    saveStore();

    const token = issueAdminToken('admin');
    res.status(201).json({
      token,
      status: {
        configured: true,
        envOverride: false,
        authenticated: true,
      } satisfies AdminStatus,
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const store = getStore();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!password) {
      res.status(400).json({ error: 'Password is required.' });
      return;
    }

    let valid = false;
    if (envPasscode.length > 0) {
      valid = verifyPasscodeMatch(password, envPasscode);
    } else if (store.adminCredential) {
      valid = verifyPassword(password, store.adminCredential.salt, store.adminCredential.hash);
    } else {
      res.status(400).json({ error: 'No admin password configured yet. Claim admin access first.' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }

    const token = issueAdminToken('admin');
    res.json({
      token,
      status: {
        configured: true,
        envOverride: envPasscode.length > 0,
        authenticated: true,
      } satisfies AdminStatus,
    });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = getBearerToken(req);
    if (token) {
      revokeAdminToken(token);
    }
    res.json({ ok: true });
  });

  // Admin Endpoint Management
  app.get('/api/admin/endpoints', requireAdmin, (_req, res) => {
    const store = getStore();
    res.json({ endpoints: store.endpoints });
  });

  app.post('/api/admin/endpoints', requireAdmin, async (req, res) => {
    const store = getStore();
    const body = (req.body ?? {}) as Record<string, unknown>;

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const slug = sanitizeSlug(body.slug);
    const method = typeof body.method === 'string' ? (body.method.toUpperCase() as HttpMethod) : 'GET';
    const mode = typeof body.mode === 'string' ? (body.mode as EndpointMode) : 'sandbox_js';
    const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'Custom';
    const description = typeof body.description === 'string' ? body.description.trim() : '';

    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Endpoint name is required (max 80 chars).' });
      return;
    }
    if (!slug || !/^[a-z0-9](?:[a-z0-9/-]{0,61}[a-z0-9])?$/.test(slug) || slug.includes('//')) {
      res.status(400).json({ error: 'Slug must be 2–63 lowercase alphanumeric characters, hyphens, or slashes.' });
      return;
    }
    if (!VALID_METHODS.has(method)) {
      res.status(400).json({ error: 'Unsupported HTTP method.' });
      return;
    }
    if (!VALID_MODES.has(mode) || mode === 'native') {
      res.status(400).json({ error: 'Mode must be sandbox_js, proxy, or static_json.' });
      return;
    }

    const duplicate = store.endpoints.find((ep) => ep.slug === slug && ep.method === method);
    if (duplicate) {
      res.status(409).json({ error: `An endpoint for ${method} /api/v1/${slug} already exists.` });
      return;
    }

    const upstreamUrl = typeof body.upstreamUrl === 'string' ? body.upstreamUrl.trim() : '';
    if (mode === 'proxy') {
      try {
        await validateSafeOutboundUrl(upstreamUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid upstream URL.' });
        return;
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
    saveStore();
    res.status(201).json({ endpoint: newEndpoint });
  });

  app.put('/api/admin/endpoints/:id', requireAdmin, async (req, res) => {
    const store = getStore();
    const target = store.endpoints.find((ep) => ep.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Endpoint not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.name === 'string' && body.name.trim()) {
      target.name = body.name.trim().slice(0, 80);
    }
    if (typeof body.category === 'string' && body.category.trim()) {
      target.category = body.category.trim().slice(0, 40);
    }
    if (typeof body.description === 'string') {
      target.description = body.description.trim().slice(0, 300);
    }
    if (typeof body.authRequired === 'boolean') {
      target.authRequired = body.authRequired;
    }
    if (typeof body.enabled === 'boolean') {
      target.enabled = body.enabled;
    }
    if (Array.isArray(body.parameters)) {
      target.parameters = sanitizeParams(body.parameters);
    }
    if (typeof body.exampleBody === 'string') {
      target.exampleBody = body.exampleBody;
    }
    if (typeof body.exampleResponse === 'string') {
      target.exampleResponse = body.exampleResponse;
    }

    if (target.mode !== 'native') {
      if (typeof body.slug === 'string') {
        const nextSlug = sanitizeSlug(body.slug);
        if (!nextSlug || !/^[a-z0-9](?:[a-z0-9/-]{0,61}[a-z0-9])?$/.test(nextSlug) || nextSlug.includes('//')) {
          res.status(400).json({ error: 'Invalid slug format.' });
          return;
        }
        target.slug = nextSlug;
      }
      if (typeof body.method === 'string') {
        const nextMethod = body.method.toUpperCase() as HttpMethod;
        if (!VALID_METHODS.has(nextMethod)) {
          res.status(400).json({ error: 'Unsupported HTTP method.' });
          return;
        }
        target.method = nextMethod;
      }
      if (typeof body.mode === 'string' && VALID_MODES.has(body.mode as EndpointMode) && body.mode !== 'native') {
        target.mode = body.mode as EndpointMode;
      }
      if (typeof body.sourceCode === 'string') {
        target.sourceCode = body.sourceCode;
      }
      if (typeof body.staticPayload === 'string') {
        target.staticPayload = body.staticPayload;
      }
      if (typeof body.upstreamUrl === 'string') {
        const nextUrl = body.upstreamUrl.trim();
        if (target.mode === 'proxy') {
          try {
            await validateSafeOutboundUrl(nextUrl);
          } catch (err) {
            res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid upstream URL.' });
            return;
          }
        }
        target.upstreamUrl = nextUrl;
      }
    }

    target.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ endpoint: target });
  });

  app.delete('/api/admin/endpoints/:id', requireAdmin, (req, res) => {
    const store = getStore();
    const idx = store.endpoints.findIndex((ep) => ep.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Endpoint not found.' });
      return;
    }
    store.endpoints.splice(idx, 1);
    saveStore();
    res.json({ ok: true });
  });

  // Admin API Key Management
  app.get('/api/admin/keys', requireAdmin, (_req, res) => {
    const store = getStore();
    res.json({ keys: store.apiKeys.map(toSafeKeyRecord) });
  });

  app.post('/api/admin/keys', requireAdmin, (req, res) => {
    const store = getStore();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 64) {
      res.status(400).json({ error: 'Key name is required (max 64 chars).' });
      return;
    }

    const rateLimitRaw = Number(body.rateLimitPerMin ?? 60);
    const rateLimitPerMin = Number.isFinite(rateLimitRaw) ? Math.min(Math.max(0, Math.floor(rateLimitRaw)), 10000) : 60;
    const allowedEndpointIds = Array.isArray(body.allowedEndpointIds)
      ? body.allowedEndpointIds.filter((id): id is string => typeof id === 'string')
      : [];

    let expiresAt: string | null = null;
    if (typeof body.expiresInDays === 'number' && body.expiresInDays > 0) {
      expiresAt = new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    }

    const { rawKey, keyPrefix, keyHash } = generateRawApiKey(false);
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
    saveStore();
    res.status(201).json({
      rawKey,
      key: toSafeKeyRecord(newKey),
    });
  });

  app.patch('/api/admin/keys/:id', requireAdmin, (req, res) => {
    const store = getStore();
    const keyRecord = store.apiKeys.find((k) => k.id === req.params.id);
    if (!keyRecord) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.active === 'boolean') {
      keyRecord.active = body.active;
    }
    if (typeof body.name === 'string' && body.name.trim()) {
      keyRecord.name = body.name.trim().slice(0, 64);
    }
    if (typeof body.rateLimitPerMin === 'number' && Number.isFinite(body.rateLimitPerMin)) {
      keyRecord.rateLimitPerMin = Math.min(Math.max(0, Math.floor(body.rateLimitPerMin)), 10000);
    }
    if (Array.isArray(body.allowedEndpointIds)) {
      keyRecord.allowedEndpointIds = body.allowedEndpointIds.filter((id): id is string => typeof id === 'string');
    }

    saveStore();
    res.json({ key: toSafeKeyRecord(keyRecord) });
  });

  app.delete('/api/admin/keys/:id', requireAdmin, (req, res) => {
    const store = getStore();
    const idx = store.apiKeys.findIndex((k) => k.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    store.apiKeys.splice(idx, 1);
    saveStore();
    res.json({ ok: true });
  });

  // Admin Logs
  app.get('/api/admin/logs', requireAdmin, (_req, res) => {
    const store = getStore();
    res.json({ logs: store.logs });
  });

  app.delete('/api/admin/logs', requireAdmin, (_req, res) => {
    const store = getStore();
    store.logs = [];
    saveStore();
    res.json({ ok: true });
  });

  // Live API Gateway Execution (/api/v1/*)
  app.options('/api/v1/*', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key, Authorization');
    res.status(204).end();
  });

  app.all('/api/v1/*', async (req, res) => {
    const startedAt = performance.now();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key, Authorization');

    const rawWildcard = (req.params as Record<string, string>)[0] || '';
    const slug = sanitizeSlug(rawWildcard);
    const method = req.method.toUpperCase() as HttpMethod;
    const store = getStore();

    const slugMatches = store.endpoints.filter((ep) => ep.slug === slug && ep.enabled);
    if (!slugMatches.length) {
      res.status(404).json({ error: `Endpoint /api/v1/${slug} not found or disabled.` });
      return;
    }

    const endpoint =
      slugMatches.find((ep) => ep.method === method) ??
      (method === 'POST'
        ? slugMatches.find((ep) => ep.mode === 'native' && ['search', 'suggest', 'filter'].includes(ep.slug))
        : undefined);
    if (!endpoint) {
      res.status(405).json({
        error: `Method ${method} not allowed for /api/v1/${slug}. Expected ${slugMatches.map((e) => e.method).join(', ')}.`,
      });
      return;
    }

    let matchedKey: StoredApiKey | null = null;
    if (endpoint.authRequired) {
      const headerKey = req.header('x-api-key')?.trim() || '';
      const rawQueryKey = req.query.apikey ?? req.query.apiKey ?? req.query.api_key;
      const queryKey = typeof rawQueryKey === 'string' ? rawQueryKey.trim() : '';
      const bearerRaw = getBearerToken(req);
      const bearerKey = bearerRaw.startsWith('rg_') ? bearerRaw : '';
      const rawKey = headerKey || queryKey || bearerKey;

      if (!rawKey) {
        const durationMs = Math.round(performance.now() - startedAt);
        appendRequestLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          endpointSlug: endpoint.slug,
          method,
          statusCode: 401,
          durationMs,
          keyName: 'Missing Key',
          keyId: null,
        });
        res.status(401).json({
          error: 'API key required. Pass x-api-key header or ?apikey= query parameter.',
        });
        return;
      }

      const providedHash = hashApiKey(rawKey);
      matchedKey = store.apiKeys.find((k) => k.keyHash === providedHash) || null;
      if (!matchedKey) {
        const durationMs = Math.round(performance.now() - startedAt);
        appendRequestLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          endpointSlug: endpoint.slug,
          method,
          statusCode: 401,
          durationMs,
          keyName: 'Invalid Key',
          keyId: null,
        });
        res.status(401).json({ error: 'Invalid API key.' });
        return;
      }

      if (!matchedKey.active) {
        res.status(403).json({ error: 'This API key has been disabled.' });
        return;
      }

      if (matchedKey.expiresAt && new Date(matchedKey.expiresAt).getTime() <= Date.now()) {
        res.status(403).json({ error: 'This API key has expired.' });
        return;
      }

      if (
        matchedKey.allowedEndpointIds.length > 0 &&
        !matchedKey.allowedEndpointIds.includes(endpoint.id)
      ) {
        res.status(403).json({ error: 'This API key is not authorized for the requested endpoint.' });
        return;
      }

      const rateStatus = checkKeyRateLimit(matchedKey.id, matchedKey.rateLimitPerMin);
      res.setHeader('X-RateLimit-Limit', String(matchedKey.rateLimitPerMin));
      res.setHeader('X-RateLimit-Remaining', String(rateStatus.remaining));

      if (!rateStatus.allowed) {
        const durationMs = Math.round(performance.now() - startedAt);
        appendRequestLog({
          id: `log-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          endpointSlug: endpoint.slug,
          method,
          statusCode: 429,
          durationMs,
          keyName: matchedKey.name,
          keyId: matchedKey.id,
        });
        res.status(429).json({
          error: `Rate limit exceeded (${matchedKey.rateLimitPerMin} requests/min).`,
        });
        return;
      }
    }

    const flatQuery: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === 'string') {
        flatQuery[k] = v;
      } else if (Array.isArray(v) && typeof v[0] === 'string') {
        flatQuery[k] = v[0];
      }
    }

    const flatHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string' && k !== 'authorization' && k !== 'cookie' && k !== 'x-api-key') {
        flatHeaders[k] = v;
      }
    }

    try {
      const result = await executeEndpoint(endpoint, {
        method,
        slug,
        query: flatQuery,
        body: req.body,
        headers: flatHeaders,
      });

      const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
      endpoint.totalCalls += 1;
      if (matchedKey) {
        matchedKey.totalCalls += 1;
        matchedKey.lastUsedAt = new Date().toISOString();
      }
      appendRequestLog({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        endpointSlug: endpoint.slug,
        method,
        statusCode: result.status,
        durationMs,
        keyName: matchedKey ? matchedKey.name : 'Public Access',
        keyId: matchedKey ? matchedKey.id : null,
      });

      res.setHeader('X-Response-Time-Ms', String(durationMs));
      res.status(result.status).json(result.data);
    } catch (err) {
      const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
      appendRequestLog({
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        endpointSlug: endpoint.slug,
        method,
        statusCode: 500,
        durationMs,
        keyName: matchedKey ? matchedKey.name : 'Public Access',
        keyId: matchedKey ? matchedKey.id : null,
      });
      res.status(500).json({
        error: 'Endpoint execution failed.',
        message: err instanceof Error ? err.message : 'Unexpected server error',
      });
    }
  });

  // Frontend serving (Vite middleware in dev, static dist in production)
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RouteGate server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
