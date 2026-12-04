# scrcpy Setup & Embedded Streaming Architecture

## 1. How AutoLab Workbench Embeds scrcpy

Rather than opening an external OS window or using fragile native window reparenting, AutoLab Workbench embeds `scrcpy` directly inside the **Device Workspace** Android Head Unit panel:

1. **Main Process (`ScrcpyService`)**:
   - Detects `scrcpy` and locates the matching `scrcpy-server` binary.
   - Pushes `scrcpy-server` to `/data/local/tmp/autolab-scrcpy-server.jar` and sets up `adb forward tcp:<ephemeralPort> localabstract:scrcpy_<scid>`.
   - Launches `app_process / com.genymobile.scrcpy.Server` with `tunnel_forward=true`, `audio=false`, `control=false`, and user-selected `max_size`, `video_bit_rate`, and `max_fps`.
   - Parses the `scrcpy` stream header (`deviceName`, `codec`, `width`, `height`) and H.264 Annex-B NAL packets (`SPS/PPS` config and `IDR` keyframes) via `ScrcpyStreamParser`.
2. **Renderer Process (`DeviceWorkspacePage`)**:
   - Decodes the H.264 packets in real time using Chromium's hardware-accelerated WebCodecs `VideoDecoder` onto an embedded `<canvas>`.
   - Maps mouse clicks, drags, wheel scroll events, long-presses, and keyboard input directly to physical display coordinates via ADB input.
3. **Screen Recording**:
   - Records MP4 video using `scrcpy --no-window --no-playback --record <file>` (automatically passing `ADB=<resolved-adb-path>` in the process environment), or falls back to `adb shell screenrecord` when `scrcpy` is absent.

---

## 2. Installing scrcpy

### macOS (Homebrew — macOS 14+)
```bash
brew install scrcpy
```

### macOS 13 Ventura (x86_64) / Prebuilt Official Release
On macOS 13 where Homebrew bottles are retired, install the official precompiled Genymobile release:
```bash
curl -fL "https://github.com/Genymobile/scrcpy/releases/download/v5.0.1/scrcpy-macos-x86_64-v5.0.1.tar.gz" -o /tmp/scrcpy.tar.gz
mkdir -p /usr/local/opt/scrcpy-v5.0.1
tar -xzf /tmp/scrcpy.tar.gz -C /usr/local/opt/scrcpy-v5.0.1 --strip-components=1
ln -sf /usr/local/opt/scrcpy-v5.0.1/scrcpy /usr/local/bin/scrcpy
scrcpy --version
```
