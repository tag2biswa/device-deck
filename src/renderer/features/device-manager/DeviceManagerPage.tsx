import { RefreshCw, Wifi } from 'lucide-react';
import { useState } from 'react';
import type { ManagedDevice } from '../../../shared/types/device';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  onRefresh: () => void;
}

export function DeviceManagerPage({ devices, onRefresh }: Props) {
  const [hostPort, setHostPort] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleConnect = async () => {
    if (!hostPort.trim()) return;
    setBusy(true);
    try {
      const res = await getAutolabApi().connectAndroidWifi({ hostPort: hostPort.trim() });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) setHostPort('');
      onRefresh();
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Connect failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (target: string) => {
    setBusy(true);
    try {
      const res = await getAutolabApi().disconnectAndroidWifi(target);
      setFeedback({ ok: res.ok, text: res.message });
      onRefresh();
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Disconnect failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">Device Manager</h1>
          <p className="text-xs text-slate-400">
            USB and Wi-Fi ADB device discovery, iPhone capability detection, and connection state monitoring
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Devices
        </button>
      </div>

      {/* Wi-Fi ADB Connect */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Wifi className="h-4 w-4 text-cyan-400" />
          ADB over Wi-Fi Connection
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={hostPort}
            onChange={(e) => setHostPort(e.target.value)}
            placeholder="192.168.1.42:5555"
            className="w-64 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-blue-500"
          />
          <button
            onClick={() => void handleConnect()}
            disabled={busy || !hostPort.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            Connect
          </button>
        </div>
        {feedback && (
          <div className={`mt-2 text-xs ${feedback.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {feedback.text}
          </div>
        )}
      </div>

      {/* Device Table */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Platform</th>
              <th className="px-4 py-3">Device Identifier</th>
              <th className="px-4 py-3">Model</th>
              <th className="px-4 py-3">OS Version</th>
              <th className="px-4 py-3">Connection Type</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {devices.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No Android or iOS devices currently discovered. Connect hardware via USB or use ADB over Wi-Fi above.
                </td>
              </tr>
            ) : (
              devices.map((d) => (
                <tr key={d.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-semibold uppercase text-slate-200">{d.platform}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">{d.serial}</td>
                  <td className="px-4 py-3 text-slate-200">{d.name}</td>
                  <td className="px-4 py-3 font-mono text-slate-300">{d.osVersion ?? '—'}</td>
                  <td className="px-4 py-3 font-mono uppercase text-slate-300">{d.connectionType}</td>
                  <td className="px-4 py-3">
                    <StatusPill state={d.connectionState} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {d.platform === 'android' && d.connectionType === 'wifi' ? (
                      <button
                        onClick={() => void handleDisconnect(d.serial)}
                        disabled={busy}
                        className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15"
                      >
                        Disconnect
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">USB Managed</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
