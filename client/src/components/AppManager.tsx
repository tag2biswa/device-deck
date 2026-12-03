import { Download, Eraser, Info, PackagePlus, Play, RefreshCw, Square, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { AppInfo, Device } from '../types';

interface Props {
  device: Device;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AppManager({ device, onNotify }: Props) {
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [includeSystem, setIncludeSystem] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [infoModal, setInfoModal] = useState<{ pkg: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadApps = async () => {
    if (device.status !== 'online') return;
    setLoading(true);
    try {
      const res = await api.listApps(device.id, includeSystem);
      setApps(res.apps);
    } catch (err) {
      onNotify((err as Error).message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadApps();
  }, [device.id, device.status, includeSystem]);

  const handleInstall = async (file: File) => {
    setLoading(true);
    try {
      const res = await api.installApp(device.id, file);
      onNotify(`Installed ${file.name}: ${res.output || 'Success'}`);
      await loadApps();
    } catch (err) {
      onNotify((err as Error).message, true);
    } finally {
      setLoading(false);
    }
  };

  const runAppAction = async (pkg: string, action: 'launch' | 'force-stop' | 'clear-data' | 'uninstall' | 'info') => {
    if (action === 'uninstall' && !window.confirm(`Uninstall ${pkg}?`)) return;
    if (action === 'clear-data' && !window.confirm(`Clear all app data for ${pkg}?`)) return;
    try {
      const res = await api.appAction(device.id, pkg, action);
      if (action === 'info') {
        setInfoModal({ pkg, text: res.output || 'No details' });
      } else {
        onNotify(`${action} on ${pkg}: ${res.output || 'Done'}`);
        if (action === 'uninstall') await loadApps();
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const filtered = apps.filter(
    (a) =>
      a.packageName.toLowerCase().includes(search.toLowerCase()) ||
      (a.displayName && a.displayName.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="tab-body">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          className="input"
          style={{ flex: 1, minWidth: 180 }}
          placeholder="Search package name or app..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {device.platform === 'android' && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={includeSystem}
              onChange={(e) => setIncludeSystem(e.target.checked)}
            />
            Include System Apps
          </label>
        )}
        <button className="btn btn-sm" onClick={loadApps} disabled={loading}>
          <RefreshCw size={12} />
        </button>
        <button className="btn btn-sm btn-primary" onClick={() => fileRef.current?.click()} disabled={loading}>
          <PackagePlus size={13} />
          Install {device.platform === 'android' ? 'APK' : 'App'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={device.platform === 'android' ? '.apk' : '.app,.ipa,.zip'}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleInstall(f);
            e.target.value = '';
          }}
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
          const f = e.dataTransfer.files?.[0];
          if (f) handleInstall(f);
        }}
      >
        Drag & drop an {device.platform === 'android' ? '.apk' : '.app / .ipa'} file here to install
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Package / Bundle ID</th>
              <th>Type</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                  {loading ? 'Loading installed apps...' : 'No apps match your filter'}
                </td>
              </tr>
            ) : (
              filtered.map((app) => (
                <tr key={app.packageName}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{app.displayName || app.packageName}</div>
                    {app.displayName && (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {app.packageName}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="status-pill offline">{app.isSystem ? 'System' : 'User'}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        className="btn btn-sm"
                        title="Launch App"
                        onClick={() => runAppAction(app.packageName, 'launch')}
                      >
                        <Play size={11} />
                        Launch
                      </button>
                      <button
                        className="btn btn-sm btn-icon"
                        title="Force Stop"
                        onClick={() => runAppAction(app.packageName, 'force-stop')}
                      >
                        <Square size={11} />
                      </button>
                      {device.platform === 'android' && (
                        <>
                          <button
                            className="btn btn-sm btn-icon"
                            title="Clear Data"
                            onClick={() => runAppAction(app.packageName, 'clear-data')}
                          >
                            <Eraser size={11} />
                          </button>
                          {app.apkPath && (
                            <a
                              className="btn btn-sm btn-icon"
                              title="Pull APK"
                              href={api.getPullUrl(device.id, app.apkPath)}
                              download={`${app.packageName}.apk`}
                            >
                              <Download size={11} />
                            </a>
                          )}
                          <button
                            className="btn btn-sm btn-icon"
                            title="Package Info"
                            onClick={() => runAppAction(app.packageName, 'info')}
                          >
                            <Info size={11} />
                          </button>
                        </>
                      )}
                      <button
                        className="btn btn-sm btn-icon btn-danger"
                        title="Uninstall"
                        onClick={() => runAppAction(app.packageName, 'uninstall')}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {infoModal && (
        <div className="modal-backdrop" onClick={() => setInfoModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>{infoModal.pkg}</span>
              <button className="btn btn-sm btn-icon" onClick={() => setInfoModal(null)}>
                <X size={14} />
              </button>
            </div>
            <div className="modal-body">
              <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                {infoModal.text}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
