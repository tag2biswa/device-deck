import {
  ArrowUp,
  Download,
  Eye,
  File,
  Folder,
  FolderPlus,
  History,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Device, FileEntry, FilePreview, TransferRecord } from '../types';

interface Props {
  device: Device;
  onNotify: (msg: string, isError?: boolean) => void;
}

function formatBytes(bytes: number) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function FileExplorer({ device, onNotify }: Props) {
  const defaultRoot = device.platform === 'android' ? '/sdcard' : '/';
  const [cwd, setCwd] = useState(defaultRoot);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [transferring, setTransferring] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadTransfers = async () => {
    try {
      const res = await api.getTransfers(60);
      setTransfers(res.transfers);
    } catch {
      // ignore
    }
  };

  const loadDir = async (targetPath: string) => {
    setLoading(true);
    try {
      const res = await api.listFiles(device.id, targetPath);
      setCwd(res.path);
      setEntries(res.entries);
    } catch (err) {
      onNotify((err as Error).message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const startPath = device.platform === 'android' ? '/sdcard' : '/';
    setCwd(startPath);
    loadDir(startPath);
    loadTransfers();
  }, [device.id]);

  const handleUpload = async (files: FileList | File[]) => {
    if (!files.length) return;
    setLoading(true);
    setTransferring(`Pushing ${files.length} file(s) to ${cwd}...`);
    try {
      const res = await api.pushFiles(device.id, cwd, files);
      onNotify(`Pushed ${res.pushed.length} file(s) to ${cwd}`);
      await Promise.all([loadDir(cwd), loadTransfers()]);
    } catch (err) {
      onNotify((err as Error).message, true);
      loadTransfers();
    } finally {
      setLoading(false);
      setTransferring(null);
    }
  };

  const handleCreateFolder = async () => {
    const name = window.prompt('New folder name:');
    if (!name?.trim()) return;
    const clean = name.trim().replace(/\//g, '');
    const target = cwd === '/' ? `/${clean}` : `${cwd}/${clean}`;
    try {
      await api.mkdir(device.id, target);
      onNotify(`Created ${target}`);
      await loadDir(cwd);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleRename = async (entry: FileEntry) => {
    const nextName = window.prompt('Rename to:', entry.name);
    if (!nextName?.trim() || nextName.trim() === entry.name) return;
    const parent = cwd === '/' ? '' : cwd;
    try {
      await api.renameFile(device.id, entry.path, `${parent}/${nextName.trim()}`);
      onNotify(`Renamed ${entry.name} -> ${nextName.trim()}`);
      await loadDir(cwd);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleDelete = async (entry: FileEntry) => {
    if (!window.confirm(`Delete "${entry.path}" from device?`)) return;
    try {
      await api.deleteFile(device.id, entry.path);
      onNotify(`Deleted ${entry.name}`);
      await loadDir(cwd);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handlePreview = async (entry: FileEntry) => {
    try {
      const data = await api.previewFile(device.id, entry.path);
      setPreview(data);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const goUp = () => {
    if (cwd === '/') return;
    const parts = cwd.split('/').filter(Boolean);
    parts.pop();
    loadDir('/' + parts.join('/'));
  };

  const shortcuts =
    device.platform === 'android'
      ? ['/sdcard', '/sdcard/Download', '/sdcard/DCIM', '/data/local/tmp', '/']
      : ['/', '/Media', '/Containers/Data/Application', '/Documents'];

  const filtered = entries.filter((e) => e.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="tab-body">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-sm" onClick={goUp} disabled={cwd === '/' || loading} title="Up one folder">
          <ArrowUp size={13} />
        </button>
        <input
          className="input mono"
          style={{ flex: 1, minWidth: 180 }}
          value={cwd}
          onChange={(e) => setCwd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') loadDir(cwd);
          }}
        />
        <button className="btn btn-sm" onClick={() => loadDir(cwd)} disabled={loading}>
          <RefreshCw size={12} />
        </button>
        <button
          className={`btn btn-sm ${showHistory ? 'btn-primary' : ''}`}
          onClick={() => {
            setShowHistory((v) => !v);
            loadTransfers();
          }}
        >
          <History size={13} />
          History ({transfers.length})
        </button>
        <button className="btn btn-sm" onClick={handleCreateFolder} disabled={loading}>
          <FolderPlus size={13} />
          New Folder
        </button>
        <button className="btn btn-sm btn-primary" onClick={() => fileInputRef.current?.click()} disabled={loading}>
          <Upload size={13} />
          Push Files
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) handleUpload(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {shortcuts.map((sc) => (
          <button
            key={sc}
            className={`btn btn-sm ${cwd === sc ? 'btn-primary' : ''}`}
            onClick={() => loadDir(sc)}
          >
            {sc}
          </button>
        ))}
        <input
          className="input"
          style={{ marginLeft: 'auto', maxWidth: 200 }}
          placeholder="Filter files..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) handleUpload(e.dataTransfer.files);
        }}
      >
        {transferring ? (
          <span style={{ color: '#93c5fd', fontWeight: 600 }}>{transferring}</span>
        ) : (
          <>
            Drag &amp; drop APK / JSON / XML / TXT / ZIP / LOG files here to push into <span className="mono">{cwd}</span>
          </>
        )}
      </div>

      {showHistory && (
        <div className="panel-card" style={{ maxHeight: 190, overflow: 'auto' }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Recent File Transfers</div>
          {transfers.length === 0 ? (
            <div style={{ color: 'var(--text-muted)' }}>No transfers recorded yet.</div>
          ) : (
            transfers.map((tr) => (
              <div key={tr.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 11.5, padding: '3px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <span>
                  <span className={`status-pill ${tr.status === 'success' ? 'online' : 'failed'}`} style={{ marginRight: 6 }}>
                    {tr.direction.toUpperCase()}
                  </span>
                  <span className="mono">{tr.localPath}</span> &rarr; <span className="mono">{tr.remotePath}</span>
                </span>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>
                  {formatBytes(tr.sizeBytes)} · {tr.createdAt.slice(11, 19)}
                </span>
              </div>
            ))
          )}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Permissions</th>
              <th>Modified</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                  {loading ? 'Loading directory...' : 'Empty directory'}
                </td>
              </tr>
            ) : (
              filtered.map((entry) => {
                const isDir = entry.type === 'directory' || entry.type === 'symlink';
                return (
                  <tr key={entry.path}>
                    <td>
                      <button
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          background: 'transparent',
                          border: 'none',
                          cursor: isDir ? 'pointer' : 'default',
                          padding: 0,
                          color: isDir ? '#93c5fd' : 'var(--text-primary)',
                          fontWeight: isDir ? 600 : 400
                        }}
                        onClick={() => {
                          if (isDir) loadDir(entry.symlinkTarget || entry.path);
                        }}
                      >
                        {isDir ? <Folder size={14} color="#60a5fa" /> : <File size={14} color="#94a3b8" />}
                        <span>{entry.name}</span>
                        {entry.symlinkTarget && (
                          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            -&gt; {entry.symlinkTarget}
                          </span>
                        )}
                      </button>
                    </td>
                    <td className="mono">{isDir ? '—' : formatBytes(entry.size)}</td>
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      {entry.permissions}
                    </td>
                    <td className="mono" style={{ color: 'var(--text-secondary)' }}>
                      {entry.modified}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        {!isDir && (
                          <>
                            <button className="btn btn-sm btn-icon" title="Preview" onClick={() => handlePreview(entry)}>
                              <Eye size={12} />
                            </button>
                            <a
                              className="btn btn-sm btn-icon"
                              title="Pull (Download)"
                              href={api.getPullUrl(device.id, entry.path)}
                              download={entry.name}
                            >
                              <Download size={12} />
                            </a>
                          </>
                        )}
                        <button className="btn btn-sm btn-icon" title="Rename" onClick={() => handleRename(entry)}>
                          <Pencil size={12} />
                        </button>
                        <button
                          className="btn btn-sm btn-icon btn-danger"
                          title="Delete"
                          onClick={() => handleDelete(entry)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>
                {preview.filename} ({formatBytes(preview.size)})
              </span>
              <button className="btn btn-sm btn-icon" onClick={() => setPreview(null)}>
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              {preview.kind === 'image' && preview.dataUrl ? (
                <img src={preview.dataUrl} alt={preview.filename} style={{ maxWidth: '100%', borderRadius: 8 }} />
              ) : preview.kind === 'too-large' ? (
                <div>File is larger than 2 MB. Use the Pull button to download it directly.</div>
              ) : (
                <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                  {preview.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
