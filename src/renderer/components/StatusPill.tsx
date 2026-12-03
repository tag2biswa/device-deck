import type { ConnectionState } from '../../shared/types/device';

const STATE_STYLES: Record<ConnectionState, string> = {
  online: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  offline: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  unauthorized: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  unpaired: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  error: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
};

export function StatusPill({ state, label }: { state: ConnectionState; label?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${STATE_STYLES[state]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label ?? state}
    </span>
  );
}
