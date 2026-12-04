import type { DiagnosticLogEntry, DiagnosticLogLevel } from '../types/device';
import type {
  AutomotiveProfileDomain,
  AutomotiveSubProfile,
  EventDetectionRule,
  LogFilterConfig
} from '../types/diagnostics';

export const LOG_LEVEL_PRIORITY: Record<DiagnosticLogLevel, number> = {
  V: 0,
  D: 1,
  I: 2,
  W: 3,
  E: 4,
  F: 5
};

export const AUTOMOTIVE_DOMAIN_LABELS: Record<AutomotiveProfileDomain, string> = {
  bluetooth: 'Bluetooth',
  carplay: 'CarPlay',
  'android-auto': 'Android Auto',
  'automotive-framework': 'Automotive Framework',
  'system-diagnostics': 'System Diagnostics'
};

export const AUTOMOTIVE_SUB_PROFILES: AutomotiveSubProfile[] = [
  // Bluetooth
  {
    id: 'bt-adapter-stack',
    domain: 'bluetooth',
    name: 'Adapter, Manager & Stack',
    description: 'BluetoothAdapter, BluetoothManager, stack init, btif, bta',
    keywords: ['BluetoothAdapter', 'BluetoothManager', 'BluetoothService', 'bt_stack', 'btif', 'bta_'],
    tags: ['BluetoothAdapter', 'BluetoothManagerService', 'BluetoothAdapterService', 'bt_btif', 'bt_bta'],
    regexPattern: 'BluetoothAdapter|BluetoothManager|Bluetooth.*Service|bt_stack|btif|bta_'
  },
  {
    id: 'bt-discovery-pairing',
    domain: 'bluetooth',
    name: 'Discovery, Pairing, Bond & Auth',
    description: 'Scan/discovery, SSP passkey, pairing, bonding state transitions, authentication',
    keywords: ['bond', 'pairing', 'passkey', 'PIN', 'discovery', 'ACL', 'SSP'],
    tags: ['BluetoothBondStateMachine', 'AdapterProperties', 'bt_smp', 'bt_btif_dm'],
    regexPattern: 'bond|pair(ing|ed)|passkey|BOND_|SSP|authentication|ACL|discovery'
  },
  {
    id: 'bt-profiles',
    domain: 'bluetooth',
    name: 'Profiles: HFP, A2DP, AVRCP, PBAP, MAP',
    description: 'Hands-Free, A2DP audio streaming, AVRCP metadata, phonebook & message profiles',
    keywords: ['HFP', 'A2DP', 'AVRCP', 'PBAP', 'MAP', 'HeadsetClient', 'A2dpSink'],
    tags: ['HeadsetClient', 'A2dpSink', 'AvrcpController', 'PbapClient', 'MapClient'],
    regexPattern: 'HFP|HeadsetClient|A2DP|A2dpSink|AVRCP|Avrcp|PBAP|Pbap|MAP|MapClient'
  },

  // CarPlay (configurable OEM tags merged dynamically)
  {
    id: 'cp-connectivity',
    domain: 'carplay',
    name: 'CarPlay Connect / Disconnect / Auth / USB / Wi-Fi / BT',
    description: 'CarPlay session connect/disconnect, Bluetooth pairing, Wi-Fi link, USB host/MFi iAP2 authentication',
    keywords: ['CarPlay', 'iAP2', 'MFi', 'WirelessCarPlay', 'usb', 'host', 'ncm', 'Bluetooth', 'wifi'],
    tags: ['CarPlay', 'iAP2', 'ProjectionManager', 'CarLink', 'BluetoothAdapter', 'WifiP2p'],
    regexPattern: 'CarPlay|iAP2|MFi|CarLink|Projection.*(connect|disconnect|auth)|Wireless.*AP|usb.*accessory|iAP2.*ident'
  },
  {
    id: 'cp-session-media',
    domain: 'carplay',
    name: 'CarPlay Projection, Audio, Display, Navigation & Media',
    description: 'Projection session lifecycle, video display stream, CarAudio routing, navigation focus & NowPlaying media',
    keywords: ['CarPlay', 'Projection', 'session', 'audio', 'display', 'Navigation', 'Media', 'AirPlay', 'RTSP'],
    tags: ['CarPlay', 'CarAudio', 'DisplayManager', 'MediaRouter', 'NavigationFocus'],
    regexPattern: 'CarPlay|AirPlay|RTSP|Projection|CarAudio|AudioFocus|DisplayManager|NavigationFocus|NowPlaying|MediaSession'
  },

  // Android Auto
  {
    id: 'aa-projection',
    domain: 'android-auto',
    name: 'Projection Lifecycle & GAL',
    description: 'Gearhead, CarProjection, GAL protocol, session attach/detach & failures',
    keywords: ['Gearhead', 'AndroidAuto', 'GAL', 'CarProjection', 'ProjectionService'],
    tags: ['CAR.PROJECTION', 'GH.', 'CarProjection', 'AndroidAuto'],
    regexPattern: 'Gearhead|AndroidAuto|GAL|CAR\\.PROJECTION|CarProjection|Projection.*(start|fail|end)'
  },
  {
    id: 'aa-transport-media',
    domain: 'android-auto',
    name: 'USB, Wi-Fi, BT, Audio, Nav & Media',
    description: 'AA transport setup, navigation focus, media browser, voice & audio channels',
    keywords: ['Gearhead', 'UsbAccessory', 'CarAudio', 'Navigation', 'MediaBrowser', 'AudioFocus'],
    tags: ['GH.AUDIO', 'GH.NAV', 'GH.MEDIA', 'GH.WIFI', 'GH.USB', 'CarAudioService'],
    regexPattern: 'GH\\.(AUDIO|NAV|MEDIA|WIFI|USB|BT)|UsbAccessory|CarProjection.*Audio|NavigationFocus'
  },

  // Automotive Framework
  {
    id: 'af-car-services',
    domain: 'automotive-framework',
    name: 'CarService, CarPropertyService & VHAL',
    description: 'AAOS CarService, CarPropertyService, Vehicle HAL property reads/writes',
    keywords: ['CarService', 'CarPropertyService', 'VehicleHal', 'VHAL', 'IVehicle'],
    tags: ['CarService', 'CarPropertyService', 'VehicleHal', 'VHAL', 'CarPowerManagementService'],
    regexPattern: 'CarService|CarPropertyService|VehicleHal|VHAL|IVehicle|CarPower|CarInput'
  },
  {
    id: 'af-hals-ipc',
    domain: 'automotive-framework',
    name: 'Audio, BT & Display HALs + Binder + SELinux',
    description: 'Hardware abstraction layers, SystemServer, Binder transactions & SELinux policy',
    keywords: ['AudioFlinger', 'AudioPolicy', 'bluetooth.audio', 'SurfaceFlinger', 'Binder', 'SystemServer', 'avc:'],
    tags: ['AudioFlinger', 'AudioPolicyManager', 'SurfaceFlinger', 'SystemServer', 'Binder', 'audit'],
    regexPattern: 'Audio(HAL|Flinger|Policy)|bluetooth.*hal|DisplayHAL|SurfaceFlinger|Binder|SystemServer|avc:\\s*denied'
  },

  // System Diagnostics
  {
    id: 'sys-crashes-anr',
    domain: 'system-diagnostics',
    name: 'ANR, Java Exceptions, Native Crashes & Tombstones',
    description: 'FATAL EXCEPTION, ANR timeouts, Fatal signal SIGSEGV/SIGABRT, debuggerd tombstones',
    keywords: ['FATAL EXCEPTION', 'AndroidRuntime', 'ANR in', 'tombstone', 'Fatal signal', 'backtrace:'],
    tags: ['AndroidRuntime', 'ActivityManager', 'DEBUG', 'tombstoned', 'Watchdog'],
    regexPattern: 'FATAL EXCEPTION|AndroidRuntime|ANR in|Input dispatching timed out|Fatal signal|tombstone|backtrace:|Watchdog'
  },
  {
    id: 'sys-memory-boot-sec',
    domain: 'system-diagnostics',
    name: 'OOM, LMK, Boot, Permissions & SELinux AVC',
    description: 'OutOfMemoryError, lowmemorykiller, boot delays, SecurityException & AVC denials',
    keywords: ['OutOfMemoryError', 'lowmemorykiller', 'kill', 'boot', 'Permission Denial', 'avc: denied'],
    tags: ['lowmemorykiller', 'lmkd', 'ActivityManager', 'PackageManager', 'audit', 'init'],
    regexPattern: 'OutOfMemory|lowmemorykiller|lmkd|boot.*fail|Permission Denial|SecurityException|avc:\\s*denied'
  }
];

export const BUILTIN_EVENT_RULES: EventDetectionRule[] = [
  {
    id: 'bt-pairing-started',
    name: 'Bluetooth Pairing Started',
    category: 'bluetooth',
    severity: 'info',
    pattern: 'BOND_BONDING|createBond|pairing.*start|SSP.*request|Incoming pairing request',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Bluetooth bonding/pairing initiation pattern in log output (heuristic text match).'
  },
  {
    id: 'bt-pairing-completed',
    name: 'Bluetooth Pairing Completed',
    category: 'bluetooth',
    severity: 'info',
    pattern: 'BOND_BONDED|pairing.*(success|complete)|Bond state.*BONDED',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Bluetooth bonded state completion pattern in log output (heuristic text match).'
  },
  {
    id: 'bt-pairing-rejected',
    name: 'Bluetooth Pairing Rejected / Failed',
    category: 'bluetooth',
    severity: 'warning',
    pattern: 'pairing.*(reject|cancel|fail|denied)|BOND_NONE.*reason|AUTH_FAILED|PIN_OR_KEY_MISSING',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Bluetooth pairing failure or rejection pattern in log output (heuristic text match).'
  },
  {
    id: 'bt-device-disconnected',
    name: 'Bluetooth / Device Link Disconnected',
    category: 'bluetooth',
    severity: 'warning',
    pattern: 'ACL_DISCONNECTED|STATE_DISCONNECTED|Bluetooth.*disconnected|A2DP.*disconnected|HFP.*disconnected',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Bluetooth ACL or profile disconnection log indicator.'
  },
  {
    id: 'projection-started',
    name: 'Projection Session Started (CarPlay / AA)',
    category: 'projection',
    severity: 'info',
    pattern: '(CarPlay|AndroidAuto|Projection|Gearhead|iAP2).*?(session.*start|connected|active|projection started)',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched projection session startup pattern (CarPlay / Android Auto / iAP2).'
  },
  {
    id: 'projection-failed',
    name: 'Projection Session Failed / Dropped',
    category: 'projection',
    severity: 'error',
    pattern: '(CarPlay|AndroidAuto|Projection|Gearhead|iAP2).*?(fail|error|timeout|aborted|disconnect|terminated)',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched projection failure or unexpected session drop pattern.'
  },
  {
    id: 'usb-attached',
    name: 'USB Device Attached',
    category: 'usb',
    severity: 'info',
    pattern: 'USB_DEVICE_ATTACHED|usb.*attached|UsbDeviceManager.*deviceAttached|new.*USB device',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Android USB attach or UsbDeviceManager attach event.'
  },
  {
    id: 'usb-detached',
    name: 'USB Device Detached',
    category: 'usb',
    severity: 'warning',
    pattern: 'USB_DEVICE_DETACHED|usb.*detached|UsbDeviceManager.*deviceDetached|USB disconnect',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Android USB detach or disconnect event.'
  },
  {
    id: 'app-crashed',
    name: 'Application / Native Crash Detected',
    category: 'crash',
    severity: 'critical',
    pattern: 'FATAL EXCEPTION|Fatal signal\\s+\\d+|Process:\\s*\\S+.*has died|Build fingerprint:',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Java FATAL EXCEPTION or native Fatal signal crash signature.'
  },
  {
    id: 'anr-detected',
    name: 'Application Not Responding (ANR)',
    category: 'anr',
    severity: 'critical',
    pattern: 'ANR in\\s+\\S+|Application Not Responding|Input dispatching timed out',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched ActivityManager ANR or input dispatch timeout indicator.'
  },
  {
    id: 'binder-failure',
    name: 'Binder Transaction Failure',
    category: 'binder',
    severity: 'error',
    pattern: 'DeadObjectException|TransactionTooLargeException|binder.*(failed|starved|FAILED_TRANSACTION)|FAILED BINDER TRANSACTION',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Android Binder transaction error or thread pool starvation message.'
  },
  {
    id: 'selinux-denial',
    name: 'SELinux AVC Denial',
    category: 'selinux',
    severity: 'warning',
    pattern: 'avc:\\s*denied|SELinux.*denied',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched kernel/auditd SELinux AVC policy denial log line.'
  },
  {
    id: 'audio-route-changed',
    name: 'Audio Route / Focus Changed',
    category: 'audio',
    severity: 'info',
    pattern: 'setForceUse|AudioFocus|AudioPolicy.*(device|route)|CarAudio.*focus|onAudioDevicesAdded|routing changed',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched Android/CarAudio focus or output routing change indicator.'
  },
  {
    id: 'gnss-failure',
    name: 'GNSS / Location Failure',
    category: 'gnss',
    severity: 'warning',
    pattern: '(Gnss|Gps|LocationManager|FusedLocation).*?(fail|timeout|unavailable|error|lost fix)',
    regex: true,
    enabled: true,
    builtin: true,
    explanationTemplate: 'Matched GNSS/location provider failure or lost fix pattern.'
  }
];

export function buildCarplayFilterPattern(customTags: string[]): string {
  const base = ['CarPlay', 'iAP2', 'MFi', 'Projection', 'CarLink', 'AirPlay'];
  const merged = Array.from(
    new Set(
      [...base, ...customTags]
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    )
  );
  return merged.join('|');
}

export function buildDomainFilterConfig(
  domain: AutomotiveProfileDomain,
  carplayCustomTags: string[] = []
): LogFilterConfig {
  if (domain === 'carplay') {
    const pattern = buildCarplayFilterPattern(carplayCustomTags);
    return {
      id: 'domain-carplay',
      name: 'CarPlay (Configurable OEM)',
      search: pattern,
      regex: true,
      caseSensitive: false,
      profileDomain: 'carplay',
      builtin: true
    };
  }

  const patterns = AUTOMOTIVE_SUB_PROFILES.filter((p) => p.domain === domain).map((p) => p.regexPattern);
  return {
    id: `domain-${domain}`,
    name: AUTOMOTIVE_DOMAIN_LABELS[domain],
    search: patterns.join('|'),
    regex: true,
    caseSensitive: false,
    profileDomain: domain,
    builtin: true
  };
}

export function filterLogEntries(entries: DiagnosticLogEntry[], filter: Partial<LogFilterConfig>): DiagnosticLogEntry[] {
  const minLevel = filter.minLevel && filter.minLevel !== 'ALL' ? LOG_LEVEL_PRIORITY[filter.minLevel] : null;
  const levelsSet = filter.levels && filter.levels.length > 0 ? new Set(filter.levels) : null;
  const buffersSet = filter.buffers && filter.buffers.length > 0 ? new Set(filter.buffers) : null;

  const caseSensitive = Boolean(filter.caseSensitive);
  const searchRaw = (filter.search ?? '').trim();
  let regex: RegExp | null = null;
  if (searchRaw && filter.regex) {
    try {
      regex = new RegExp(searchRaw, caseSensitive ? '' : 'i');
    } catch {
      regex = null;
    }
  }
  const needle = caseSensitive ? searchRaw : searchRaw.toLowerCase();
  const pidQ = (filter.pid ?? '').trim();
  const tidQ = (filter.tid ?? '').trim();
  const tagRaw = (filter.tag ?? '').trim();
  const tagQ = caseSensitive ? tagRaw : tagRaw.toLowerCase();
  const pkgRaw = (filter.packageName ?? '').trim();
  const pkgQ = caseSensitive ? pkgRaw : pkgRaw.toLowerCase();
  const timeFrom = (filter.timeFrom ?? '').trim();
  const timeTo = (filter.timeTo ?? '').trim();

  return entries.filter((entry) => {
    if (minLevel !== null && LOG_LEVEL_PRIORITY[entry.level] < minLevel) return false;
    if (levelsSet && !levelsSet.has(entry.level)) return false;
    if (buffersSet && entry.buffer && !buffersSet.has(entry.buffer)) return false;
    if (pidQ && !(entry.pid ?? '').includes(pidQ)) return false;
    if (tidQ && !(entry.tid ?? '').includes(tidQ)) return false;

    if (tagQ) {
      const t = caseSensitive ? entry.tag : entry.tag.toLowerCase();
      if (!t.includes(tagQ)) return false;
    }

    if (pkgQ) {
      const hay = `${entry.packageName ?? ''} ${entry.tag} ${entry.message}`;
      const hayCmp = caseSensitive ? hay : hay.toLowerCase();
      if (!hayCmp.includes(pkgQ)) return false;
    }

    if (timeFrom && entry.timestamp < timeFrom) return false;
    if (timeTo && entry.timestamp > timeTo) return false;

    if (searchRaw) {
      if (regex) {
        return regex.test(entry.tag) || regex.test(entry.message) || regex.test(entry.raw ?? '');
      }
      const tagCmp = caseSensitive ? entry.tag : entry.tag.toLowerCase();
      const msgCmp = caseSensitive ? entry.message : entry.message.toLowerCase();
      const rawCmp = caseSensitive ? (entry.raw ?? '') : (entry.raw ?? '').toLowerCase();
      return tagCmp.includes(needle) || msgCmp.includes(needle) || rawCmp.includes(needle);
    }

    return true;
  });
}
