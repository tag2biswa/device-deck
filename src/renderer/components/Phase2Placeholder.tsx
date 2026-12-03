import { Construction } from 'lucide-react';

interface Props {
  title: string;
  phaseLabel: string;
  description: string;
  plannedItems: string[];
}

export function Phase2Placeholder({ title, phaseLabel, description, plannedItems }: Props) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-xl rounded-xl border border-slate-800 bg-slate-900/70 p-6 shadow-xl">
        <div className="mb-3 flex items-center gap-2.5 text-amber-300">
          <Construction className="h-5 w-5" />
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold">
            {phaseLabel}
          </span>
        </div>
        <h2 className="text-lg font-semibold text-slate-100">{title}</h2>
        <p className="mt-1.5 text-sm text-slate-400">{description}</p>
        <div className="mt-4 border-t border-slate-800 pt-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Scheduled Capabilities
          </div>
          <ul className="space-y-1.5 text-sm text-slate-300">
            {plannedItems.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
