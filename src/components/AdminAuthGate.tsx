import { useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AdminStatus } from '../types/api';

interface AdminAuthGateProps {
  status: AdminStatus;
  onAuthenticated: (token: string, nextStatus: AdminStatus) => void;
}

export function AdminAuthGate({ status, onAuthenticated }: AdminAuthGateProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isClaimMode = !status.configured;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (isClaimMode) {
      if (password.length < 8) {
        setError('Choose a password with at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isClaimMode ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(data.token, data.status);
    } catch {
      setError('Unable to reach server. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-md mx-auto mt-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0">
          {isClaimMode ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {isClaimMode ? 'Set Up Server Admin Password' : 'Admin Sign-In Required'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isClaimMode
              ? 'Claim server control to add endpoints and generate API keys.'
              : status.envOverride
                ? 'Verify using the configured ADMIN_PASSCODE secret.'
                : 'Enter your server admin password to unlock management tools.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 px-3 py-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            {isClaimMode ? 'New Admin Password' : 'Admin Password'}
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isClaimMode ? 'Minimum 8 characters' : 'Enter admin password'}
            required
            autoFocus
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {isClaimMode && (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Confirm Password
            </label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              required
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap"
        >
          <KeyRound className="w-4 h-4" />
          <span>{submitting ? 'Verifying...' : isClaimMode ? 'Save Password & Unlock' : 'Unlock Console'}</span>
        </button>
      </form>
    </div>
  );
}
