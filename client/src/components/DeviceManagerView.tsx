import { Cpu, Play, RefreshCw, ShieldCheck, Smartphone, Square, Wifi } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { Capabilities, Device } from '../types';

interface Props {
  devices: Device[];
  capabilities: Capabilities | null;
  androidId: string | null;
  iosId: string | null;
  onSelectAndroid: (id: string) => void;
  onSelectIos: (id: string) => void;
  onRefresh: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function DeviceManagerView({
  devices,
  capabilities,
  androidId,
  iosId,
  onSelectAndroid,
  onSelectIos,
  onRefresh,
  onNotify
}: Props) {
  const [hostPort, setHostPort] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const androidDevices = devices.filter((d) => d.platform === 'android');
  const iosDevices = devices.filter((d) => d.platform === 'ios');

  const handleConnect = async () => {
    if (!hostPort.trim()) return;
    try {
      const res = await api.connectWireless(hostPort.trim());
      onNotify(res.output || `Connected to ${hostPort}`);
      setHostPort('');
      onRefresh();
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handlePair = async () => {
    if (!hostPort.trim() || !pairCode.trim()) return;
    try {
      const res = await api.pairWireless(hostPort.trim(), pairCode.trim());
      onNotify(res.output || `Paired with ${hostPort}`);
      setPairCode('');
      onRefresh();
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleIosPair = async (udid: string) => {
    setBusyId(udid);
    try {
      const res = await api.pairIos(udid);
      onNotify(res.output || 'Pairing triggered — accept Trust prompt on iPhone.');
      onRefresh();
    } catch (err) {
      onNotify((err as Error).message, true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Device Manager</h1>
          <div className="page-sub">Manage USB, ADB over Wi-Fi, Android Emulators, and physical iPhone / Simulator pairing diagnostics</div>
        </div>
        <button className="btn btn-sm" onClick={onRefresh}>
          <RefreshCw size={13} />
          Refresh Fleet
        </button>
      </div>

      {/* Wireless ADB Card */}
      <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Wifi size={15} color="#38bdf8" />
          Connect Android Head Unit via ADB over Wi-Fi
        </strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ maxWidth: 260 }}
            placeholder="IP:Port (e.g. 192.168.1.42:5555)"
            value={hostPort}
            onChange={(e) => setHostPort(e.target.value)}
          />
          <button className="btn btn-sm btn-primary" onClick={handleConnect} disabled={!hostPort.trim()}>
            Connect
          </button>
          <input
            className="input mono"
            style={{ maxWidth: 160 }}
            placeholder="Pairing code (opt)"
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value)}
          />
          <button className="btn btn-sm" onClick={handlePair} disabled={!hostPort.trim() || !pairCode.trim()}>
            Pair (Android 11+)
          </button>
        </div>
      </div>

      <div className="grid-2">
        {/* Android Devices */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Android Devices &amp; Head Units ({androidDevices.length})</strong>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              adb: {capabilities?.android.adb ? 'OK' : 'Missing'} · scrcpy: {capabilities?.android.scrcpy ? 'OK' : 'Missing'}
            </span>
          </div>

          {androidDevices.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '16px 0' }}>No Android devices detected. Connect USB ADB or use Wi-Fi above.</div>
          ) : (
            androidDevices.map((d) => {
              const isSelected = d.id === androidId;
              const isEmu = d.kind === 'emulator';
              return (
                <div key={d.id} className={`device-card ${isSelected ? 'active' : ''}`} onClick={() => onSelectAndroid(d.id)}>
                  <div className="device-card-top">
                    <span className="device-title">
                      <Cpu size={14} color="#60a5fa" />
                      <span>{d.name}</span>
                      {d.simulated && <span className="status-pill simulated">SIMULATED</span>}
                    </span>
                    <span className={`status-pill ${d.status}`}>{d.status}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    Serial: {d.serial} · {d.osVersion || d.kind} {d.buildNumber ? `· Build ${d.buildNumber}` : ''}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {d.resolution || '—'} · {(d.connectionType || d.kind).toUpperCase()}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {isEmu && !d.simulated && (
                        d.status === 'offline' ? (
                          <button
                            className="btn btn-sm btn-primary"
                            disabled={busyId === d.id}
                            onClick={async (e) => {
                              e.stopPropagation();
                              setBusyId(d.id);
                              try {
                                await api.startDevice(d.id);
                                onNotify(`Starting ${d.name}...`);
                                setTimeout(onRefresh, 2500);
                              } catch (err) {
                                onNotify((err as Error).message, true);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Play size={11} /> Start
                          </button>
                        ) : (
                          <button
                            className="btn btn-sm btn-danger"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await api.stopDevice(d.id);
                              onRefresh();
                            }}
                          >
                            <Square size={11} /> Stop
                          </button>
                        )
                      )}
                      <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onSelectAndroid(d.id); }}>
                        {isSelected ? 'Active HU' : 'Assign as HU'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* iPhone Devices */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>iPhones &amp; iOS Simulators ({iosDevices.length})</strong>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              libimobiledevice: {capabilities?.ios.libimobiledevice ? 'OK' : 'Missing'}
            </span>
          </div>

          {iosDevices.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', padding: '16px 0' }}>
              No iPhone or iOS Simulator detected. Connect an iPhone via USB (requires <code>libimobiledevice</code>) or enable Xcode Simulators.
            </div>
          ) : (
            iosDevices.map((d) => {
              const isSelected = d.id === iosId;
              return (
                <div key={d.id} className={`device-card ${isSelected ? 'active' : ''}`} onClick={() => onSelectIos(d.id)}>
                  <div className="device-card-top">
                    <span className="device-title">
                      <Smartphone size={14} color="#34d399" />
                      <span>{d.name}</span>
                      {d.simulated && <span className="status-pill simulated">SIMULATED</span>}
                    </span>
                    <span className={`status-pill ${d.status}`}>{d.status}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    UDID: {d.udid || d.serial} · {d.osVersion || 'iOS'} · Trust: {d.trustState || 'unknown'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Conn: {(d.connectionType || d.kind).toUpperCase()}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {d.kind === 'physical' && !d.paired && d.udid && (
                        <button
                          className="btn btn-sm"
                          disabled={busyId === d.udid}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleIosPair(d.udid!);
                          }}
                        >
                          <ShieldCheck size={11} /> Pair / Trust
                        </button>
                      )}
                      <button className="btn btn-sm" onClick={(e) => { e.stopPropagation(); onSelectIos(d.id); }}>
                        {isSelected ? 'Active iPhone' : 'Assign iPhone'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
