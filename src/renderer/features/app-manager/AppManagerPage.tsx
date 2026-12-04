import { Download, Eraser, Info, PackagePlus, Play, RefreshCw, Square, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AndroidAppAction, AndroidAppItem, ManagedDevice } from '../../../shared/types/device';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
}

export function AppManagerPage({ androidDevice }: Props) {
  const [apps, setApps] = useState<AndroidAppItem[]>([]);
  const [filterMode, setFilterMode] = useState<'user' | 'system' | 'all'>('user');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ pkg: string; action: 'clear-data' | 'uninstall' } | null>(null);

  const loadApps = useCallback(async () => {
    if (!hasAutolabBridge() || !androidDevice || androidDevice.connectionState !== 'online') {
      setApps([]);
      return;
    }
    setLoading(true);
    try {
      const list = await getAutolabApi().listAndroidApps(androidDevice.id, filterMode !== 'user');
      setApps(list);
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to list applications' });
    } finally {
      setLoading(false);
    }
  }, [androidDevice, filterMode]);

  useEffect(() => {
    if (!hasAutolabBridge() || !androidDevice || androidDevice.connectionState !== 'online') {
      return;
    }
    let cancelled = false;
    getAutolabApi()
      .listAndroidApps(androidDevice.id, filterMode !== 'user')
      .then((list) => {
        if (!cancelled) setApps(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to list applications' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [androidDevice, filterMode]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((a) => {
      if (filterMode === 'user' && a.isSystem) return false;
      if (filterMode === 'system' && !a.isSystem) return false;
      if (!q) return true;
      return a.packageName.toLowerCase().includes(q);
    });
  }, [apps, filterMode, search]);

  const handleInstallApks = async (paths?: string[]) => {
    if (!androidDevice) return;
    const api = getAutolabApi();
    const apkPaths = paths ?? (await api.pickApkFiles());
    if (!apkPaths.length) return;

    setInstalling(true);
    setBanner({ ok: true, text: `Installing ${apkPaths.length} APK file(s)...` });
    try {
      const res = await api.installAndroidApk(androidDevice.id, apkPaths, updateExisting);
      setBanner({ ok: res.ok, text: res.message });
      if (res.ok) await loadApps();
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'APK install error' });
    } finally {
      setInstalling(false);
    }
  };

  const runAction = async (pkg: string, action: AndroidAppAction) => {
    if (!androidDevice) return;
    if (action === 'clear-data' || action === 'uninstall') {
      setConfirmAction({ pkg, action });
      return;
    }
    const res = await getAutolabApi().appActionAndroid(androidDevice.id, pkg, action);
    setBanner({ ok: res.ok, text: res.message });
  };

  const fetchVersion = async (pkg: string) => {
    if (!androidDevice) return;
    try {
      const ver = await getAutolabApi().getAndroidAppVersion(androidDevice.id, pkg);
      setApps((prev) => prev.map((a) => (a.packageName === pkg ? { ...a, ...ver } : a)));
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to inspect version' });
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-5 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-100">APK &amp; Application Manager</h1>
          <p className="text-xs text-slate-400">
            Target HU: {androidDevice ? `${androidDevice.name} (${androidDevice.connectionState})` : 'None'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
            Allow update (-r)
          </label>
          <button
            onClick={() => void handleInstallApks()}
            disabled={!androidDevice || androidDevice.connectionState !== 'online' || installing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <PackagePlus className="h-3.5 w-3.5" />
            {installing ? 'Installing...' : 'Install APK / Split APKs'}
          </button>
          <button
            onClick={() => void loadApps()}
            disabled={loading || !androidDevice || androidDevice.connectionState !== 'online'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters & Drag Drop */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search package name..."
          className="min-w-[200px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
        />
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-700">
          {(['user', 'system', 'all'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setFilterMode(m)}
              className={`px-3 py-1.5 text-xs font-medium capitalize ${
                filterMode === m ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const paths = Array.from(e.dataTransfer.files)
            .map((f) => (f as File & { path?: string }).path)
            .filter((p): p is string => Boolean(p && p.endsWith('.apk')));
          if (paths.length) void handleInstallApks(paths);
        }}
        className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-4 py-2.5 text-center text-xs text-slate-400"
      >
        Drag &amp; drop single `.apk` or multiple split `.apk` files here to install/update on {androidDevice?.name ?? 'HU'}
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
            banner.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Package Table */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/60">
        {!androidDevice || androidDevice.connectionState !== 'online' ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Connect an online Android Head Unit to manage packages.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[10.5px] uppercase text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Package Name</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Version</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                    {loading ? 'Querying installed packages...' : 'No applications match your filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((app) => (
                  <tr key={app.packageName} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2 font-mono text-slate-200">{app.packageName}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          app.isSystem ? 'bg-slate-800 text-slate-300' : 'bg-blue-500/15 text-blue-300'
                        }`}
                      >
                        {app.isSystem ? 'System' : 'User'}
                      </span>
                    </td>
                    <td className="px-4 py-2 font-mono text-slate-300">
                      {app.versionName ? (
                        <span>
                          {app.versionName} {app.versionCode ? `(${app.versionCode})` : ''}
                        </span>
                      ) : (
                        <button
                          onClick={() => void fetchVersion(app.packageName)}
                          className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
                        >
                          <Info className="h-3 w-3" /> Check
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex gap-1">
                        <button
                          onClick={() => void runAction(app.packageName, 'launch')}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] hover:bg-slate-700"
                          title="Launch"
                        >
                          <Play className="h-3 w-3 text-emerald-400" /> Launch
                        </button>
                        <button
                          onClick={() => void runAction(app.packageName, 'force-stop')}
                          className="rounded border border-slate-700 bg-slate-800 p-1.5 hover:bg-slate-700"
                          title="Force Stop"
                        >
                          <Square className="h-3 w-3 text-amber-300" />
                        </button>
                        <button
                          onClick={() => void runAction(app.packageName, 'clear-data')}
                          className="rounded border border-slate-700 bg-slate-800 p-1.5 hover:bg-slate-700"
                          title="Clear Data"
                        >
                          <Eraser className="h-3 w-3" />
                        </button>
                        {app.apkPath && (
                          <button
                            onClick={async () => {
                              const res = await getAutolabApi().extractAndroidApk(
                                androidDevice.id,
                                app.packageName,
                                app.apkPath!
                              );
                              setBanner({ ok: res.ok, text: res.message });
                            }}
                            className="rounded border border-slate-700 bg-slate-800 p-1.5 hover:bg-slate-700"
                            title="Extract APK"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          onClick={() => void runAction(app.packageName, 'uninstall')}
                          className="rounded border border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/25"
                          title="Uninstall"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmAction && androidDevice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/40 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-rose-300">
              Confirm {confirmAction.action === 'uninstall' ? 'Uninstall' : 'Clear Application Data'}
            </h3>
            <p className="text-xs text-slate-300">
              {confirmAction.action === 'uninstall'
                ? `Uninstall ${confirmAction.pkg} from ${androidDevice.name}?`
                : `Clear all stored user data and cache for ${confirmAction.pkg}?`}
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmAction(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const target = confirmAction;
                  setConfirmAction(null);
                  const res = await getAutolabApi().appActionAndroid(androidDevice.id, target.pkg, target.action);
                  setBanner({ ok: res.ok, text: res.message });
                  if (target.action === 'uninstall' && res.ok) await loadApps();
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
