import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  File,
  Folder,
  FolderPlus,
  History,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  XCircle
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  FileEntryItem,
  ManagedDevice,
  TransferHistoryEntry,
  TransferProgressEvent
} from '../../../shared/types/device';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  androidDevice: ManagedDevice | null;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function FileExplorerPage({ androidDevice }: Props) {
  const [localPath, setLocalPath] = useState('');
  const [localEntries, setLocalEntries] = useState<FileEntryItem[]>([]);
  const [localSelected, setLocalSelected] = useState<FileEntryItem | null>(null);

  const [remotePath, setRemotePath] = useState('/sdcard');
  const [remoteEntries, setRemoteEntries] = useState<FileEntryItem[]>([]);
  const [remoteSelected, setRemoteSelected] = useState<FileEntryItem | null>(null);

  const [loadingLocal, setLoadingLocal] = useState(false);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [activeTransfer, setActiveTransfer] = useState<TransferProgressEvent | null>(null);
  const [history, setHistory] = useState<TransferHistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [overwritePrompt, setOverwritePrompt] = useState<{
    direction: 'push' | 'pull';
    localPath: string;
    remotePath: string;
    message: string;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<FileEntryItem | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileEntryItem | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [mkdirName, setMkdirName] = useState('');

  const loadLocal = useCallback(async (dirPath?: string) => {
    if (!hasAutolabBridge()) return;
    setLoadingLocal(true);
    try {
      const api = getAutolabApi();
      const target = dirPath || (await api.getHomeDir());
      const res = await api.listLocalDir(target);
      setLocalPath(res.path);
      setLocalEntries(res.entries);
      setLocalSelected(null);
    } catch (err) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to list local directory' });
    } finally {
      setLoadingLocal(false);
    }
  }, []);

  const loadRemote = useCallback(
    async (targetPath: string) => {
      if (!hasAutolabBridge() || !androidDevice || androidDevice.connectionState !== 'online') return;
      setLoadingRemote(true);
      try {
        const res = await getAutolabApi().listAndroidDir(androidDevice.id, targetPath);
        setRemotePath(res.path);
        setRemoteEntries(res.entries);
        setRemoteSelected(null);
      } catch (err) {
        setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to list Android directory' });
      } finally {
        setLoadingRemote(false);
      }
    },
    [androidDevice]
  );

  const loadHistory = useCallback(async () => {
    if (!hasAutolabBridge()) return;
    try {
      const list = await getAutolabApi().getTransferHistory();
      setHistory(list);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    let cancelled = false;
    const api = getAutolabApi();
    Promise.all([api.getHomeDir().then((h) => api.listLocalDir(h)), api.getTransferHistory()])
      .then(([localRes, hist]) => {
        if (cancelled) return;
        setLocalPath(localRes.path);
        setLocalEntries(localRes.entries);
        setHistory(hist);
      })
      .catch(() => {});

    const unsub = api.onTransferProgress((ev) => {
      setActiveTransfer(ev.status === 'running' ? ev : null);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!hasAutolabBridge() || !androidDevice || androidDevice.connectionState !== 'online') {
      return;
    }
    let cancelled = false;
    getAutolabApi()
      .listAndroidDir(androidDevice.id, '/sdcard')
      .then((res) => {
        if (cancelled) return;
        setRemotePath(res.path);
        setRemoteEntries(res.entries);
        setRemoteSelected(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setBanner({ ok: false, text: err instanceof Error ? err.message : 'Failed to list Android directory' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [androidDevice]);

  const handlePush = async (srcLocalPath: string, overwrite = false) => {
    if (!androidDevice) return;
    const res = await getAutolabApi().pushAndroidFile(androidDevice.id, srcLocalPath, remotePath, overwrite);
    if (res.exists && !overwrite) {
      setOverwritePrompt({
        direction: 'push',
        localPath: srcLocalPath,
        remotePath,
        message: res.message
      });
      return;
    }
    setBanner({ ok: res.ok, text: res.message });
    await Promise.all([loadRemote(remotePath), loadHistory()]);
  };

  const handlePull = async (srcRemotePath: string, overwrite = false) => {
    if (!androidDevice) return;
    const res = await getAutolabApi().pullAndroidFile(androidDevice.id, srcRemotePath, localPath, overwrite);
    if (res.exists && !overwrite) {
      setOverwritePrompt({
        direction: 'pull',
        localPath,
        remotePath: srcRemotePath,
        message: res.message
      });
      return;
    }
    setBanner({ ok: res.ok, text: res.message });
    await Promise.all([loadLocal(localPath), loadHistory()]);
  };

  const handlePickAndUpload = async () => {
    const picked = await getAutolabApi().pickLocalFiles();
    for (const file of picked) {
      await handlePush(file, false);
    }
  };

  const handleDropToAndroid = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    const files = Array.from(e.dataTransfer.files);
    for (const f of files) {
      const fileWithPath = f as File & { path?: string };
      if (fileWithPath.path) {
        await handlePush(fileWithPath.path, false);
      }
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">Android Dual-Panel File Explorer</h1>
          <p className="text-xs text-slate-400">
            Left: Local Workstation · Right: {androidDevice ? `${androidDevice.name} (${androidDevice.connectionState})` : 'No Android HU selected'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void handlePickAndUpload()}
            disabled={!androidDevice || androidDevice.connectionState !== 'online'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Files to HU
          </button>
          <button
            onClick={() => {
              setShowHistory((v) => !v);
              void loadHistory();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <History className="h-3.5 w-3.5" />
            History ({history.length})
          </button>
        </div>
      </div>

      {activeTransfer && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs">
          <div className="flex-1">
            <div className="flex justify-between font-medium text-blue-200">
              <span>
                {activeTransfer.direction === 'push' ? 'Uploading' : 'Downloading'} {activeTransfer.fileName}
              </span>
              <span>{activeTransfer.percent}%</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-blue-500 transition-all" style={{ width: `${activeTransfer.percent}%` }} />
            </div>
          </div>
          <button
            onClick={() => void getAutolabApi().cancelTransfer(activeTransfer.transferId)}
            className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-1 text-rose-300 hover:bg-rose-500/20"
          >
            <XCircle className="h-3.5 w-3.5" />
            Cancel
          </button>
        </div>
      )}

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

      {/* Dual Panels */}
      <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1fr_auto_1fr]">
        {/* LEFT: LOCAL COMPUTER */}
        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">Local PC</span>
            <button
              onClick={() => {
                const parent = localPath.split('/').slice(0, -1).join('/') || '/';
                void loadLocal(parent);
              }}
              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
              title="Parent directory"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <input
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadLocal(localPath);
              }}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
            />
            <button
              onClick={() => void loadLocal(localPath)}
              disabled={loadingLocal}
              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[10.5px] uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Size</th>
                  <th className="px-3 py-2">Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {localEntries.map((entry) => {
                  const selected = localSelected?.path === entry.path;
                  return (
                    <tr
                      key={entry.path}
                      onClick={() => setLocalSelected(entry)}
                      onDoubleClick={() => {
                        if (entry.isDirectory) void loadLocal(entry.path);
                      }}
                      className={`cursor-pointer ${selected ? 'bg-blue-500/20' : 'hover:bg-slate-800/40'}`}
                    >
                      <td className="flex items-center gap-2 px-3 py-1.5">
                        {entry.isDirectory ? (
                          <Folder className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                        ) : (
                          <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <span className="truncate">{entry.name}</span>
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-400">
                        {entry.isDirectory ? '—' : formatBytes(entry.sizeBytes)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-slate-500">{entry.modifiedAt}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* CENTER TRANSFER CONTROLS */}
        <div className="flex flex-row items-center justify-center gap-2 lg:flex-col">
          <button
            onClick={() => {
              if (localSelected && !localSelected.isDirectory) {
                void handlePush(localSelected.path, false);
              }
            }}
            disabled={!localSelected || localSelected.isDirectory || !androidDevice || androidDevice.connectionState !== 'online'}
            title="Upload selected local file to Android HU"
            className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-600/20 px-2.5 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-600/35 disabled:opacity-35"
          >
            Push <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => {
              if (remoteSelected && !remoteSelected.isDirectory) {
                void handlePull(remoteSelected.path, false);
              }
            }}
            disabled={!remoteSelected || remoteSelected.isDirectory || !androidDevice || androidDevice.connectionState !== 'online'}
            title="Download selected Android HU file to Local PC"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-600/35 disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Pull
          </button>
        </div>

        {/* RIGHT: ANDROID HEAD UNIT */}
        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => void handleDropToAndroid(e)}
          className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
        >
          <div className="flex items-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-300">Android HU</span>
            <button
              onClick={() => {
                if (remotePath === '/') return;
                const parent = remotePath.split('/').slice(0, -1).join('/') || '/';
                void loadRemote(parent);
              }}
              disabled={remotePath === '/' || loadingRemote}
              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700 disabled:opacity-40"
              title="Parent directory"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <input
              value={remotePath}
              onChange={(e) => setRemotePath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadRemote(remotePath);
              }}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
            />
            <button
              onClick={() => {
                setMkdirName('');
                setMkdirOpen(true);
              }}
              disabled={!androidDevice || androidDevice.connectionState !== 'online'}
              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700 disabled:opacity-40"
              title="New directory"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => void loadRemote(remotePath)}
              disabled={loadingRemote || !androidDevice || androidDevice.connectionState !== 'online'}
              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700 disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex gap-1.5 border-b border-slate-800/80 bg-slate-950/60 px-3 py-1.5">
            {['/sdcard', '/sdcard/Download', '/sdcard/DCIM', '/data/local/tmp', '/'].map((sc) => (
              <button
                key={sc}
                onClick={() => void loadRemote(sc)}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className={`rounded px-2 py-0.5 font-mono text-[10.5px] ${
                  remotePath === sc ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {sc}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto">
            {!androidDevice || androidDevice.connectionState !== 'online' ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Connect an online Android Head Unit to browse and transfer files.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-[10.5px] uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Size</th>
                    <th className="px-3 py-2">Modified</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {remoteEntries.map((entry) => {
                    const selected = remoteSelected?.path === entry.path;
                    return (
                      <tr
                        key={entry.path}
                        onClick={() => setRemoteSelected(entry)}
                        onDoubleClick={() => {
                          if (entry.isDirectory) void loadRemote(entry.symlinkTarget || entry.path);
                        }}
                        className={`cursor-pointer ${selected ? 'bg-blue-500/20' : 'hover:bg-slate-800/40'}`}
                      >
                        <td className="flex items-center gap-2 px-3 py-1.5">
                          {entry.isDirectory ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                          ) : (
                            <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span className="truncate">{entry.name}</span>
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-400">
                          {entry.isDirectory ? '—' : formatBytes(entry.sizeBytes)}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-500">{entry.modifiedAt}</td>
                        <td className="px-3 py-1.5 text-right">
                          <div className="inline-flex gap-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenameTarget(entry);
                                setRenameValue(entry.name);
                              }}
                              className="rounded border border-slate-700 bg-slate-800 p-1 hover:bg-slate-700"
                              title="Rename"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(entry);
                              }}
                              className="rounded border border-rose-500/40 bg-rose-500/10 p-1 text-rose-300 hover:bg-rose-500/25"
                              title="Delete"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Transfer History */}
      {showHistory && (
        <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/90 p-3 text-xs">
          <div className="mb-2 font-semibold text-slate-200">Recent Transfers</div>
          {history.length === 0 ? (
            <div className="text-slate-500">No file transfers yet.</div>
          ) : (
            history.map((tr) => (
              <div key={tr.id} className="flex justify-between border-b border-slate-800/60 py-1 font-mono text-[11px]">
                <span>
                  [{tr.direction.toUpperCase()}] {tr.localPath} &harr; {tr.remotePath}
                </span>
                <span className={tr.status === 'completed' ? 'text-emerald-400' : 'text-rose-400'}>
                  {tr.status} · {formatBytes(tr.sizeBytes)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Overwrite Confirmation Modal */}
      {overwritePrompt && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-amber-500/40 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-amber-300">Confirm File Overwrite</h3>
            <p className="text-xs text-slate-300">{overwritePrompt.message}. Replace the existing file?</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setOverwritePrompt(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const p = overwritePrompt;
                  setOverwritePrompt(null);
                  if (p.direction === 'push') void handlePush(p.localPath, true);
                  else void handlePull(p.remotePath, true);
                }}
                className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
              >
                Overwrite File
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && androidDevice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/40 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-rose-300">Confirm Delete</h3>
            <p className="text-xs text-slate-300">
              Permanently delete <span className="font-mono text-slate-100">{deleteTarget.path}</span> from {androidDevice.name}?
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteTarget(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  const res = await getAutolabApi().deleteAndroidPath(androidDevice.id, target.path);
                  setBanner({ ok: res.ok, text: res.message });
                  await loadRemote(remotePath);
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mkdir Modal */}
      {mkdirOpen && androidDevice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Create Android Directory</h3>
            <input
              value={mkdirName}
              onChange={(e) => setMkdirName(e.target.value)}
              placeholder="Folder name"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setMkdirOpen(false)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const clean = mkdirName.trim().replace(/\//g, '');
                  setMkdirOpen(false);
                  if (!clean) return;
                  const dest = remotePath === '/' ? `/${clean}` : `${remotePath}/${clean}`;
                  const res = await getAutolabApi().mkdirAndroidPath(androidDevice.id, dest);
                  setBanner({ ok: res.ok, text: res.message });
                  await loadRemote(remotePath);
                }}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && androidDevice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Rename Remote Path</h3>
            <input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRenameTarget(null)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs">
                Cancel
              </button>
              <button
                onClick={async () => {
                  const src = renameTarget;
                  const next = renameValue.trim().replace(/\//g, '');
                  setRenameTarget(null);
                  if (!next || next === src.name) return;
                  const parent = remotePath === '/' ? '' : remotePath;
                  const res = await getAutolabApi().renameAndroidPath(androidDevice.id, src.path, `${parent}/${next}`);
                  setBanner({ ok: res.ok, text: res.message });
                  await loadRemote(remotePath);
                }}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Rename
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
