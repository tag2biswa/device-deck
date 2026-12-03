import {
  ArrowLeft,
  Camera,
  CornerDownLeft,
  Delete,
  Eye,
  Home,
  Link2,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Pause,
  Play,
  Power,
  RotateCw,
  Send,
  ShieldAlert,
  Smartphone,
  Square,
  Video,
  Volume1,
  Volume2
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Capabilities, Device, UiNode } from '../types';

interface Props {
  device: Device | null;
  capabilities?: Capabilities | null;
  roleLabel: string;
  uiNodes?: UiNode[];
  selectedUiNodeId?: string | null;
  showUiOverlay?: boolean;
  onToggleUiOverlay?: () => void;
  onSelectUiNode?: (node: UiNode) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface Ripple {
  id: number;
  xPct: number;
  yPct: number;
}

export function ScreenMirror({
  device,
  capabilities,
  roleLabel,
  uiNodes = [],
  selectedUiNodeId = null,
  showUiOverlay = false,
  onToggleUiOverlay,
  onSelectUiNode,
  onNotify
}: Props) {
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(4);
  const [scale, setScale] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState({ width: 1080, height: 1920 });
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [rotation, setRotation] = useState(0);
  const [recording, setRecording] = useState(false);
  const [lastRecordingUrl, setLastRecordingUrl] = useState<string | null>(null);
  const [scrcpyActive, setScrcpyActive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ clientX: number; clientY: number; devX: number; devY: number; time: number } | null>(null);

  useEffect(() => {
    setStreamError(null);
    setRecording(Boolean(device?.recordingActive));
    setScrcpyActive(Boolean(device?.scrcpyRunning));
    if (lastUrlRef.current) {
      URL.revokeObjectURL(lastUrlRef.current);
      lastUrlRef.current = null;
    }
    setFrameUrl(null);

    if (!device || device.status !== 'online') return;
    if (device.platform === 'ios' && !device.capabilities?.mirroring && !device.capabilities?.screenshot) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/stream?id=${encodeURIComponent(device.id)}&fps=${fps}`);
    ws.binaryType = 'blob';
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ paused, fps }));
    };

    ws.onmessage = (event) => {
      if (event.data instanceof Blob) {
        const nextUrl = URL.createObjectURL(event.data);
        if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
        lastUrlRef.current = nextUrl;
        setFrameUrl(nextUrl);
        setStreamError(null);
      } else {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'svg-frame' && parsed.svg) {
            const blob = new Blob([parsed.svg], { type: 'image/svg+xml' });
            const nextUrl = URL.createObjectURL(blob);
            if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
            lastUrlRef.current = nextUrl;
            setFrameUrl(nextUrl);
            setStreamError(null);
          } else if (parsed.type === 'error') {
            setStreamError(parsed.error);
          }
        } catch {
          // ignore
        }
      }
    };

    ws.onerror = () => setStreamError('WebSocket stream disconnected');

    return () => {
      ws.close();
      wsRef.current = null;
      if (lastUrlRef.current) {
        URL.revokeObjectURL(lastUrlRef.current);
        lastUrlRef.current = null;
      }
    };
  }, [device?.id, device?.status]);

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ paused, fps }));
    }
  }, [paused, fps]);

  const toDeviceCoords = (clientX: number, clientY: number) => {
    const el = wrapperRef.current;
    if (!el) return { devX: 0, devY: 0, xPct: 0, yPct: 0 };
    const rect = el.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      devX: Math.round(xPct * naturalSize.width),
      devY: Math.round(yPct * naturalSize.height),
      xPct: xPct * 100,
      yPct: yPct * 100
    };
  };

  const addRipple = (xPct: number, yPct: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-5), { id, xPct, yPct }]);
    setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 500);
  };

  const canTouch = Boolean(device && device.status === 'online' && (device.platform === 'android' || device.capabilities?.touch));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canTouch || showUiOverlay) return;
    const { devX, devY } = toDeviceCoords(e.clientX, e.clientY);
    dragStartRef.current = { clientX: e.clientX, clientY: e.clientY, devX, devY, time: Date.now() };
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!device || !dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toDeviceCoords(e.clientX, e.clientY);
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    const elapsed = Date.now() - start.time;

    addRipple(end.xPct, end.yPct);

    try {
      if (dist < 10) {
        if (elapsed > 550) {
          await api.sendInput(device.id, {
            type: 'swipe',
            x1: start.devX,
            y1: start.devY,
            x2: start.devX,
            y2: start.devY,
            duration: 700
          });
        } else {
          await api.sendInput(device.id, { type: 'tap', x: end.devX, y: end.devY });
        }
      } else {
        await api.sendInput(device.id, {
          type: 'swipe',
          x1: start.devX,
          y1: start.devY,
          x2: end.devX,
          y2: end.devY,
          duration: Math.max(150, Math.min(800, elapsed))
        });
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const sendKey = async (key: string) => {
    if (!device) return;
    try {
      await api.sendInput(device.id, { type: 'key', key });
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !textInput) return;
    try {
      await api.sendInput(device.id, { type: 'text', text: textInput });
      setTextInput('');
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleOpenUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !urlInput.trim()) return;
    try {
      await api.sendInput(device.id, { type: 'openUrl', url: urlInput.trim() });
      onNotify(`Opened URL on ${device.name}`);
      setUrlInput('');
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleRotate = async () => {
    if (!device) return;
    const next = (rotation + 1) % 4;
    setRotation(next);
    try {
      await api.sendInput(device.id, { type: 'rotate', rotation: next });
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const toggleRecording = async () => {
    if (!device) return;
    try {
      if (!recording) {
        const res = await api.startRecording(device.id);
        setRecording(true);
        setLastRecordingUrl(null);
        onNotify(`Recording started (${res.mode})`);
      } else {
        const res = await api.stopRecording(device.id);
        setRecording(false);
        setLastRecordingUrl(res.downloadUrl);
        onNotify(`Recording saved: ${res.filename}`);
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const toggleScrcpy = async () => {
    if (!device) return;
    try {
      if (!scrcpyActive) {
        await api.startScrcpy(device.id);
        setScrcpyActive(true);
        onNotify(`Launched scrcpy window for ${device.name}`);
      } else {
        await api.stopScrcpy(device.id);
        setScrcpyActive(false);
        onNotify(`Stopped scrcpy window`);
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  if (!device) {
    return (
      <section className="device-pane">
        <div className="mirror-toolbar">
          <span style={{ fontWeight: 700 }}>{roleLabel}</span>
          <span className="status-pill offline">Not Assigned</span>
        </div>
        <div className="empty-state">
          <Smartphone size={36} color="var(--text-muted)" />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No {roleLabel} connected</div>
          <div style={{ maxWidth: 320 }}>
            Connect hardware over USB/Wi-Fi, assign a device from the selector above, or enable Simulated Lab Mode in Settings.
          </div>
        </div>
      </section>
    );
  }

  const iosNoScreenSource =
    device.platform === 'ios' &&
    device.status === 'online' &&
    !device.capabilities?.mirroring &&
    !device.capabilities?.screenshot;

  const renderScreenBox = (isModal = false) => (
    <div
      className="phone-bezel"
      style={{
        transform: isModal ? 'none' : `scale(${scale})`,
        maxHeight: isModal ? '78vh' : undefined
      }}
    >
      <div
        ref={isModal ? undefined : wrapperRef}
        className="screen-wrapper"
        style={{
          cursor: canTouch ? 'crosshair' : 'default',
          maxHeight: isModal ? '75vh' : undefined
        }}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        {frameUrl ? (
          <img
            src={frameUrl}
            alt={device.name}
            className="screen-img"
            style={{ maxHeight: isModal ? '75vh' : undefined }}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
              }
            }}
          />
        ) : (
          <div style={{ width: 260, height: 420, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)', padding: 16, textAlign: 'center' }}>
            {streamError || 'Connecting screen stream...'}
          </div>
        )}

        {showUiOverlay &&
          uiNodes.map((node) => {
            if (!node.bounds || node.bounds.width <= 0 || node.bounds.height <= 0) return null;
            const left = (node.bounds.left / naturalSize.width) * 100;
            const top = (node.bounds.top / naturalSize.height) * 100;
            const width = (node.bounds.width / naturalSize.width) * 100;
            const height = (node.bounds.height / naturalSize.height) * 100;
            return (
              <div
                key={node.id}
                className={`ui-overlay-box ${selectedUiNodeId === node.id ? 'selected' : ''}`}
                style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                title={`${node.className} ${node.resourceId || node.text}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectUiNode?.(node);
                }}
              />
            );
          })}

        {ripples.map((r) => (
          <span key={r.id} className="touch-ripple" style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }} />
        ))}
      </div>
    </div>
  );

  return (
    <section className="device-pane">
      {/* Device Metadata Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13.5 }}>{device.name}</strong>
            {device.simulated && <span className="status-pill simulated">SIMULATED</span>}
            <span className={`status-pill ${device.status}`}>
              <span className="dot" />
              {device.status}
            </span>
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
            {device.model || device.platform.toUpperCase()} · {device.osVersion || 'OS ?'} · {device.resolution || '—'} ·{' '}
            {(device.connectionType || device.kind).toUpperCase()}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          {capabilities?.android.scrcpy && device.platform === 'android' && !device.simulated && device.status === 'online' && (
            <button
              className={`btn btn-sm ${scrcpyActive ? 'btn-primary' : ''}`}
              onClick={toggleScrcpy}
              title="Open hardware-accelerated native scrcpy window"
            >
              <MonitorPlay size={12} />
              {scrcpyActive ? 'Stop scrcpy' : 'scrcpy'}
            </button>
          )}
          {device.platform === 'android' && !device.simulated && device.status === 'online' && (
            <button
              className={`btn btn-sm ${recording ? 'btn-danger' : ''}`}
              onClick={toggleRecording}
              title="Record Android screen to MP4"
            >
              <Video size={12} />
              {recording ? 'Stop Rec' : 'Record'}
            </button>
          )}
          {lastRecordingUrl && (
            <a className="btn btn-sm btn-primary" href={lastRecordingUrl} download>
              MP4
            </a>
          )}
          <button
            className="btn btn-sm btn-icon"
            onClick={() => setFullscreen(true)}
            disabled={device.status !== 'online'}
            title="Full-screen device view"
          >
            <Maximize2 size={12} />
          </button>
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="mirror-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn btn-sm" onClick={() => setPaused((p) => !p)} disabled={device.status !== 'online'}>
            {paused ? <Play size={12} /> : <Pause size={12} />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
            FPS
            <select
              className="input"
              style={{ width: 54, padding: '2px 5px' }}
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={8}>8</option>
              <option value={12}>12</option>
            </select>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)' }}>
            Scale
            <input
              type="range"
              min={0.5}
              max={1.4}
              step={0.1}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
              style={{ width: 64 }}
            />
            <span>{Math.round(scale * 100)}%</span>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {device.platform === 'android' && onToggleUiOverlay && (
            <button
              className={`btn btn-sm ${showUiOverlay ? 'btn-primary' : ''}`}
              onClick={onToggleUiOverlay}
              disabled={device.status !== 'online'}
            >
              <Eye size={12} />
              UI Bounds
            </button>
          )}
          <a
            className="btn btn-sm"
            href={`/api/devices/${encodeURIComponent(device.id)}/screenshot`}
            download={`${device.name.replace(/\s+/g, '_')}.png`}
            title="Capture & download PNG screenshot"
          >
            <Camera size={12} />
            Snap
          </a>
        </div>
      </div>

      {/* Stage */}
      <div className="mirror-stage">
        {device.status !== 'online' ? (
          <div className="empty-state">
            <Smartphone size={34} color="var(--text-muted)" />
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              {device.name} is {device.status}
            </div>
            <div style={{ maxWidth: 320 }}>
              {device.status === 'unauthorized'
                ? device.platform === 'ios'
                  ? 'Tap "Trust This Computer" on the iPhone and enter the passcode, then refresh.'
                  : 'Accept the "Allow USB debugging?" prompt on your Android device.'
                : 'Device is offline or disconnected.'}
            </div>
          </div>
        ) : iosNoScreenSource ? (
          <div className="panel-card" style={{ maxWidth: 380, textAlign: 'left' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--amber)', marginBottom: 8 }}>
              <ShieldAlert size={16} />
              iPhone Screen Capture Unavailable
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
              iOS does not allow raw framebuffer streaming over plain USB without Apple Developer Disk Image (`idevicescreenshot`) or an active WebDriverAgent (XCTest) session.
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Trust: {device.trustState || 'unknown'} · WDA: {capabilities?.ios.wdaReachable ? 'Connected' : 'Not detected'}
            </div>
          </div>
        ) : (
          renderScreenBox(false)
        )}
      </div>

      {device.platform === 'ios' && device.capabilities?.carplayLimitationNote && (
        <div style={{ fontSize: 11, color: 'var(--amber)', background: 'var(--amber-soft)', padding: '5px 8px', borderRadius: 6 }}>
          {device.capabilities.carplayLimitationNote}
        </div>
      )}

      {streamError && device.status === 'online' && !iosNoScreenSource && (
        <div style={{ fontSize: 11, color: 'var(--amber)', textAlign: 'center' }}>{streamError}</div>
      )}

      {/* Hardware & Text Controls (active for Android / capable simulators/WDA) */}
      <div className="hardware-dock">
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_BACK')} disabled={!canTouch} title="Back">
          <ArrowLeft size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_HOME')} disabled={device.status !== 'online' || (!canTouch && !capabilities?.ios.wdaReachable)} title="Home">
          <Home size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_APP_SWITCH')} disabled={!canTouch} title="Recents">
          <Square size={12} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_VOLUME_DOWN')} disabled={!canTouch} title="Vol -">
          <Volume1 size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_VOLUME_UP')} disabled={!canTouch} title="Vol +">
          <Volume2 size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_POWER')} disabled={!canTouch} title="Power">
          <Power size={13} />
        </button>
        {device.platform === 'android' && (
          <button className="btn btn-sm" onClick={handleRotate} disabled={!canTouch} title="Rotate">
            <RotateCw size={13} />
          </button>
        )}
      </div>

      <form className="text-inject-bar" onSubmit={handleSendText}>
        <input
          className="input"
          placeholder={canTouch ? 'Type text onto device...' : 'Text injection requires Android or WDA/idb'}
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          disabled={!canTouch}
        />
        <button className="btn btn-sm btn-primary" type="submit" disabled={!canTouch || !textInput}>
          <Send size={12} />
        </button>
        <button className="btn btn-sm" type="button" disabled={!canTouch} onClick={() => sendKey('KEYCODE_ENTER')} title="Enter">
          <CornerDownLeft size={12} />
        </button>
        <button className="btn btn-sm" type="button" disabled={!canTouch} onClick={() => sendKey('KEYCODE_DEL')} title="Backspace">
          <Delete size={12} />
        </button>
      </form>

      <form className="text-inject-bar" onSubmit={handleOpenUrl}>
        <input
          className="input"
          placeholder="Deep Link / URL (https://...)"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          disabled={device.status !== 'online' || (device.platform === 'ios' && !capabilities?.ios.simctl)}
        />
        <button
          className="btn btn-sm"
          type="submit"
          disabled={device.status !== 'online' || !urlInput.trim() || (device.platform === 'ios' && !capabilities?.ios.simctl)}
        >
          <Link2 size={12} />
          Open
        </button>
      </form>

      {fullscreen && (
        <div className="modal-backdrop" onClick={() => setFullscreen(false)}>
          <div className="modal-card fullscreen" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>
                {device.name} — Full-Screen View ({device.resolution || 'Live'})
              </span>
              <button className="btn btn-sm" onClick={() => setFullscreen(false)}>
                <Minimize2 size={13} />
                Exit Full Screen
              </button>
            </div>
            <div className="modal-body" style={{ display: 'grid', placeItems: 'center', background: '#05070b' }}>
              {renderScreenBox(true)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
