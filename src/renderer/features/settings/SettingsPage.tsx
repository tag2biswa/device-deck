import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type { EnvironmentCapabilities } from '../../../shared/types/device';

interface Props {
  capabilities: EnvironmentCapabilities | null;
  onRefresh: () => void;
}

export function SettingsPage({ capabilities, onRefresh }: Props) {
  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">Settings &amp; Toolchain Diagnostics</h1>
          <p className="text-xs text-slate-400">
            Detected host capabilities, dynamic binary resolution, and platform integration status
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Re-probe Toolchain
        </button>
      </div>

      {!capabilities ? (
        <div className="text-sm text-slate-400">Probing host environment...</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200">Host &amp; Android Toolchain</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">OS / Architecture</span>
                <span className="font-mono text-slate-200">{capabilities.os} · {capabilities.arch}</span>
              </div>
              <div className="flex justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Node / Electron</span>
                <span className="font-mono text-slate-200">
                  {capabilities.nodeVersion} {capabilities.electronVersion ? `· Electron ${capabilities.electronVersion}` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="flex items-center gap-1.5 text-slate-300">
                  {capabilities.adb.available ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-rose-400" />}
                  Android ADB
                </span>
                <span className="font-mono text-slate-400">{capabilities.adb.executablePath ?? capabilities.adb.error ?? 'Missing'}</span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="flex items-center gap-1.5 text-slate-300">
                  {capabilities.scrcpy.available ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-amber-400" />}
                  scrcpy
                </span>
                <span className="font-mono text-slate-400">{capabilities.scrcpy.executablePath ?? 'Not installed'}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200">Apple / iOS Toolchain</h2>
            <div className="space-y-2 text-xs">
              {[
                { label: 'libimobiledevice (idevice_id)', ok: capabilities.ios.ideviceIdAvailable },
                { label: 'ideviceinfo', ok: capabilities.ios.ideviceInfoAvailable },
                { label: 'idevicepair', ok: capabilities.ios.idevicePairAvailable },
                { label: 'idevicescreenshot', ok: capabilities.ios.ideviceScreenshotAvailable },
                { label: 'idevicesyslog', ok: capabilities.ios.ideviceSyslogAvailable },
                { label: 'Xcode simctl', ok: capabilities.ios.simctlAvailable },
                { label: 'Xcode devicectl', ok: capabilities.ios.devicectlAvailable }
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    {item.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-amber-400" />}
                    {item.label}
                  </span>
                  <span className="font-mono text-slate-400">{item.ok ? 'Available' : 'Missing'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
