import { Save, Sliders } from 'lucide-react';
import { useState } from 'react';
import type { DiagnosticSettingsConfig, LogBufferType } from '../../../shared/types/diagnostics';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  settings: DiagnosticSettingsConfig;
  onUpdated: (next: DiagnosticSettingsConfig) => void;
  onBanner: (msg: string) => void;
}

const BUFFERS: LogBufferType[] = ['main', 'system', 'events', 'crash', 'radio', 'kernel'];

export function DiagnosticSettingsTab({ settings, onUpdated, onBanner }: Props) {
  const [maxMemoryLogs, setMaxMemoryLogs] = useState(settings.maxMemoryLogs);
  const [maxLogFileSizeMb, setMaxLogFileSizeMb] = useState(settings.maxLogFileSizeMb);
  const [sessionRetentionDays, setSessionRetentionDays] = useState(settings.sessionRetentionDays);
  const [defaultBuffers, setDefaultBuffers] = useState<LogBufferType[]>(settings.defaultBuffers);
  const [autoDetectEvents, setAutoDetectEvents] = useState(settings.autoDetectEvents);
  const [autoAttachDeviceEvents, setAutoAttachDeviceEvents] = useState(settings.autoAttachDeviceEvents);
  const [carplayTagsText, setCarplayTagsText] = useState(settings.carplayCustomTags.join(', '));

  const toggleBuffer = (b: LogBufferType) => {
    setDefaultBuffers((prev) => (prev.includes(b) ? (prev.length > 1 ? prev.filter((x) => x !== b) : prev) : [...prev, b]));
  };

  const handleSave = async () => {
    const carplayCustomTags = carplayTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const next = await getAutolabApi().updateDiagnosticSettings({
      maxMemoryLogs,
      maxLogFileSizeMb,
      sessionRetentionDays,
      defaultBuffers,
      autoDetectEvents,
      autoAttachDeviceEvents,
      carplayCustomTags
    });
    onUpdated(next);
    onBanner('Saved Phase 3 diagnostic settings to SQLite.');
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-3xl rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-4 text-xs">
        <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
          <Sliders className="h-4 w-4 text-cyan-400" />
          <h2 className="text-sm font-bold text-slate-100">Diagnostic Engine & Retention Settings</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="space-y-1">
            <span className="text-slate-300">Max In-Memory Logs</span>
            <input
              type="number"
              min={1000}
              max={100000}
              step={1000}
              value={maxMemoryLogs}
              onChange={(e) => setMaxMemoryLogs(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
            />
          </label>

          <label className="space-y-1">
            <span className="text-slate-300">Max Session Log Artifact (MB)</span>
            <input
              type="number"
              min={5}
              max={500}
              value={maxLogFileSizeMb}
              onChange={(e) => setMaxLogFileSizeMb(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
            />
          </label>

          <label className="space-y-1">
            <span className="text-slate-300">Session Retention (Days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={sessionRetentionDays}
              onChange={(e) => setSessionRetentionDays(Number(e.target.value))}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="text-slate-300 font-medium">Default Logcat Buffers</div>
          <div className="flex flex-wrap gap-2">
            {BUFFERS.map((b) => (
              <label
                key={b}
                className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono"
              >
                <input type="checkbox" checked={defaultBuffers.includes(b)} onChange={() => toggleBuffer(b)} />
                {b}
              </label>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="font-medium text-slate-300">
            Configurable OEM CarPlay Tags / Services (comma-separated)
          </span>
          <input
            value={carplayTagsText}
            onChange={(e) => setCarplayTagsText(e.target.value)}
            placeholder="e.g. OemCarPlayService, AirPlayDaemon, AppleProjectionHal, ipod_out"
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs"
          />
          <p className="text-[11px] text-slate-400">
            CarPlay logs vary by Tier-1 / OEM HU vendor. Custom tags entered here are dynamically merged into CarPlay diagnostic filters.
          </p>
        </label>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-slate-200">
            <input type="checkbox" checked={autoDetectEvents} onChange={(e) => setAutoDetectEvents(e.target.checked)} />
            Enable automatic Event Detection Engine during live Logcat streaming
          </label>
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={autoAttachDeviceEvents}
              onChange={(e) => setAutoAttachDeviceEvents(e.target.checked)}
            />
            Automatically record USB/Wi-Fi device connect &amp; disconnect events into active Diagnostic Sessions
          </label>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
