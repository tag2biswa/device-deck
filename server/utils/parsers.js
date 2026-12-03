/**
 * Pure parsers for Android ADB, Logcat, UIAutomator XML, and iOS simctl/devicectl outputs.
 */

export function parseAdbDevices(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  const devices = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    const meta = {};
    for (const token of rest) {
      const idx = token.indexOf(':');
      if (idx > 0) {
        meta[token.slice(0, idx)] = token.slice(idx + 1);
      }
    }
    const isEmulator = serial.startsWith('emulator-');
    const isWireless = /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) || serial.includes('._adb-tls-connect.');
    devices.push({
      serial,
      adbState: state,
      kind: isEmulator ? 'emulator' : isWireless ? 'wireless' : 'usb',
      model: meta.model ? meta.model.replace(/_/g, ' ') : undefined,
      product: meta.product,
      device: meta.device,
      transportId: meta.transport_id
    });
  }
  return devices;
}

export function parseLsOutput(raw, basePath = '/') {
  const lines = String(raw || '').split(/\r?\n/);
  const entries = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('total ')) continue;
    // Toybox / Android ls -la formats:
    // drwxrwx--x 12 root sdcard_rw 4096 2026-01-10 12:34 Download
    // lrwxrwxrwx  1 root root        21 2026-01-10 12:34 sdcard -> /storage/self/primary
    // -rw-rw----  1 u0_a123 media_rw 1024 2026-01-10 12:34 photo.jpg
    const match = trimmed.match(
      /^([dlcbps-][rwxstST-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)?\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$/
    );
    if (!match) continue;
    const [, perms, sizeStr, modified, rawName] = match;
    if (rawName === '.' || rawName === '..') continue;

    const typeChar = perms[0];
    let name = rawName;
    let symlinkTarget = null;
    if (typeChar === 'l' && rawName.includes(' -> ')) {
      const arrowIdx = rawName.indexOf(' -> ');
      name = rawName.slice(0, arrowIdx);
      symlinkTarget = rawName.slice(arrowIdx + 4);
    }

    const cleanBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
    const fullPath = `${cleanBase}/${name}` || `/${name}`;

    entries.push({
      name,
      path: fullPath.startsWith('/') ? fullPath : `/${fullPath}`,
      type: typeChar === 'd' ? 'directory' : typeChar === 'l' ? 'symlink' : 'file',
      symlinkTarget,
      permissions: perms,
      size: sizeStr ? Number(sizeStr) : 0,
      modified
    });
  }

  entries.sort((a, b) => {
    const aDir = a.type === 'directory' || a.type === 'symlink';
    const bDir = b.type === 'directory' || b.type === 'symlink';
    if (aDir !== bDir) return aDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return entries;
}

export function parsePackages(raw, isSystem) {
  const lines = String(raw || '').split(/\r?\n/);
  const packages = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('package:')) continue;
    const body = trimmed.slice('package:'.length);
    const eqIdx = body.lastIndexOf('=');
    if (eqIdx > 0) {
      packages.push({
        packageName: body.slice(eqIdx + 1),
        apkPath: body.slice(0, eqIdx),
        isSystem
      });
    } else {
      packages.push({
        packageName: body,
        apkPath: null,
        isSystem
      });
    }
  }
  packages.sort((a, b) => a.packageName.localeCompare(b.packageName));
  return packages;
}

export function parseLogcatLine(line) {
  // threadtime: 12-03 23:50:12.345  1234  5678 D TagName : message
  const threadMatch = line.match(
    /^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+(\d+)\s+(\d+)\s+([VDIWEFA])\s+([^:]*?)\s*:\s?(.*)$/
  );
  if (threadMatch) {
    return {
      timestamp: threadMatch[1],
      pid: threadMatch[2],
      tid: threadMatch[3],
      level: threadMatch[4],
      tag: threadMatch[5].trim(),
      message: threadMatch[6],
      raw: line
    };
  }
  // time: 12-03 23:50:12.345 D/TagName( 1234): message
  const timeMatch = line.match(
    /^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+([VDIWEFA])\/([^(]+)\(\s*(\d+)\):\s?(.*)$/
  );
  if (timeMatch) {
    return {
      timestamp: timeMatch[1],
      level: timeMatch[2],
      tag: timeMatch[3].trim(),
      pid: timeMatch[4],
      tid: '',
      message: timeMatch[5],
      raw: line
    };
  }
  return {
    timestamp: '',
    pid: '',
    tid: '',
    level: 'I',
    tag: 'system',
    message: line,
    raw: line
  };
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseBounds(boundsStr) {
  const m = String(boundsStr || '').match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
  if (!m) return null;
  const left = Number(m[1]);
  const top = Number(m[2]);
  const right = Number(m[3]);
  const bottom = Number(m[4]);
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    centerX: Math.round((left + right) / 2),
    centerY: Math.round((top + bottom) / 2)
  };
}

export function parseUiAutomatorXml(xml) {
  const source = String(xml || '');
  const tagRegex = /<(\/?)(node|hierarchy)\b([^>]*?)(\/?)>/g;
  const stack = [];
  let root = null;
  let nextId = 1;
  let match;

  while ((match = tagRegex.exec(source)) !== null) {
    const [, closingSlash, tagName, attrStr, selfClosingSlash] = match;
    if (tagName === 'hierarchy') continue;

    if (closingSlash === '/') {
      stack.pop();
      continue;
    }

    const attrs = {};
    const attrRegex = /([\w:-]+)="([^"]*)"/g;
    let attrMatch;
    while ((attrMatch = attrRegex.exec(attrStr)) !== null) {
      attrs[attrMatch[1]] = decodeXmlEntities(attrMatch[2]);
    }

    const node = {
      id: `n-${nextId++}`,
      index: Number(attrs.index || 0),
      text: attrs.text || '',
      resourceId: attrs['resource-id'] || '',
      className: attrs.class || '',
      packageName: attrs.package || '',
      contentDesc: attrs['content-desc'] || '',
      clickable: attrs.clickable === 'true',
      enabled: attrs.enabled !== 'false',
      focusable: attrs.focusable === 'true',
      focused: attrs.focused === 'true',
      scrollable: attrs.scrollable === 'true',
      bounds: parseBounds(attrs.bounds),
      boundsRaw: attrs.bounds || '',
      children: []
    };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (!root) {
      root = node;
    } else {
      // Multiple top-level nodes: wrap in synthetic root
      if (root.id !== 'root') {
        root = {
          id: 'root',
          className: 'HierarchyRoot',
          text: '',
          resourceId: '',
          contentDesc: '',
          packageName: '',
          clickable: false,
          enabled: true,
          focusable: false,
          focused: false,
          scrollable: false,
          bounds: null,
          boundsRaw: '',
          children: [root]
        };
      }
      root.children.push(node);
    }

    if (selfClosingSlash !== '/') {
      stack.push(node);
    }
  }

  return root;
}

export function parseSimctlDevices(jsonText) {
  const data = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  const result = [];
  const runtimeDevices = data?.devices || {};
  for (const [runtime, list] of Object.entries(runtimeDevices)) {
    const runtimeLabel = runtime
      .replace(/^com\.apple\.CoreSimulator\.SimRuntime\./, '')
      .replace(/-/g, ' ')
      .replace(/(\d+) (\d+)/g, '$1.$2');
    for (const dev of list) {
      if (dev.isAvailable === false) continue;
      result.push({
        id: `ios:${dev.udid}`,
        udid: dev.udid,
        platform: 'ios',
        kind: 'simulator',
        name: dev.name,
        status: dev.state === 'Booted' ? 'online' : 'offline',
        state: dev.state,
        osVersion: runtimeLabel,
        model: dev.name
      });
    }
  }
  result.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'online' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return result;
}

export function parseBluetoothDumpsys(raw) {
  const text = String(raw || '');
  const stateMatch = text.match(/State:\s*(ON|OFF|TURNING_ON|TURNING_OFF)/i);
  const enabledMatch = text.match(/enabled:\s*(true|false)/i);
  const nameMatch = text.match(/^\s*Name:\s*(.+)$/m);
  const addrMatch = text.match(/^\s*Address:\s*([0-9A-Fa-f:X]{17})/m);

  const bondedDevices = [];
  const bondedSection = text.match(/Bonded devices:\s*\d*\s*\r?\n([\s\S]*?)(?:\r?\n\s*\r?\n|\r?\n\S|$)/i);
  if (bondedSection) {
    for (const line of bondedSection[1].split(/\r?\n/)) {
      const trimmed = line.trim();
      const macMatch = trimmed.match(/^([0-9A-Fa-f:X]{17})\b(.*)$/);
      if (!macMatch) continue;
      const address = macMatch[1];
      let rest = macMatch[2]
        .trim()
        // Remove optional "(Public) => XX:XX:XX:XX:XX:XX(Public)" prefix
        .replace(/^\([^)]*\)\s*=>\s*[0-9A-Fa-f:X]{17}(?:\([^)]*\))?\s*/, '')
        // Remove bracketed metadata tokens like [BR/EDR] [0x240408] [ACL BR/EDR:N LE:N]
        .replace(/^(?:\[[^\]]*\]\s*)+/, '')
        .trim();
      if (rest) {
        bondedDevices.push({ address, name: rest });
      }
    }
  }

  const connectedProfiles = [];
  const profileLines = text.matchAll(/Profile:\s*([^\n]+)\n[\s\S]*?(?:mCurrentDevice|Active device|Connected):\s*([^\n]+)/gi);
  for (const m of profileLines) {
    const dev = m[2].trim();
    if (dev && dev !== 'null' && dev !== 'None' && dev !== 'false') {
      connectedProfiles.push({ profile: m[1].trim(), detail: dev });
    }
  }

  const enabled =
    stateMatch ? stateMatch[1].toUpperCase() === 'ON' : enabledMatch ? enabledMatch[1].toLowerCase() === 'true' : false;

  return {
    enabled,
    state: stateMatch ? stateMatch[1].toUpperCase() : enabled ? 'ON' : 'OFF',
    adapterName: nameMatch ? nameMatch[1].trim() : null,
    address: addrMatch ? addrMatch[1].trim() : null,
    bondedDevices,
    connectedProfiles,
    raw: text.slice(0, 8000)
  };
}

export function parseIdeviceInfo(raw) {
  const info = {};
  for (const line of String(raw || '').split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    info[key] = val;
  }
  return info;
}

export function parseIdeviceInstallerList(raw) {
  const apps = [];
  for (const line of String(raw || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('CFBundleIdentifier')) continue;
    // Format: com.apple.mobilesafari, "18.2", "Safari"
    const m = trimmed.match(/^([^,\s]+)\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"/);
    if (m) {
      apps.push({
        packageName: m[1],
        version: m[2],
        displayName: m[3] || m[1],
        apkPath: null,
        isSystem: m[1].startsWith('com.apple.')
      });
    }
  }
  return apps.sort((a, b) => a.packageName.localeCompare(b.packageName));
}

export function parseIdeviceSyslogLine(line) {
  const m = String(line || '').match(/^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2})\s+\S+\s+([^\[\s(]+)(?:\(([^)]+)\))?\[(\d+)\]\s+<([^>]+)>:\s?(.*)$/);
  if (m) {
    const sev = m[5].toLowerCase();
    const level = sev.includes('err') || sev.includes('crit') || sev.includes('fault') ? 'E' : sev.includes('warn') ? 'W' : sev.includes('debug') ? 'D' : 'I';
    return {
      timestamp: m[1],
      pid: m[4],
      tid: '',
      level,
      tag: m[2],
      message: m[6],
      raw: line
    };
  }
  return {
    timestamp: '',
    pid: '',
    tid: '',
    level: 'I',
    tag: 'ios',
    message: line,
    raw: line
  };
}

