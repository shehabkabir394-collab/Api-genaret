import type { HttpMethod } from '../types/api';

const METHOD_STYLES: Record<HttpMethod, string> = {
  GET: 'text-emerald-700 dark:text-emerald-400',
  POST: 'text-blue-700 dark:text-blue-400',
  PUT: 'text-amber-700 dark:text-amber-400',
  DELETE: 'text-rose-700 dark:text-rose-400',
};

export function MethodLabel({ method, className = '' }: { method: HttpMethod; className?: string }) {
  return (
    <span className={`font-mono text-xs font-semibold tracking-tight shrink-0 ${METHOD_STYLES[method]} ${className}`}>
      {method}
    </span>
  );
}
