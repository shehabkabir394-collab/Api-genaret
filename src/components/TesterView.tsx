import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Play,
  Search,
  Sparkles,
} from 'lucide-react';
import type { PublicEndpoint } from '../types/api';
import { MethodLabel } from './MethodLabel';

interface TesterViewProps {
  endpoints: PublicEndpoint[];
  loading: boolean;
  activeApiKey: string;
  onApiKeyChange: (nextKey: string) => void;
  selectedEndpointId: string | null;
  onSelectEndpoint: (id: string) => void;
  onRequestCompleted?: () => void;
}

interface TestResult {
  status: number;
  statusText: string;
  durationMs: number;
  byteSize: number;
  headers: Record<string, string>;
  bodyText: string;
  isJson: boolean;
}

export function TesterView({
  endpoints,
  loading,
  activeApiKey,
  onApiKeyChange,
  selectedEndpointId,
  onSelectEndpoint,
  onRequestCompleted,
}: TesterViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [bodyInput, setBodyInput] = useState('');
  const [keyLocation, setKeyLocation] = useState<'header' | 'query'>('header');
  const [activeTab, setActiveTab] = useState<'params' | 'snippets'>('params');
  const [snippetLang, setSnippetLang] = useState<'curl' | 'js' | 'python'>('curl');

  const [sending, setSending] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const ep of endpoints) {
      set.add(ep.category);
    }
    return ['All', ...Array.from(set).sort()];
  }, [endpoints]);

  const filteredEndpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return endpoints.filter((ep) => {
      const catMatch = selectedCategory === 'All' || ep.category === selectedCategory;
      const textMatch =
        !q ||
        ep.name.toLowerCase().includes(q) ||
        ep.slug.toLowerCase().includes(q) ||
        ep.description.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [endpoints, searchQuery, selectedCategory]);

  const activeEndpoint = useMemo(() => {
    if (selectedEndpointId) {
      const found = endpoints.find((ep) => ep.id === selectedEndpointId);
      if (found) return found;
    }
    return filteredEndpoints[0] ?? endpoints[0] ?? null;
  }, [endpoints, filteredEndpoints, selectedEndpointId]);

  useEffect(() => {
    if (!activeEndpoint) return;
    const defaults: Record<string, string> = {};
    for (const p of activeEndpoint.parameters) {
      defaults[p.name] = p.defaultValue ?? '';
    }
    setParamValues(defaults);
    setBodyInput(activeEndpoint.exampleBody || '{}');
    setResult(null);
    setRequestError(null);
  }, [activeEndpoint?.id]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const builtRequestUrl = useMemo(() => {
    if (!activeEndpoint) return '';
    const url = new URL(`/api/v1/${activeEndpoint.slug}`, origin || 'http://localhost:3000');
    for (const param of activeEndpoint.parameters) {
      if (param.location === 'query') {
        const val = paramValues[param.name] ?? '';
        if (val !== '') {
          url.searchParams.set(param.name, val);
        }
      }
    }
    if (activeEndpoint.authRequired && keyLocation === 'query' && activeApiKey.trim()) {
      url.searchParams.set('apikey', activeApiKey.trim());
    }
    return url.toString();
  }, [activeEndpoint, paramValues, keyLocation, activeApiKey, origin]);

  const codeSnippet = useMemo(() => {
    if (!activeEndpoint) return '';
    const displayKey = activeApiKey.trim() || 'YOUR_API_KEY';
    const hasBody = activeEndpoint.method === 'POST' || activeEndpoint.method === 'PUT';

    if (snippetLang === 'curl') {
      const lines = [`curl -X ${activeEndpoint.method} "${builtRequestUrl}"`];
      if (activeEndpoint.authRequired && keyLocation === 'header') {
        lines.push(`  -H "x-api-key: ${displayKey}"`);
      }
      if (hasBody) {
        lines.push(`  -H "Content-Type: application/json"`);
        lines.push(`  -d '${bodyInput.replace(/\n/g, ' ').trim()}'`);
      }
      return lines.join(' \\\n');
    }

    if (snippetLang === 'js') {
      const headers: Record<string, string> = {};
      if (activeEndpoint.authRequired && keyLocation === 'header') {
        headers['x-api-key'] = displayKey;
      }
      if (hasBody) {
        headers['Content-Type'] = 'application/json';
      }
      return `const response = await fetch("${builtRequestUrl}", {
  method: "${activeEndpoint.method}",${
        Object.keys(headers).length ? `\n  headers: ${JSON.stringify(headers, null, 4).replace(/\n/g, '\n  ')},` : ''
      }${hasBody ? `\n  body: JSON.stringify(${bodyInput.trim() || '{}'}),` : ''}
});

const data = await response.json();
console.log(data);`;
    }

    return `import requests

url = "${builtRequestUrl}"
headers = ${
      activeEndpoint.authRequired && keyLocation === 'header'
        ? `{"x-api-key": "${displayKey}"}`
        : '{}'
    }
${
  hasBody
    ? `payload = ${bodyInput.trim() || '{}'}\nresponse = requests.${activeEndpoint.method.toLowerCase()}(url, headers=headers, json=payload)`
    : `response = requests.${activeEndpoint.method.toLowerCase()}(url, headers=headers)`
}
print(response.status_code, response.json())`;
  }, [activeEndpoint, activeApiKey, builtRequestUrl, keyLocation, bodyInput, snippetLang]);

  async function handleCopy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard blocked in restricted frames
    }
  }

  async function handleGenerateSandboxKey() {
    setGeneratingKey(true);
    setRequestError(null);
    try {
      const res = await fetch('/api/public/sandbox-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Interactive Tester' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRequestError(data.error || 'Could not generate sandbox key.');
        return;
      }
      onApiKeyChange(data.rawKey);
    } catch {
      setRequestError('Network error while generating sandbox key.');
    } finally {
      setGeneratingKey(false);
    }
  }

  async function handleSendRequest() {
    if (!activeEndpoint) return;
    setSending(true);
    setRequestError(null);

    const headers: Record<string, string> = {};
    if (activeEndpoint.authRequired && keyLocation === 'header' && activeApiKey.trim()) {
      headers['x-api-key'] = activeApiKey.trim();
    }

    for (const p of activeEndpoint.parameters) {
      if (p.location === 'header') {
        const val = paramValues[p.name] ?? '';
        if (val) headers[p.name] = val;
      }
    }

    const hasBody = activeEndpoint.method === 'POST' || activeEndpoint.method === 'PUT';
    let parsedBody: string | undefined;
    if (hasBody) {
      try {
        JSON.parse(bodyInput || '{}');
        headers['Content-Type'] = 'application/json';
        parsedBody = bodyInput || '{}';
      } catch {
        setRequestError('Request body must be valid JSON.');
        setSending(false);
        return;
      }
    }

    const start = performance.now();
    try {
      const res = await fetch(builtRequestUrl, {
        method: activeEndpoint.method,
        headers,
        body: parsedBody,
      });
      const durationMs = Math.max(1, Math.round(performance.now() - start));
      const rawText = await res.text();
      let formatted = rawText;
      let isJson = false;
      try {
        const parsed = JSON.parse(rawText);
        formatted = JSON.stringify(parsed, null, 2);
        isJson = true;
      } catch {
        // Non-JSON text response
      }

      const respHeaders: Record<string, string> = {};
      res.headers.forEach((value, key) => {
        if (['content-type', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-response-time-ms'].includes(key)) {
          respHeaders[key] = value;
        }
      });

      setResult({
        status: res.status,
        statusText: res.statusText || (res.ok ? 'OK' : 'Error'),
        durationMs: Number(respHeaders['x-response-time-ms']) || durationMs,
        byteSize: new Blob([rawText]).size,
        headers: respHeaders,
        bodyText: formatted,
        isJson,
      });
      onRequestCompleted?.();
    } catch {
      setRequestError('Failed to execute request against server.');
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
        <div className="lg:col-span-8 h-96 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
      </div>
    );
  }

  if (!endpoints.length) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mb-2">
          No Active Endpoints Available
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Add or enable an API endpoint in Endpoint Studio to test live requests here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Directory Column */}
      <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search endpoints or slugs..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[620px] overflow-y-auto">
          {filteredEndpoints.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No endpoints match "{searchQuery}".
            </div>
          ) : (
            filteredEndpoints.map((ep) => {
              const isSelected = activeEndpoint?.id === ep.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => onSelectEndpoint(ep.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MethodLabel method={ep.method} />
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {ep.name}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono truncate">/api/v1/{ep.slug}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{ep.authRequired ? 'Key Required' : 'Public'}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Interactive Tester Column */}
      {activeEndpoint && (
        <section className="lg:col-span-8 space-y-6">
          {/* Request Configuration Surface */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                  <span>{activeEndpoint.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeEndpoint.authRequired ? 'API Key Auth' : 'Public Endpoint'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums font-mono">{activeEndpoint.totalCalls} calls</span>
                </div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {activeEndpoint.name}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                  {activeEndpoint.description}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSendRequest}
                disabled={sending}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{sending ? 'Sending...' : 'Send Request'}</span>
              </button>
            </div>

            {/* Live URL Bar */}
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <MethodLabel method={activeEndpoint.method} />
              <code className="text-xs font-mono text-slate-700 dark:text-slate-300 truncate flex-1">
                {builtRequestUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(builtRequestUrl, 'url')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded transition-colors whitespace-nowrap shrink-0"
              >
                {copiedId === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'url' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {/* API Key Input Bar */}
            <div className="pt-1 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  <span>API Key</span>
                  <span className="text-slate-400 font-normal">
                    ({activeEndpoint.authRequired ? 'required for this route' : 'optional for public route'})
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs">
                    <button
                      type="button"
                      onClick={() => setKeyLocation('header')}
                      className={`px-2 py-1 rounded transition-colors whitespace-nowrap ${
                        keyLocation === 'header'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Header
                    </button>
                    <button
                      type="button"
                      onClick={() => setKeyLocation('query')}
                      className={`px-2 py-1 rounded transition-colors whitespace-nowrap ${
                        keyLocation === 'query'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Query ?apikey=
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateSandboxKey}
                    disabled={generatingKey}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>{generatingKey ? 'Creating...' : 'Create Test Key'}</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={activeApiKey}
                onChange={(e) => onApiKeyChange(e.target.value)}
                placeholder="Paste rg_live_... or click Create Test Key"
                className="w-full px-3 py-2 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Parameters vs Snippets Segmented Tabs */}
            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-4">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveTab('params')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'params'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Parameters & Body
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('snippets')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeTab === 'snippets'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Code Snippets
                  </button>
                </div>
              </div>

              {activeTab === 'params' ? (
                <div className="space-y-4">
                  {activeEndpoint.parameters.length > 0 && (
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
                            <th className="py-2 px-3 font-medium">Parameter</th>
                            <th className="py-2 px-3 font-medium">Value</th>
                            <th className="py-2 px-3 font-medium hidden sm:table-cell">Description</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                          {activeEndpoint.parameters.map((param) => (
                            <tr key={`${param.location}-${param.name}`}>
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                                  {param.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {param.location} · {param.type}
                                  {param.required ? ' · required' : ''}
                                </div>
                              </td>
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="text"
                                  value={paramValues[param.name] ?? ''}
                                  onChange={(e) =>
                                    setParamValues((prev) => ({ ...prev, [param.name]: e.target.value }))
                                  }
                                  placeholder={param.defaultValue || `Enter ${param.name}`}
                                  className="w-full min-w-[160px] px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                                />
                              </td>
                              <td className="py-2.5 px-3 align-top text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                                {param.description || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {(activeEndpoint.method === 'POST' || activeEndpoint.method === 'PUT') && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        JSON Request Body
                      </label>
                      <textarea
                        rows={6}
                        value={bodyInput}
                        onChange={(e) => setBodyInput(e.target.value)}
                        spellCheck={false}
                        className="w-full p-3 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  )}

                  {activeEndpoint.parameters.length === 0 &&
                    activeEndpoint.method !== 'POST' &&
                    activeEndpoint.method !== 'PUT' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        This endpoint accepts requests without additional query parameters.
                      </p>
                    )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs">
                      {(['curl', 'js', 'python'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => setSnippetLang(lang)}
                          className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap ${
                            snippetLang === lang
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {lang === 'curl' ? 'cURL' : lang === 'js' ? 'JavaScript' : 'Python'}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(codeSnippet, 'snippet')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-md border border-slate-200 dark:border-slate-700 transition-colors"
                    >
                      {copiedId === 'snippet' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'snippet' ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>

                  <pre className="p-3.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed">
                    <code>{codeSnippet}</code>
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Response Inspector Surface */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {result ? 'Live Response' : 'Example Response'}
                </h3>

                {result && (
                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        result.status >= 200 && result.status < 300
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : result.status >= 400 && result.status < 500
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {result.status >= 200 && result.status < 300 ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5" />
                      )}
                      {result.status} {result.statusText}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="text-slate-600 dark:text-slate-400">{result.durationMs} ms</span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="text-slate-600 dark:text-slate-400">{result.byteSize} B</span>
                  </div>
                )}
              </div>

              {(result?.bodyText || activeEndpoint.exampleResponse) && (
                <button
                  type="button"
                  onClick={() => handleCopy(result?.bodyText || activeEndpoint.exampleResponse || '', 'response')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-md border border-slate-200 dark:border-slate-700 transition-colors"
                >
                  {copiedId === 'response' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId === 'response' ? 'Copied' : 'Copy JSON'}</span>
                </button>
              )}
            </div>

            {requestError && (
              <div className="m-4 px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{requestError}</span>
              </div>
            )}

            <div className="p-4">
              <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto max-h-[400px] leading-relaxed">
                <code>
                  {result
                    ? result.bodyText
                    : activeEndpoint.exampleResponse || 'Click "Send Request" to inspect the live response.'}
                </code>
              </pre>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
