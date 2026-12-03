import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export function ServerGuideView() {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.onrender.com';

  async function copyBlock(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard failure
    }
  }

  const expressAdapterExample = `// Example: Converting an existing Express route into a RouteGate handler
// Paste this inside Endpoint Studio -> JS Source Code
async function handler(req, helpers) {
  const url = req.query.url;
  if (!url) {
    return { status: 400, data: { error: 'Missing ?url= parameter' } };
  }

  const upstream = await helpers.safeFetch(url);
  return {
    ok: true,
    status: upstream.status,
    result: upstream.json ?? upstream.text
  };
}`;

  const nativeFileExample = `// Or add native TypeScript handlers directly inside server/nativeHandlers.ts:
export const NATIVE_HANDLERS = {
  'my-custom-route': async ({ query, body }) => {
    return {
      status: 200,
      data: { received: query, body }
    };
  }
};`;

  const clientCallExample = `curl -X GET "${origin}/api/v1/text-analyze?text=Hello+World" \\
  -H "x-api-key: rg_live_your_generated_key_here"`;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          01. Adding Your Existing Endpoint Source Code
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          You have two ways to add all your existing API endpoint source files to this server. For instant publishing
          without restarting the server, open <strong className="text-slate-900 dark:text-slate-100">Endpoint Studio</strong>,
          click <strong className="text-slate-900 dark:text-slate-100">Add Endpoint</strong>, and paste your handler function
          or upstream microservice URL.
        </p>

        <div className="relative">
          <button
            type="button"
            onClick={() => copyBlock(expressAdapterExample, 'adapter')}
            className="absolute right-3 top-3 inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            {copiedId === 'adapter' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'adapter' ? 'Copied' : 'Copy'}</span>
          </button>
          <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
            <code>{expressAdapterExample}</code>
          </pre>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
          If your endpoint relies on custom npm packages (such as cheerio, ytdl-core, or sharp), install the package and
          register the handler directly inside <code className="font-mono">server/nativeHandlers.ts</code>:
        </p>

        <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
          <code>{nativeFileExample}</code>
        </pre>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          02. Generating & Enforcing Server API Keys
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Open the <strong className="text-slate-900 dark:text-slate-100">API Keys</strong> tab to issue permanent{' '}
          <code className="font-mono">rg_live_...</code> keys with custom per-minute rate limits, optional expiration dates,
          and endpoint allowlists. Clients authenticate using either the <code className="font-mono">x-api-key</code> header
          or the <code className="font-mono">?apikey=</code> query parameter.
        </p>

        <div className="relative">
          <button
            type="button"
            onClick={() => copyBlock(clientCallExample, 'curl')}
            className="absolute right-3 top-3 inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            {copiedId === 'curl' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'curl' ? 'Copied' : 'Copy'}</span>
          </button>
          <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
            <code>{clientCallExample}</code>
          </pre>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          03. Hosting on Render (/tester Ready)
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          Both <code className="font-mono">/</code> and <code className="font-mono">/tester</code> are served automatically
          by Express. When deploying to Render as a Web Service, configure:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500 dark:text-slate-400 mb-1">Build Command</div>
            <code className="font-mono text-slate-900 dark:text-slate-100">npm install && npm run build</code>
          </div>
          <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="text-slate-500 dark:text-slate-400 mb-1">Start Command</div>
            <code className="font-mono text-slate-900 dark:text-slate-100">NODE_ENV=production node server.ts</code>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Set <code className="font-mono">ADMIN_PASSCODE</code> in your Render environment variables before sharing your URL
          so admin routes are protected immediately on first boot.
        </p>
      </div>
    </div>
  );
}
