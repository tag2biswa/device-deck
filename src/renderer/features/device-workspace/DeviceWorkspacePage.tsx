import {
  ArrowLeft,
  Camera,
  CornerDownLeft,
  Cpu,
  Delete,
  FolderOpen,
  Fullscreen,
  Home,
  Link2,
  Maximize2,
  Minimize2,
  Package,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Send,
  ShieldAlert,
  Smartphone,
  Square,
  Terminal,
  Video,
  Volume1,
  Volume2,
  ZoomIn
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AndroidInputPayload,
  EnvironmentCapabilities,
  ManagedDevice,
  NavSectionId,
  ScreenCaptureResult,
  VideoFramePacket
} from '../../../shared/types/device';
import type { CarPlayStateSnapshot } from '../../../shared/types/iosCarplay';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  selectedAndroidId: string | null;
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  capabilities: EnvironmentCapabilities | null;
  onSelectAndroid: (id: string) => void;
  onSelectIos: (id: string) => void;
  onRefresh: () => void;
  onNavigate: (section: NavSectionId) => void;
}

interface TouchRipple {
  id: number;
  xPct: number;
  yPct: number;
}

function extractAvcCodecString(spsPayload: Uint8Array): string {
  for (let i = 0; i <= spsPayload.length - 8; i++) {
    const is3Byte = spsPayload[i] === 0 && spsPayload[i + 1] === 0 && spsPayload[i + 2] === 1;
    const is4Byte =
      i <= spsPayload.length - 9 &&
      spsPayload[i] === 0 &&
      spsPayload[i + 1] === 0 &&
      spsPayload[i + 2] === 0 &&
      spsPayload[i + 3] === 1;
    const nalStart = is4Byte ? i + 4 : is3Byte ? i + 3 : -1;
    if (nalStart !== -1 && (spsPayload[nalStart] & 0x1f) === 7 && nalStart + 3 < spsPayload.length) {
      const p = spsPayload[nalStart + 1].toString(16).padStart(2, '0');
      const c = spsPayload[nalStart + 2].toString(16).padStart(2, '0');
      const l = spsPayload[nalStart + 3].toString(16).padStart(2, '0');
      return `avc1.${p}${c}${l}`;
    }
  }
  return 'avc1.640028';
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function parseDeviceResolution(resStr?: string): { width: number; height: number } {
  const m = resStr?.match(/^(\d+)x(\d+)$/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 1080, height: 2400 };
}

export function DeviceWorkspacePage({
  devices,
  selectedAndroidId,
  androidDevice,
  iosDevice,
  capabilities,
  onSelectAndroid,
  onSelectIos,
  onRefresh,
  onNavigate
}: Props) {
  const [androidShot, setAndroidShot] = useState<ScreenCaptureResult | null>(null);
  const [androidCaptureBusy, setAndroidCaptureBusy] = useState(false);
  const [androidError, setAndroidError] = useState<string | null>(null);
  const [mirrorActive, setMirrorActive] = useState(false);
  const [mirrorInfo, setMirrorInfo] = useState<string | null>(null);
  const [recordingActive, setRecordingActive] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [ripples, setRipples] = useState<TouchRipple[]>([]);
  const [iosMessage, setIosMessage] = useState<string | null>(null);
  const [iosShot, setIosShot] = useState<ScreenCaptureResult | null>(null);
  const [iosCaptureBusy, setIosCaptureBusy] = useState(false);
  const [iosSyslogActive, setIosSyslogActive] = useState(false);
  const [carplayState, setCarplayState] = useState<CarPlayStateSnapshot | null>(null);

  // Stream & Resizable layout controls
  const [maxSize, setMaxSize] = useState(1080);
  const [videoBitRate, setVideoBitRate] = useState(4_000_000);
  const [maxFps, setMaxFps] = useState(30);
  const [splitPct, setSplitPct] = useState(55);
  const [androidHeightPx, setAndroidHeightPx] = useState<number | null>(null);
  const [androidExpanded, setAndroidExpanded] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const configNalRef = useRef<Uint8Array | null>(null);
  const configuredCodecRef = useRef<string | null>(null);
  const waitingForKeyRef = useRef<boolean>(true);
  const dragStartRef = useRef<{ clientX: number; clientY: number; devX: number; devY: number; time: number } | null>(null);
  const wheelLockRef = useRef<number>(0);

  const androidDevices = devices.filter((d) => d.platform === 'android');
  const iosDevices = devices.filter((d) => d.platform === 'ios');
  const activeAndroidId = androidDevice?.id ?? selectedAndroidId;

  const resetDecoder = () => {
    if (decoderRef.current && decoderRef.current.state !== 'closed') {
      try {
        decoderRef.current.close();
      } catch {
        // ignore close errors
      }
    }
    decoderRef.current = null;
    configNalRef.current = null;
    configuredCodecRef.current = null;
    waitingForKeyRef.current = true;
  };

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    const unsubStatus = api.onMirrorStatus((st) => {
      if (st.deviceId !== activeAndroidId) return;
      setMirrorActive(st.active);
      setMirrorInfo(st.message ?? null);
      if (!st.active) {
        resetDecoder();
      }
      if (st.mode === 'error' && st.message) {
        setAndroidError(st.message);
      } else if (st.mode === 'disconnected') {
        setAndroidError(st.message ?? 'Device disconnected — mirror stopped.');
      }
    });

    const unsubFrame = api.onVideoFrame((pkt: VideoFramePacket) => {
      if (pkt.deviceId !== activeAndroidId) return;
      if (typeof VideoDecoder === 'undefined') {
        setAndroidError('WebCodecs VideoDecoder is unavailable in this runtime.');
        return;
      }

      const payload = pkt.data instanceof Uint8Array ? pkt.data : new Uint8Array(pkt.data);

      if (pkt.isConfig) {
        configNalRef.current = payload;
        const codec = extractAvcCodecString(payload);
        if (!decoderRef.current || decoderRef.current.state === 'closed' || configuredCodecRef.current !== codec) {
          resetDecoder();
          configNalRef.current = payload;
          configuredCodecRef.current = codec;
          const decoder = new VideoDecoder({
            output: (frame) => {
              for (const c of [canvasRef.current, modalCanvasRef.current]) {
                if (!c) continue;
                if (c.width !== frame.displayWidth || c.height !== frame.displayHeight) {
                  c.width = frame.displayWidth;
                  c.height = frame.displayHeight;
                }
                c.getContext('2d')?.drawImage(frame, 0, 0);
              }
              frame.close();
            },
            error: (err) => {
              setAndroidError(`VideoDecoder error: ${err.message}`);
              waitingForKeyRef.current = true;
            }
          });
          decoder.configure({
            codec,
            hardwareAcceleration: 'prefer-hardware',
            optimizeForLatency: true
          });
          decoderRef.current = decoder;
        }
        return;
      }

      const decoder = decoderRef.current;
      if (!decoder || decoder.state !== 'configured') return;

      if (waitingForKeyRef.current && !pkt.isKeyFrame) {
        return;
      }

      let chunkData = payload;
      if (pkt.isKeyFrame && configNalRef.current) {
        chunkData = concatBytes(configNalRef.current, payload);
        waitingForKeyRef.current = false;
      }

      try {
        decoder.decode(
          new EncodedVideoChunk({
            type: pkt.isKeyFrame ? 'key' : 'delta',
            timestamp: pkt.timestampUs,
            data: chunkData
          })
        );
      } catch {
        waitingForKeyRef.current = true;
      }
    });

    return () => {
      unsubStatus();
      unsubFrame();
      resetDecoder();
    };
  }, [activeAndroidId]);

  useEffect(() => {
    return () => {
      resetDecoder();
    };
  }, [activeAndroidId]);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();
    void api.getCarPlayState().then((s) => setCarplayState(s));
    const unsubCp = api.onCarPlayStateUpdated((s) => setCarplayState(s));
    const unsubSys = api.onIosSyslogStatus((st) => {
      if (!iosDevice || st.deviceId === iosDevice.id) {
        setIosSyslogActive(st.active);
      }
    });
    return () => {
      unsubCp();
      unsubSys();
    };
  }, [iosDevice]);

  const handleSelectAndroid = (id: string) => {
    if (mirrorActive && activeAndroidId && hasAutolabBridge()) {
      void getAutolabApi().stopAndroidMirror(activeAndroidId);
    }
    setMirrorActive(false);
    setMirrorInfo(null);
    setAndroidShot(null);
    setAndroidError(null);
    resetDecoder();
    onSelectAndroid(id);
  };

  const startSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(25, Math.min(82, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startScreenResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const stageEl = stageRef.current;
    const startY = e.clientY;
    const initialHeight =
      androidHeightPx ?? Math.max(300, Math.round((stageEl?.clientHeight ?? 480) - 36));

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientY - startY;
      setAndroidHeightPx(Math.max(240, Math.min(1200, Math.round(initialHeight + delta))));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleAndroidScreenshot = async () => {
    if (!androidDevice) return;
    setAndroidCaptureBusy(true);
    setAndroidError(null);
    try {
      const shot = await getAutolabApi().captureScreenshot(androidDevice.id);
      setAndroidShot(shot);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to capture Android screenshot');
    } finally {
      setAndroidCaptureBusy(false);
    }
  };

  const handleSaveScreenshot = async () => {
    if (!androidDevice) return;
    const res = await getAutolabApi().saveScreenshotAs(androidDevice.id);
    if (res.message) setStatusNotice(res.message);
  };

  const handleToggleAndroidMirror = async () => {
    if (!androidDevice) return;
    if (!capabilities?.scrcpy.available) {
      setAndroidError(
        capabilities?.scrcpy.reason ?? 'scrcpy is not installed. Use Screenshot for real PNG frames.'
      );
      return;
    }
    setAndroidError(null);
    const api = getAutolabApi();
    try {
      if (!mirrorActive) {
        setAndroidShot(null);
        const res = await api.startAndroidMirror(androidDevice.id, { maxSize, videoBitRate, maxFps });
        if (!res.ok) {
          setAndroidError(res.message);
          return;
        }
        setMirrorActive(true);
        setMirrorInfo(`Connecting ${maxSize}p @ ${maxFps}fps...`);
      } else {
        await api.stopAndroidMirror(androidDevice.id);
        setMirrorActive(false);
        setMirrorInfo(null);
        resetDecoder();
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to toggle embedded mirror');
    }
  };

  const handleToggleRecording = async () => {
    if (!androidDevice) return;
    const api = getAutolabApi();
    try {
      if (!recordingActive) {
        const res = await api.startAndroidRecording(androidDevice.id, { maxSize, videoBitRate, maxFps });
        if (res.ok) {
          setRecordingActive(true);
          setStatusNotice(res.message);
        } else if (res.message !== 'Screen recording cancelled.') {
          setAndroidError(res.message);
        }
      } else {
        const res = await api.stopAndroidRecording(androidDevice.id);
        setRecordingActive(false);
        setStatusNotice(res.message);
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Recording error');
    }
  };

  const sendInput = async (payload: AndroidInputPayload) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    try {
      const res = await getAutolabApi().sendAndroidInput(androidDevice.id, payload);
      if (!res.ok) setAndroidError(res.message);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to send input');
    }
  };

  const toPhysicalCoords = (el: HTMLElement, clientX: number, clientY: number) => {
    const rect = el.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const phys = parseDeviceResolution(androidDevice?.resolution);
    return {
      devX: Math.round(xPct * phys.width),
      devY: Math.round(yPct * phys.height),
      xPct: xPct * 100,
      yPct: yPct * 100
    };
  };

  const addRipple = (xPct: number, yPct: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-4), { id, xPct, yPct }]);
    setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 450);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    e.currentTarget.focus();
    const coords = toPhysicalCoords(e.currentTarget, e.clientX, e.clientY);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      devX: coords.devX,
      devY: coords.devY,
      time: Date.now()
    };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toPhysicalCoords(e.currentTarget, e.clientX, e.clientY);
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    const elapsed = Date.now() - start.time;

    addRipple(end.xPct, end.yPct);

    if (dist < 10) {
      if (elapsed > 550) {
        void sendInput({
          type: 'swipe',
          x1: start.devX,
          y1: start.devY,
          x2: start.devX,
          y2: start.devY,
          durationMs: 700
        });
      } else {
        void sendInput({ type: 'tap', x: end.devX, y: end.devY });
      }
    } else {
      void sendInput({
        type: 'swipe',
        x1: start.devX,
        y1: start.devY,
        x2: end.devX,
        y2: end.devY,
        durationMs: Math.max(150, Math.min(800, elapsed))
      });
    }
  };

  const handleWheelScroll = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    const now = Date.now();
    if (now - wheelLockRef.current < 180) return;
    wheelLockRef.current = now;

    const phys = parseDeviceResolution(androidDevice.resolution);
    const cx = Math.round(phys.width / 2);
    const cy = Math.round(phys.height / 2);
    const dy = e.deltaY > 0 ? -360 : 360;
    void sendInput({ type: 'swipe', x1: cx, y1: cy, x2: cx, y2: cy + dy, durationMs: 220 });
  };

  const handleSurfaceKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      void sendInput({ type: 'key', key: 'KEYCODE_DEL' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void sendInput({ type: 'key', key: 'KEYCODE_ENTER' });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      void sendInput({ type: 'key', key: 'KEYCODE_BACK' });
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      void sendInput({ type: 'text', text: e.key });
    }
  };

  const screenStyle =
    androidHeightPx !== null
      ? { height: `${androidHeightPx}px`, width: 'auto', maxWidth: 'none' }
      : { maxHeight: '100%', maxWidth: '100%', width: 'auto', height: 'auto' };

  const bezelSizingClass = androidHeightPx === null ? 'max-h-full max-w-full' : 'shrink-0';
  const isAndroidDisconnected = Boolean(selectedAndroidId && !androidDevice);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-5 py-2">
        <div>
          <h1 className="text-sm font-bold text-slate-100">Dual-Device Workspace</h1>
          <p className="text-[11px] text-slate-400">
            Embedded scrcpy H.264 stream, screen recording, touch/scroll/keyboard &amp; independent iPhone panel
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setSplitPct(55);
              setAndroidHeightPx(null);
              setAndroidExpanded(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Layout
          </button>
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Scan Fleet
          </button>
        </div>
      </div>

      {/* 3 Separate Connection Indicators */}
      <div className="grid grid-cols-1 gap-2 border-b border-slate-800 bg-slate-950/80 px-4 py-1.5 text-[11px] sm:grid-cols-3">
        <div className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <span className="text-slate-400">1. HU ↔ Workstation (ADB):</span>
          <StatusPill state={androidDevice?.connectionState ?? 'offline'} label={androidDevice ? androidDevice.connectionState : 'none'} />
        </div>
        <div className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <span className="text-slate-400">2. iPhone ↔ Workstation (USB):</span>
          <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice ? `${iosDevice.connectionState}` : 'none'} />
        </div>
        <div className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1">
          <span className="text-slate-400">3. iPhone ↔ HU (CarPlay):</span>
          <span className="font-mono text-cyan-300">
            {carplayState?.state ?? 'DISCONNECTED'} ({carplayState?.evidenceMode ?? 'inferred'})
          </span>
        </div>
      </div>

      <div ref={splitContainerRef} className="flex flex-1 min-h-0 overflow-hidden p-3">
        {/* LEFT PANEL: ANDROID HEAD UNIT */}
        <section
          style={{ width: androidExpanded ? '100%' : `${splitPct}%` }}
          className="flex min-w-[320px] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
        >
          {/* Header + Shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-blue-300">
                Android Head Unit
              </span>
              <div className="ml-2 hidden items-center gap-1 sm:inline-flex">
                <button
                  onClick={() => onNavigate('files')}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700"
                  title="Open File Explorer"
                >
                  <FolderOpen className="h-3 w-3" /> Files
                </button>
                <button
                  onClick={() => onNavigate('apps')}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700"
                  title="Open Application Manager"
                >
                  <Package className="h-3 w-3" /> Apps
                </button>
                <button
                  onClick={() => onNavigate('logs')}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700"
                  title="Open Logcat & Diagnostics"
                >
                  <Terminal className="h-3 w-3" /> Logs
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={activeAndroidId ?? ''}
                onChange={(e) => handleSelectAndroid(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              >
                <option value="">-- Select Android Device --</option>
                {androidDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.connectionState})
                  </option>
                ))}
                {isAndroidDisconnected && selectedAndroidId && (
                  <option value={selectedAndroidId}>{selectedAndroidId} (disconnected)</option>
                )}
              </select>
              <StatusPill
                state={androidDevice?.connectionState ?? 'offline'}
                label={androidDevice?.connectionState ?? (isAndroidDisconnected ? 'disconnected' : 'none')}
              />
            </div>
          </div>

          {/* Mirror & Stream Parameters Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-3.5 py-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => void handleToggleAndroidMirror()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${
                  mirrorActive
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {mirrorActive ? <Square className="h-3 w-3 text-rose-400" /> : <Play className="h-3 w-3 text-emerald-400" />}
                {mirrorActive ? 'Stop Mirror' : 'Start Mirror'}
              </button>
              <button
                onClick={() => void handleAndroidScreenshot()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online' || androidCaptureBusy}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
                {androidCaptureBusy ? 'Capturing...' : 'Snap'}
              </button>
              <button
                onClick={() => void handleSaveScreenshot()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Save PNG screenshot to file"
              >
                <Save className="h-3 w-3" />
              </button>
              <button
                onClick={() => void handleToggleRecording()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium disabled:opacity-40 ${
                  recordingActive
                    ? 'border-rose-500 bg-rose-600 text-white'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
                title="Record Android screen to MP4"
              >
                <Video className="h-3.5 w-3.5" />
                {recordingActive ? 'Stop Rec' : 'Rec'}
              </button>
            </div>

            {/* Stream quality & sizing controls */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <select
                value={maxSize}
                onChange={(e) => setMaxSize(Number(e.target.value))}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-slate-200"
                title="Max resolution"
              >
                <option value={720}>720p</option>
                <option value={1080}>1080p</option>
                <option value={1440}>1440p</option>
                <option value={1920}>1920p</option>
              </select>
              <select
                value={videoBitRate}
                onChange={(e) => setVideoBitRate(Number(e.target.value))}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-slate-200"
                title="Video bitrate"
              >
                <option value={2_000_000}>2M</option>
                <option value={4_000_000}>4M</option>
                <option value={8_000_000}>8M</option>
                <option value={12_000_000}>12M</option>
              </select>
              <select
                value={maxFps}
                onChange={(e) => setMaxFps(Number(e.target.value))}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-slate-200"
                title="Max FPS"
              >
                <option value={15}>15fps</option>
                <option value={30}>30fps</option>
                <option value={60}>60fps</option>
              </select>

              <label className="inline-flex items-center gap-1 text-slate-300">
                <ZoomIn className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="range"
                  min={260}
                  max={1050}
                  step={20}
                  value={androidHeightPx ?? 480}
                  onChange={(e) => setAndroidHeightPx(Number(e.target.value))}
                  className="w-16 accent-blue-500"
                />
              </label>
              {androidHeightPx !== null && (
                <button
                  onClick={() => setAndroidHeightPx(null)}
                  className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                >
                  Fit
                </button>
              )}
              <button
                onClick={() => setFullscreenOpen(true)}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Full-screen view"
              >
                <Fullscreen className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setAndroidExpanded((v) => !v)}
                className="rounded border border-slate-700 bg-slate-800 p-1 text-slate-200 hover:bg-slate-700"
                title={androidExpanded ? 'Restore split view' : 'Expand Android panel'}
              >
                {androidExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {statusNotice && (
            <div className="flex items-center justify-between border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] text-emerald-200">
              <span>{statusNotice}</span>
              <button onClick={() => setStatusNotice(null)} className="underline">
                Dismiss
              </button>
            </div>
          )}

          {/* Embedded Screen Visualization Area */}
          <div
            ref={stageRef}
            className="flex flex-1 min-h-0 flex-col items-center justify-center overflow-auto bg-slate-950 p-3"
          >
            {isAndroidDisconnected && selectedAndroidId ? (
              <div className="max-w-sm rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 text-center space-y-3">
                <div className="text-sm font-semibold text-amber-200">Device Disconnected</div>
                <p className="font-mono text-xs text-amber-300/80">{selectedAndroidId}</p>
                <button
                  onClick={async () => {
                    const res = await getAutolabApi().reconnectAndroidDevice(selectedAndroidId);
                    setStatusNotice(res.message);
                    onRefresh();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Attempt Reconnect
                </button>
              </div>
            ) : !androidDevice ? (
              <div className="max-w-sm rounded-xl border border-dashed border-slate-800 p-6 text-center">
                <Cpu className="mx-auto h-8 w-8 text-slate-600" />
                <div className="mt-2 text-sm font-semibold text-slate-300">No Android Head Unit Connected</div>
                <p className="mt-1 text-xs text-slate-500">
                  Connect an Android device via USB debugging or pair ADB over Wi-Fi in Device Manager.
                </p>
              </div>
            ) : androidDevice.connectionState !== 'online' ? (
              <div className="max-w-sm rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center space-y-2">
                <div className="text-sm font-semibold text-amber-200">
                  {androidDevice.name} is {androidDevice.connectionState}
                </div>
                <p className="text-xs text-amber-300/80">
                  {androidDevice.connectionState === 'unauthorized'
                    ? 'Accept the "Allow USB debugging?" authorization prompt on the Head Unit.'
                    : 'Device is offline. Verify USB cable or click Reconnect.'}
                </p>
                <button
                  onClick={async () => {
                    const res = await getAutolabApi().reconnectAndroidDevice(androidDevice.id);
                    setStatusNotice(res.message);
                    onRefresh();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <RotateCw className="h-3.5 w-3.5" /> Reconnect
                </button>
              </div>
            ) : mirrorActive ? (
              <div
                className={`relative flex ${bezelSizingClass} items-center justify-center rounded-2xl border-2 border-slate-700 bg-black p-1.5 shadow-2xl`}
              >
                <div
                  tabIndex={0}
                  onPointerDown={handlePointerDown}
                  onPointerUp={handlePointerUp}
                  onWheel={handleWheelScroll}
                  onKeyDown={handleSurfaceKeyDown}
                  className="relative flex h-full w-full cursor-crosshair select-none items-center justify-center overflow-hidden rounded-xl outline-none"
                >
                  <canvas ref={canvasRef} style={screenStyle} className="block object-contain" />
                  {ripples.map((r) => (
                    <span
                      key={r.id}
                      className="pointer-events-none absolute -ml-3 -mt-3 h-6 w-6 animate-ping rounded-full border-2 border-sky-400 bg-sky-400/25"
                      style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }}
                    />
                  ))}
                </div>
                <div
                  onPointerDown={startScreenResize}
                  title="Drag vertically to resize screen"
                  className="absolute bottom-1 right-1 h-4 w-4 cursor-nwse-resize rounded-br-lg border-b-2 border-r-2 border-blue-400/80 hover:border-blue-300"
                />
              </div>
            ) : androidShot ? (
              <div className={`flex ${bezelSizingClass} flex-col items-center gap-1.5`}>
                <div
                  className={`relative flex ${bezelSizingClass} items-center justify-center rounded-2xl border-2 border-slate-700 bg-black p-1.5 shadow-2xl`}
                >
                  <div
                    tabIndex={0}
                    onPointerDown={handlePointerDown}
                    onPointerUp={handlePointerUp}
                    onWheel={handleWheelScroll}
                    onKeyDown={handleSurfaceKeyDown}
                    className="relative flex cursor-crosshair select-none items-center justify-center overflow-hidden rounded-xl outline-none"
                  >
                    <img
                      src={androidShot.dataUrl}
                      alt={androidDevice.name}
                      style={screenStyle}
                      className="pointer-events-none block object-contain"
                    />
                    {ripples.map((r) => (
                      <span
                        key={r.id}
                        className="pointer-events-none absolute -ml-3 -mt-3 h-6 w-6 animate-ping rounded-full border-2 border-sky-400 bg-sky-400/25"
                        style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }}
                      />
                    ))}
                  </div>
                  <div
                    onPointerDown={startScreenResize}
                    title="Drag vertically to resize screen"
                    className="absolute bottom-1 right-1 h-4 w-4 cursor-nwse-resize rounded-br-lg border-b-2 border-r-2 border-blue-400/80 hover:border-blue-300"
                  />
                </div>
                <span className="font-mono text-[10.5px] text-slate-500">
                  ADB Screenshot · {androidShot.byteLength.toLocaleString()} bytes · {androidShot.capturedAt.slice(11, 19)}
                </span>
              </div>
            ) : (
              <div className="max-w-sm rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
                <Play className="mx-auto h-8 w-8 text-emerald-400" />
                <div className="mt-2 text-sm font-semibold text-slate-200">{androidDevice.name} Ready</div>
                <p className="mt-1 text-xs text-slate-400">
                  Click <strong>Start Mirror</strong> to stream live H.264 video directly inside this resizable panel.
                </p>
              </div>
            )}

            {androidError && (
              <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
                {androidError}
              </div>
            )}
          </div>

          {/* Embedded Hardware & Text Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/80 px-3 py-1.5">
            <div className="flex items-center gap-1">
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_BACK' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Back"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_HOME' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Home"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Home className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_APP_SWITCH' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Recents"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Square className="h-3 w-3" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_VOLUME_DOWN' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Vol -"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Volume1 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_VOLUME_UP' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Vol +"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_POWER' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Power"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Power className="h-3.5 w-3.5" />
              </button>
            </div>

            <form
              className="flex flex-1 items-center gap-1.5 min-w-[160px]"
              onSubmit={(e) => {
                e.preventDefault();
                if (!textInput) return;
                void sendInput({ type: 'text', text: textInput });
                setTextInput('');
              }}
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type text to HU (or click screen & type)..."
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-blue-500 disabled:opacity-40"
              />
              <button
                type="submit"
                disabled={!androidDevice || androidDevice.connectionState !== 'online' || !textInput}
                className="rounded bg-blue-600 p-1.5 text-white hover:bg-blue-500 disabled:opacity-40"
                title="Send text"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_ENTER' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Enter"
              >
                <CornerDownLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_DEL' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Backspace"
              >
                <Delete className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Device Info Footer */}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-3.5 py-2 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-500">Serial</div>
              <div className="truncate font-mono text-slate-200">{androidDevice?.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">OS / SDK</div>
              <div className="truncate font-mono text-slate-200">
                {androidDevice?.osVersion ?? '—'} {androidDevice?.sdkVersion ? `(API ${androidDevice.sdkVersion})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Stream / Res</div>
              <div className="truncate font-mono text-slate-200">
                {mirrorInfo ? mirrorInfo.replace('Streaming ', '') : androidDevice?.resolution ?? '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Transport</div>
              <div className="truncate font-mono uppercase text-slate-200">{androidDevice?.connectionType ?? '—'}</div>
            </div>
          </div>
        </section>

        {/* Draggable Split Resizer */}
        {!androidExpanded && (
          <div
            onMouseDown={startSplitResize}
            title="Drag to resize Android HU & iPhone panels"
            className="mx-1.5 w-1.5 shrink-0 cursor-col-resize rounded-full bg-slate-800 transition hover:bg-blue-500"
          />
        )}

        {/* RIGHT PANEL: IPHONE / CARPLAY (Phase 4 Real Integration & Honest Capabilities) */}
        {!androidExpanded && (
          <section className="flex flex-1 min-w-[260px] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3.5 py-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  iPhone / CarPlay
                </span>
                <button
                  onClick={() => onNavigate('iphone')}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10.5px] text-slate-300 hover:bg-slate-700"
                  title="Open iPhone & CarPlay Center"
                >
                  <Link2 className="h-3 w-3" /> CarPlay Center
                </button>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={iosDevice?.id ?? ''}
                  onChange={(e) => onSelectIos(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                >
                  <option value="">-- Select iPhone --</option>
                  {iosDevices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.connectionState})
                    </option>
                  ))}
                </select>
                <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice?.connectionState ?? 'none'} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-3.5 py-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  disabled
                  title="Headless live iOS framebuffer streaming is not supported publicly over USB"
                  className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-500"
                >
                  <Play className="h-3 w-3" />
                  Live Mirror (Unsupported)
                </button>
                <button
                  onClick={async () => {
                    if (!iosDevice) return;
                    setIosCaptureBusy(true);
                    setIosMessage(null);
                    try {
                      const res = await getAutolabApi().captureScreenshot(iosDevice.id);
                      setIosShot(res);
                      setIosMessage(`Captured iPhone PNG (${Math.round(res.byteLength / 1024)} KB)`);
                    } catch (err) {
                      setIosMessage(err instanceof Error ? err.message : 'Screenshot failed');
                    } finally {
                      setIosCaptureBusy(false);
                    }
                  }}
                  disabled={!iosDevice || iosCaptureBusy}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                >
                  <Camera className="h-3.5 w-3.5" />
                  {iosCaptureBusy ? 'Capturing...' : 'Screenshot'}
                </button>
                <button
                  onClick={async () => {
                    if (!iosDevice) return;
                    const res = iosSyslogActive
                      ? await getAutolabApi().stopIosSyslog(iosDevice.id)
                      : await getAutolabApi().startIosSyslog(iosDevice.id);
                    setIosMessage(res.message);
                  }}
                  disabled={!iosDevice || !iosDevice.paired}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium disabled:opacity-40 ${
                    iosSyslogActive
                      ? 'bg-rose-600 text-white'
                      : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Terminal className="h-3 w-3" />
                  {iosSyslogActive ? 'Stop Syslog' : 'Syslog'}
                </button>
              </div>
              <span className="font-mono text-[10.5px] text-cyan-300">
                CarPlay: {carplayState?.state ?? 'DISCONNECTED'}
              </span>
            </div>

            <div className="flex flex-1 min-h-0 flex-col items-center justify-center overflow-auto bg-slate-950 p-4">
              {iosShot ? (
                <div className="flex flex-col items-center gap-2">
                  <div className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[10.5px] text-amber-200">
                    Static iPhone Screenshot (Not a Live Stream)
                  </div>
                  <img src={iosShot.dataUrl} alt={iosDevice?.name ?? 'iPhone'} className="max-h-[420px] rounded-xl border border-slate-700 object-contain" />
                  <span className="font-mono text-[10.5px] text-slate-500">
                    {iosShot.byteLength.toLocaleString()} bytes · {iosShot.capturedAt.slice(11, 19)}
                  </span>
                </div>
              ) : (
                <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900/70 p-5">
                  <div className="flex items-center gap-2 text-amber-300">
                    <ShieldAlert className="h-5 w-5 shrink-0" />
                    <span className="text-sm font-semibold">
                      {iosDevice ? `${iosDevice.name} — iOS & CarPlay Status` : 'No iPhone Connected'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    {capabilities?.ios.limitationsSummary ??
                      'Apple iOS restricts headless framebuffer mirroring, USB remote touch injection, and CarPlay UI automation.'}
                  </p>
                  {capabilities && capabilities.ios.missingTools.length > 0 && (
                    <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Missing Host Prerequisites
                      </div>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-amber-200">
                        {capabilities.ios.missingTools.map((tool) => (
                          <li key={tool}>• {tool}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {iosMessage && <div className="mt-3 text-xs text-amber-300">{iosMessage}</div>}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-3.5 py-2 text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] uppercase text-slate-500">UDID</div>
                <div className="truncate font-mono text-slate-200">{iosDevice?.serial ?? '—'}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500">iOS / Model</div>
                <div className="truncate font-mono text-slate-200">
                  {iosDevice ? `${iosDevice.osVersion ?? '—'} · ${iosDevice.model}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500">Trust / Pair</div>
                <div className="truncate font-mono text-slate-200">
                  {iosDevice ? (iosDevice.paired ? 'Trusted' : 'Unpaired') : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-slate-500">CarPlay ({carplayState?.transport ?? '—'})</div>
                <div className="truncate font-mono text-cyan-300">{carplayState?.state ?? 'DISCONNECTED'}</div>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Full-Screen Modal */}
      {fullscreenOpen && androidDevice && (
        <div className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 p-4" onClick={() => setFullscreenOpen(false)}>
          <div
            className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-sm font-bold text-slate-100">
              {androidDevice.name} — Full-Screen View ({mirrorInfo ?? androidDevice.resolution ?? 'Live'})
            </span>
            <button
              onClick={() => setFullscreenOpen(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-slate-200"
            >
              <Minimize2 className="h-3.5 w-3.5" /> Exit Full Screen
            </button>
          </div>
          <div className="flex flex-1 min-h-0 items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <div
              tabIndex={0}
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onWheel={handleWheelScroll}
              onKeyDown={handleSurfaceKeyDown}
              className="relative flex max-h-full max-w-full cursor-crosshair select-none items-center justify-center overflow-hidden rounded-2xl border-2 border-slate-700 bg-black p-1.5 outline-none"
            >
              {mirrorActive ? (
                <canvas ref={modalCanvasRef} className="block max-h-[85vh] max-w-full object-contain" />
              ) : androidShot ? (
                <img src={androidShot.dataUrl} alt={androidDevice.name} className="block max-h-[85vh] max-w-full object-contain" />
              ) : (
                <div className="p-12 text-xs text-slate-400">Start Mirror or take a Snapshot to view full-screen.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
