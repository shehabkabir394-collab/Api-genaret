import { useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, KeyRound, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { AdminEndpoint, ApiKeyRecord } from '../types/api';

interface ApiKeysViewProps {
  keys: ApiKeyRecord[];
  endpoints: AdminEndpoint[];
  loading: boolean;
  adminToken: string;
  onRefresh: () => Promise<void>;
  onUseKeyInTester: (rawKey: string) => void;
}

export function ApiKeysView({
  keys,
  endpoints,
  loading,
  adminToken,
  onRefresh,
  onUseKeyInTester,
}: ApiKeysViewProps) {
  const [name, setName] = useState('');
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60);
  const [expiresInDays, setExpiresInDays] = useState<number>(0);
  const [scopeMode, setScopeMode] = useState<'all' | 'selected'>('all');
  const [selectedEndpointIds, setSelectedEndpointIds] = useState<string[]>([]);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [newlyCreatedRecord, setNewlyCreatedRecord] = useState<ApiKeyRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedPack, setCopiedPack] = useState(false);

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/admin/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name,
          rateLimitPerMin,
          expiresInDays: expiresInDays > 0 ? expiresInDays : undefined,
          allowedEndpointIds: scopeMode === 'selected' ? selectedEndpointIds : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to generate API key.');
        return;
      }
      setNewlyCreatedKey(data.rawKey);
      setNewlyCreatedRecord(data.key ?? null);
      setName('');
      setSelectedEndpointIds([]);
      setScopeMode('all');
      await onRefresh();
    } catch {
      setError('Network error while creating API key.');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(k: ApiKeyRecord) {
    await fetch(`/api/admin/keys/${k.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ active: !k.active }),
    });
    await onRefresh();
  }

  async function handleDelete(id: string) {
    await fetch(`/api/admin/keys/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    await onRefresh();
  }

  async function copyNewKey() {
    if (!newlyCreatedKey) return;
    try {
      await navigator.clipboard.writeText(newlyCreatedKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked
    }
  }

  async function copyClientPack() {
    if (!newlyCreatedKey) return;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const clientName = newlyCreatedRecord?.name || 'Client';
    const rateText =
      !newlyCreatedRecord || newlyCreatedRecord.rateLimitPerMin === 0
        ? 'Unlimited req/min'
        : `${newlyCreatedRecord.rateLimitPerMin} req/min`;
    const expiryText = newlyCreatedRecord?.expiresAt
      ? new Date(newlyCreatedRecord.expiresAt).toLocaleDateString()
      : 'Never';
    const pack = [
      `MovieBox API — Client Access Pack`,
      `Client: ${clientName}`,
      `Quota: ${rateText} | Expiry: ${expiryText}`,
      `API Key: ${newlyCreatedKey}`,
      `Base URL: ${origin}`,
      `Live Tester Portal: ${origin}/tester`,
      `Auth Header: x-api-key: ${newlyCreatedKey}`,
      `Instant Test Link: ${origin}/api/v1/home?apiKey=${newlyCreatedKey}`,
      ``,
      `Available Endpoints (/api/v1/*):`,
      `• Core: /home · /search?q=Inception · /suggest?q=Squid`,
      `• Discovery: /trending · /ranking · /hot-search · /filter · /filter-options · /platform?platform=Netflix · /upcoming`,
      `• Media: /details?title=Inception · /stream?title=Inception&se=0&ep=0 · /captions?title=Inception · /related · /comments · /staff?staffId=...`,
      `• Sports & Utility: /sports/matches · /sports/leagues · /bottom-tabs · /app-info · /status`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(pack);
      setCopiedPack(true);
      setTimeout(() => setCopiedPack(false), 1500);
    } catch {
      // Clipboard blocked
    }
  }

  function toggleEndpointScope(id: string) {
    setSelectedEndpointIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  return (
    <div className="space-y-6">
      {/* Create API Key Form */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
          Generate Server API Key
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Issued keys are hashed with SHA-256 on the server and enforced across all /api/v1/* endpoints.
        </p>

        {error && (
          <div className="mb-4 px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleCreateKey} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Key Label / Client Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mobile Client Production"
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Rate Limit (req / min)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={rateLimitPerMin}
                onChange={(e) => setRateLimitPerMin(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Expiration
              </label>
              <select
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value={0}>Never</option>
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={365}>1 year</option>
              </select>
            </div>

            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={creating}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{creating ? 'Creating...' : 'Create Key'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Endpoint Access:</span>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="radio"
                name="scope"
                checked={scopeMode === 'all'}
                onChange={() => setScopeMode('all')}
              />
              <span>All Endpoints</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="radio"
                name="scope"
                checked={scopeMode === 'selected'}
                onChange={() => setScopeMode('selected')}
              />
              <span>Specific Endpoints Only</span>
            </label>
          </div>

          {scopeMode === 'selected' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
              {endpoints.map((ep) => (
                <label
                  key={ep.id}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <input
                    type="checkbox"
                    checked={selectedEndpointIds.includes(ep.id)}
                    onChange={() => toggleEndpointScope(ep.id)}
                  />
                  <span className="font-mono text-slate-700 dark:text-slate-200 truncate">
                    /api/v1/{ep.slug}
                  </span>
                </label>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* Newly Created Key One-Time Reveal */}
      {newlyCreatedKey && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                API Key Created — Copy It Now
              </h3>
              <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
                For security, the full plaintext key is only shown once right after creation.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:underline"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-emerald-200 dark:border-emerald-800 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
              {newlyCreatedKey}
            </code>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={copyNewKey}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Key'}</span>
              </button>
              <button
                type="button"
                onClick={copyClientPack}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 whitespace-nowrap"
              >
                {copiedPack ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedPack ? 'Pack Copied' : 'Copy Client Pack'}</span>
              </button>
              <button
                type="button"
                onClick={() => onUseKeyInTester(newlyCreatedKey)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40 whitespace-nowrap"
              >
                <span>Test in /tester</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keys Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            ))}
          </div>
        ) : keys.length === 0 ? (
          <div className="p-10 text-center">
            <KeyRound className="w-8 h-8 text-slate-400 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
              No API Keys Issued Yet
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Use the form above to generate your first server API key.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Key Prefix</th>
                  <th className="py-3 px-4 font-medium">Scope</th>
                  <th className="py-3 px-4 font-medium text-right">Limit</th>
                  <th className="py-3 px-4 font-medium text-right">Calls</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{k.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {k.isSandbox ? 'Sandbox (24h)' : 'Permanent Key'}
                        {k.expiresAt ? ` · Expires ${new Date(k.expiresAt).toLocaleDateString()}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {k.keyPrefix}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">
                      {k.allowedEndpointIds.length === 0
                        ? 'All endpoints'
                        : `${k.allowedEndpointIds.length} scoped`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {k.rateLimitPerMin === 0 ? 'Unlimited' : `${k.rateLimitPerMin}/min`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                      {k.totalCalls}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          k.active
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {k.active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(k)}
                          title={k.active ? 'Pause Key' : 'Resume Key'}
                          className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {k.active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(k.id)}
                          title="Revoke Key"
                          className="p-1.5 rounded text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
