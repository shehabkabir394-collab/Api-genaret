import crypto from 'node:crypto';
import vm from 'node:vm';
import type { AdminEndpoint } from '../src/types/api.ts';
import { NATIVE_HANDLERS } from './nativeHandlers.ts';
import { validateSafeOutboundUrl } from './security.ts';

export interface GatewayRequestContext {
  method: string;
  slug: string;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
}

export interface GatewayExecutionResult {
  status: number;
  data: unknown;
  contentType?: string;
}

function interpolateTemplate(template: string, ctx: GatewayRequestContext): unknown {
  const bodyRecord = typeof ctx.body === 'object' && ctx.body !== null
    ? (ctx.body as Record<string, unknown>)
    : {};

  const replaced = template.replace(/\{\{\s*(query|body)\.([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, source, key) => {
    const rawVal = source === 'query' ? ctx.query[key] : bodyRecord[key];
    if (rawVal === undefined || rawVal === null) {
      return '';
    }
    return String(rawVal)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r');
  });

  try {
    return JSON.parse(replaced);
  } catch {
    return { raw: replaced };
  }
}

async function runSandboxJs(sourceCode: string, ctx: GatewayRequestContext): Promise<GatewayExecutionResult> {
  const safeFetch = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const validated = await validateSafeOutboundUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const response = await fetch(validated.toString(), {
        method: init?.method || 'GET',
        headers: init?.headers,
        body: init?.body,
        redirect: 'manual',
        signal: controller.signal,
      });
      const text = await response.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
      return {
        ok: response.ok,
        status: response.status,
        text,
        json,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const sandbox = {
    req: Object.freeze({
      method: ctx.method,
      slug: ctx.slug,
      query: { ...ctx.query },
      body: ctx.body,
    }),
    helpers: Object.freeze({
      uuid: () => crypto.randomUUID(),
      sha256: (input: string) => crypto.createHash('sha256').update(String(input)).digest('hex'),
      randomHex: (bytes = 16) => crypto.randomBytes(Math.min(Math.max(1, Number(bytes)), 64)).toString('hex'),
      safeFetch,
    }),
    module: { exports: null as unknown },
    exports: {} as Record<string, unknown>,
    URL,
    URLSearchParams,
    JSON,
    Math,
    Date,
  };

  const wrappedCode = `
    "use strict";
    (async () => {
      ${sourceCode}
      if (typeof handler === 'function') {
        return await handler(req, helpers);
      }
      if (typeof module.exports === 'function') {
        return await module.exports(req, helpers);
      }
      if (module.exports !== null && typeof module.exports === 'object') {
        return module.exports;
      }
      if (Object.keys(exports).length > 0) {
        return exports;
      }
      return { ok: true };
    })()
  `;

  const vmContext = vm.createContext(sandbox);
  const script = new vm.Script(wrappedCode, { filename: `${ctx.slug}.js` });
  const executionPromise = Promise.resolve(script.runInContext(vmContext, { timeout: 2500 }));

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('Endpoint handler timed out after 3000ms.')), 3000);
  });

  const result = await Promise.race([executionPromise, timeoutPromise]);

  if (
    result !== null &&
    typeof result === 'object' &&
    'status' in result &&
    'data' in result &&
    typeof (result as { status: unknown }).status === 'number'
  ) {
    const structured = result as { status: number; data: unknown };
    return {
      status: structured.status >= 100 && structured.status <= 599 ? structured.status : 200,
      data: structured.data,
    };
  }

  return {
    status: 200,
    data: result ?? { ok: true },
  };
}

async function runProxyEndpoint(upstreamUrl: string, ctx: GatewayRequestContext): Promise<GatewayExecutionResult> {
  const validated = await validateSafeOutboundUrl(upstreamUrl);
  for (const [k, v] of Object.entries(ctx.query)) {
    if (k !== 'apikey') {
      validated.searchParams.set(k, v);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const forwardHeaders: Record<string, string> = {
      accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
    };
    const hasBody = ctx.method !== 'GET' && ctx.method !== 'DELETE' && ctx.body !== undefined;
    if (hasBody) {
      forwardHeaders['content-type'] = 'application/json';
    }

    const upstreamRes = await fetch(validated.toString(), {
      method: ctx.method,
      headers: forwardHeaders,
      body: hasBody ? JSON.stringify(ctx.body) : undefined,
      redirect: 'manual',
      signal: controller.signal,
    });

    const contentType = upstreamRes.headers.get('content-type') || 'application/json';
    const rawText = await upstreamRes.text();
    try {
      return {
        status: upstreamRes.status,
        data: JSON.parse(rawText),
        contentType,
      };
    } catch {
      return {
        status: upstreamRes.status,
        data: { raw: rawText },
        contentType,
      };
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function executeEndpoint(
  endpoint: AdminEndpoint,
  ctx: GatewayRequestContext,
): Promise<GatewayExecutionResult> {
  if (endpoint.mode === 'native') {
    const fn = endpoint.nativeHandlerId ? NATIVE_HANDLERS[endpoint.nativeHandlerId] : undefined;
    if (!fn) {
      return { status: 500, data: { error: 'Native handler not registered on server.' } };
    }
    return await fn({ method: ctx.method, query: ctx.query, body: ctx.body });
  }

  if (endpoint.mode === 'sandbox_js') {
    if (!endpoint.sourceCode || !endpoint.sourceCode.trim()) {
      return { status: 500, data: { error: 'Endpoint source code is empty.' } };
    }
    return await runSandboxJs(endpoint.sourceCode, ctx);
  }

  if (endpoint.mode === 'proxy') {
    if (!endpoint.upstreamUrl) {
      return { status: 500, data: { error: 'Upstream proxy URL is missing.' } };
    }
    return await runProxyEndpoint(endpoint.upstreamUrl, ctx);
  }

  if (endpoint.mode === 'static_json') {
    return {
      status: 200,
      data: interpolateTemplate(endpoint.staticPayload || '{"ok":true}', ctx),
    };
  }

  return { status: 400, data: { error: 'Unsupported endpoint execution mode.' } };
}
