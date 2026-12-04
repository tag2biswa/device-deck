import { Columns2, Copy, RefreshCw, RotateCw, ServerCrash, Wifi } from 'lucide-react';
import { useState } from 'react';
import type { ManagedDevice } from '../../../shared/types/device';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  onRefresh: () => void;
  onSelectAndroid: (id: string) => void;
  onOpenWorkspace: () => void;
}

export function DeviceManagerPage({ devices, onRefresh, onSelectAndroid, onOpenWorkspace }: Props) {
  const [hostPort, setHostPort] = useState('');
  const [pairingCode, setPairingCode] = useState('');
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

  const handlePair = async () => {
    if (!hostPort.trim() || !pairingCode.trim()) return;
    setBusy(true);
    try {
      const res = await getAutolabApi().pairAndroidWifi({
        hostPort: hostPort.trim(),
        pairingCode: pairingCode.trim()
      });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) setPairingCode('');
      onRefresh();
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : 'Pair failed' });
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
            Real-time USB &amp; TCP/IP ADB fleet management, pairing, reconnect, and ADB server controls
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={async () => {
              setBusy(true);
              try {
                const res = await getAutolabApi().restartAdbServer();
                setFeedback({ ok: res.ok, text: res.message });
                onRefresh();
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
          >
            <ServerCrash className="h-3.5 w-3.5" />
            Restart ADB Server
          </button>
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Wi-Fi ADB Connect & Pair */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Wifi className="h-4 w-4 text-cyan-400" />
          ADB over Wi-Fi (Connect &amp; Pair)
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={hostPort}
            onChange={(e) => setHostPort(e.target.value)}
            placeholder="192.168.1.42:5555"
            className="w-60 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-blue-500"
          />
          <button
            onClick={() => void handleConnect()}
            disabled={busy || !hostPort.trim()}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            Connect
          </button>
          <input
            type="text"
            value={pairingCode}
            onChange={(e) => setPairingCode(e.target.value)}
            placeholder="6-digit pair code"
            className="w-36 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-xs text-slate-100 outline-none focus:border-blue-500"
          />
          <button
            onClick={() => void handlePair()}
            disabled={busy || !hostPort.trim() || !pairingCode.trim()}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            Pair
          </button>
        </div>
        {feedback && (
          <div className={`mt-2 text-xs ${feedback.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {feedback.text}
          </div>
        )}
      </div>

      {/* Detailed Device Cards / Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-4 py-3">Device &amp; Manufacturer</th>
              <th className="px-4 py-3">Serial / ID</th>
              <th className="px-4 py-3">OS / SDK / Resolution</th>
              <th className="px-4 py-3">Fingerprint</th>
              <th className="px-4 py-3">Transport</th>
              <th className="px-4 py-3">State</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {devices.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                  No Android or iOS devices discovered. Connect hardware via USB or use ADB over Wi-Fi above.
                </td>
              </tr>
            ) : (
              devices.map((d) => (
                <tr key={d.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-100">{d.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {d.platform.toUpperCase()} · {d.manufacturer ?? 'Unknown Mfg'} · {d.model}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    <div className="inline-flex items-center gap-1.5">
                      <span>{d.serial}</span>
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(d.serial);
                          setFeedback({ ok: true, text: `Copied serial ${d.serial}` });
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                        title="Copy serial number"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    <div>{d.osVersion ?? '—'} {d.sdkVersion ? `(SDK ${d.sdkVersion})` : ''}</div>
                    <div className="text-[11px] text-slate-400">{d.resolution ?? '—'}</div>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 font-mono text-[11px] text-slate-400" title={d.buildFingerprint}>
                    {d.buildFingerprint ?? '—'}
                  </td>
                  <td className="px-4 py-3 font-mono uppercase text-slate-300">{d.connectionType}</td>
                  <td className="px-4 py-3">
                    <StatusPill state={d.connectionState} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {d.platform === 'android' && (
                        <>
                          <button
                            onClick={() => {
                              onSelectAndroid(d.id);
                              onOpenWorkspace();
                            }}
                            className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-500/15 px-2 py-1 text-[11px] text-blue-200 hover:bg-blue-500/25"
                          >
                            <Columns2 className="h-3 w-3" /> Workspace
                          </button>
                          <button
                            onClick={async () => {
                              const res = await getAutolabApi().reconnectAndroidDevice(d.id);
                              setFeedback({ ok: res.ok, text: res.message });
                              onRefresh();
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700"
                            title="Reconnect device"
                          >
                            <RotateCw className="h-3 w-3" /> Reconnect
                          </button>
                          {d.connectionType === 'wifi' && (
                            <button
                              onClick={async () => {
                                const res = await getAutolabApi().disconnectAndroidWifi(d.serial);
                                setFeedback({ ok: res.ok, text: res.message });
                                onRefresh();
                              }}
                              className="rounded border border-rose-500/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15"
                            >
                              Disconnect
                            </button>
                          )}
                        </>
                      )}
                    </div>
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
