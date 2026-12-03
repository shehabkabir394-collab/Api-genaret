import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Code2,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AdminEndpoint,
  EndpointMode,
  EndpointParam,
  HttpMethod,
} from '../types/api';
import { MethodLabel } from './MethodLabel';

interface EndpointsStudioViewProps {
  endpoints: AdminEndpoint[];
  loading: boolean;
  adminToken: string;
  onRefresh: () => Promise<void>;
  onTestEndpoint: (id: string) => void;
}

const DEFAULT_JS_TEMPLATE = `// Paste or write your endpoint logic here.
// Available: req.query, req.body, req.method, helpers.uuid(), helpers.sha256(), helpers.safeFetch()
async function handler(req, helpers) {
  const input = req.query.name || req.body?.name || 'developer';
  return {
    ok: true,
    greeting: \`Hello, \${input}!\`,
    requestId: helpers.uuid(),
    timestamp: new Date().toISOString()
  };
}`;

const CODE_TEMPLATES: { label: string; code: string }[] = [
  {
    label: 'JSON Processor',
    code: `async function handler(req, helpers) {
  const text = req.query.text || req.body?.text || '';
  if (!text) {
    return { status: 400, data: { error: 'text parameter is required' } };
  }
  return {
    ok: true,
    length: text.length,
    uppercase: text.toUpperCase(),
    hash: helpers.sha256(text)
  };
}`,
  },
  {
    label: 'External API Wrapper',
    code: `async function handler(req, helpers) {
  const query = encodeURIComponent(req.query.q || 'node');
  const res = await helpers.safeFetch(\`https://api.github.com/search/repositories?q=\${query}&per_page=3\`);
  if (!res.ok) {
    return { status: res.status, data: { error: 'Upstream request failed' } };
  }
  const items = (res.json?.items || []).map(repo => ({
    name: repo.full_name,
    stars: repo.stargazers_count,
    url: repo.html_url
  }));
  return { count: items.length, items };
}`,
  },
];

interface EditorFormState {
  id: string | null;
  name: string;
  slug: string;
  method: HttpMethod;
  category: string;
  description: string;
  authRequired: boolean;
  enabled: boolean;
  mode: EndpointMode;
  sourceCode: string;
  upstreamUrl: string;
  staticPayload: string;
  exampleBody: string;
  exampleResponse: string;
  parameters: EndpointParam[];
}

function createEmptyForm(): EditorFormState {
  return {
    id: null,
    name: '',
    slug: '',
    method: 'GET',
    category: 'Custom',
    description: '',
    authRequired: true,
    enabled: true,
    mode: 'sandbox_js',
    sourceCode: DEFAULT_JS_TEMPLATE,
    upstreamUrl: '',
    staticPayload: '{\n  "ok": true,\n  "message": "Hello {{query.name}}"\n}',
    exampleBody: '{\n  "name": "RouteGate"\n}',
    exampleResponse: '{\n  "ok": true\n}',
    parameters: [
      {
        name: 'name',
        location: 'query',
        type: 'string',
        required: false,
        defaultValue: 'world',
        description: 'Input parameter',
      },
    ],
  };
}

export function EndpointsStudioView({
  endpoints,
  loading,
  adminToken,
  onRefresh,
  onTestEndpoint,
}: EndpointsStudioViewProps) {
  const [search, setSearch] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<EditorFormState>(createEmptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return endpoints;
    return endpoints.filter(
      (ep) =>
        ep.name.toLowerCase().includes(q) ||
        ep.slug.toLowerCase().includes(q) ||
        ep.category.toLowerCase().includes(q),
    );
  }, [endpoints, search]);

  function openCreate() {
    setError(null);
    setForm(createEmptyForm());
    setEditorOpen(true);
  }

  function openEdit(ep: AdminEndpoint) {
    setError(null);
    setForm({
      id: ep.id,
      name: ep.name,
      slug: ep.slug,
      method: ep.method,
      category: ep.category,
      description: ep.description,
      authRequired: ep.authRequired,
      enabled: ep.enabled,
      mode: ep.mode,
      sourceCode: ep.sourceCode || DEFAULT_JS_TEMPLATE,
      upstreamUrl: ep.upstreamUrl || '',
      staticPayload: ep.staticPayload || '{\n  "ok": true\n}',
      exampleBody: ep.exampleBody || '{}',
      exampleResponse: ep.exampleResponse || '{}',
      parameters: ep.parameters.map((p) => ({ ...p })),
    });
    setEditorOpen(true);
  }

  function addParameter() {
    setForm((prev) => ({
      ...prev,
      parameters: [
        ...prev.parameters,
        {
          name: '',
          location: 'query',
          type: 'string',
          required: false,
          defaultValue: '',
          description: '',
        },
      ],
    }));
  }

  function updateParameter(index: number, patch: Partial<EndpointParam>) {
    setForm((prev) => ({
      ...prev,
      parameters: prev.parameters.map((p, idx) => (idx === index ? { ...p, ...patch } : p)),
    }));
  }

  function removeParameter(index: number) {
    setForm((prev) => ({
      ...prev,
      parameters: prev.parameters.filter((_, idx) => idx !== index),
    }));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const isEdit = Boolean(form.id);
      const url = isEdit ? `/api/admin/endpoints/${form.id}` : '/api/admin/endpoints';
      const method = isEdit ? 'PUT' : 'POST';

      const payload = {
        name: form.name,
        slug: form.slug,
        method: form.method,
        category: form.category,
        description: form.description,
        authRequired: form.authRequired,
        enabled: form.enabled,
        mode: form.mode,
        sourceCode: form.mode === 'sandbox_js' ? form.sourceCode : undefined,
        upstreamUrl: form.mode === 'proxy' ? form.upstreamUrl : undefined,
        staticPayload: form.mode === 'static_json' ? form.staticPayload : undefined,
        exampleBody: form.exampleBody,
        exampleResponse: form.exampleResponse,
        parameters: form.parameters.filter((p) => p.name.trim().length > 0),
      };

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save endpoint.');
        return;
      }
      setEditorOpen(false);
      await onRefresh();
    } catch {
      setError('Failed to save endpoint.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleEnabled(ep: AdminEndpoint) {
    try {
      await fetch(`/api/admin/endpoints/${ep.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ enabled: !ep.enabled }),
      });
      await onRefresh();
    } catch {
      // Ignore transient error
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await fetch(`/api/admin/endpoints/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      await onRefresh();
    } finally {
      setDeletingId(null);
    }
  }

  if (editorOpen) {
    const isNative = form.mode === 'native';
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {form.id ? `Edit Endpoint: ${form.name}` : 'Add New API Endpoint'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Registered endpoints go live immediately under /api/v1/{form.slug || 'your-slug'} and appear in /tester.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditorOpen(false)}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Endpoint Name
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name: nextName,
                    slug:
                      prev.id || prev.slug
                        ? prev.slug
                        : nextName
                            .toLowerCase()
                            .replace(/[^a-z0-9\s-]/g, '')
                            .trim()
                            .replace(/\s+/g, '-'),
                  }));
                }}
                placeholder="e.g. Video Metadata Lookup"
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                HTTP Method
              </label>
              <select
                value={form.method}
                disabled={isNative}
                onChange={(e) => setForm((prev) => ({ ...prev, method: e.target.value as HttpMethod }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <input
                type="text"
                value={form.category}
                onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                placeholder="Utilities"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Route Slug (served at /api/v1/...)
              </label>
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
                <span className="px-3 py-2 text-xs font-mono text-slate-500 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800 shrink-0">
                  /api/v1/
                </span>
                <input
                  type="text"
                  value={form.slug}
                  disabled={isNative}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9/-]/g, '-'),
                    }))
                  }
                  placeholder="my-endpoint"
                  required
                  className="w-full px-3 py-2 text-sm font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Short Description
              </label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Describe what this endpoint returns..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 py-2">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.authRequired}
                onChange={(e) => setForm((prev) => ({ ...prev, authRequired: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Require API Key (x-api-key / ?apikey=)</span>
            </label>

            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Endpoint Enabled</span>
            </label>
          </div>

          {/* Execution Mode & Source Code */}
          {!isNative && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Endpoint Implementation
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Paste JavaScript handler code, proxy an existing service URL, or serve template JSON.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
                  {(
                    [
                      { id: 'sandbox_js', label: 'JS Source Code' },
                      { id: 'proxy', label: 'Upstream Proxy' },
                      { id: 'static_json', label: 'Template JSON' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, mode: m.id }))}
                      className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                        form.mode === m.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {form.mode === 'sandbox_js' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      handler(req, helpers) · timeout 3000ms
                    </span>
                    <div className="flex items-center gap-2">
                      {CODE_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => setForm((prev) => ({ ...prev, sourceCode: tpl.code }))}
                          className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Load {tpl.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={12}
                    value={form.sourceCode}
                    onChange={(e) => setForm((prev) => ({ ...prev, sourceCode: e.target.value }))}
                    spellCheck={false}
                    className="w-full p-3.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed"
                  />
                </div>
              )}

              {form.mode === 'proxy' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Upstream Target URL (https://...)
                  </label>
                  <input
                    type="url"
                    value={form.upstreamUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, upstreamUrl: e.target.value }))}
                    placeholder="https://api.example.com/v1/resource"
                    required
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {form.mode === 'static_json' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    JSON Response Template (supports {'{{query.param}}'} and {'{{body.field}}'})
                  </label>
                  <textarea
                    rows={8}
                    value={form.staticPayload}
                    onChange={(e) => setForm((prev) => ({ ...prev, staticPayload: e.target.value }))}
                    spellCheck={false}
                    className="w-full p-3.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100"
                  />
                </div>
              )}
            </div>
          )}

          {/* Parameters Schema Builder */}
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tester Parameters
              </h3>
              <button
                type="button"
                onClick={addParameter}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Parameter</span>
              </button>
            </div>

            {form.parameters.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No query or header parameters defined.
              </p>
            ) : (
              <div className="space-y-2">
                {form.parameters.map((param, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
                  >
                    <input
                      type="text"
                      value={param.name}
                      onChange={(e) => updateParameter(idx, { name: e.target.value })}
                      placeholder="name"
                      className="md:col-span-3 px-2.5 py-1.5 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <select
                      value={param.location}
                      onChange={(e) =>
                        updateParameter(idx, { location: e.target.value as EndpointParam['location'] })
                      }
                      className="md:col-span-2 px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="query">query</option>
                      <option value="header">header</option>
                    </select>
                    <input
                      type="text"
                      value={param.defaultValue}
                      onChange={(e) => updateParameter(idx, { defaultValue: e.target.value })}
                      placeholder="default value"
                      className="md:col-span-3 px-2.5 py-1.5 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <input
                      type="text"
                      value={param.description}
                      onChange={(e) => updateParameter(idx, { description: e.target.value })}
                      placeholder="description"
                      className="md:col-span-3 px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <div className="md:col-span-1 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => removeParameter(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        aria-label="Remove parameter"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
            >
              {saving ? 'Saving...' : form.id ? 'Save Changes' : 'Publish Endpoint'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter registered endpoints..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Endpoint</span>
        </button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-14 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <Code2 className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
            No Endpoints Found
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
            Paste your endpoint source code or connect an upstream API URL to publish it immediately.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Plus className="w-4 h-4" />
            <span>Add First Endpoint</span>
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Endpoint</th>
                  <th className="py-3 px-4 font-medium">Route</th>
                  <th className="py-3 px-4 font-medium">Mode</th>
                  <th className="py-3 px-4 font-medium text-right">Calls</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {filtered.map((ep) => (
                  <tr key={ep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{ep.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {ep.category} · {ep.authRequired ? 'Key Required' : 'Public'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 font-mono text-xs">
                        <MethodLabel method={ep.method} />
                        <span className="text-slate-700 dark:text-slate-300">/api/v1/{ep.slug}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {ep.mode === 'native'
                        ? 'Built-in Native'
                        : ep.mode === 'sandbox_js'
                          ? 'JS Source'
                          : ep.mode === 'proxy'
                            ? 'Upstream Proxy'
                            : 'Template JSON'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {ep.totalCalls}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleToggleEnabled(ep)}
                        className={`text-xs font-medium ${
                          ep.enabled
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {ep.enabled ? 'Active' : 'Disabled'}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onTestEndpoint(ep.id)}
                          title="Open in Tester"
                          className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(ep)}
                          title="Edit Endpoint"
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {ep.mode !== 'native' && (
                          <button
                            type="button"
                            disabled={deletingId === ep.id}
                            onClick={() => handleDelete(ep.id)}
                            title="Delete Endpoint"
                            className="p-1.5 rounded text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
