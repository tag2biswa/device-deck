# ADB Setup Guide — AutoLab Workbench

## 1. Dynamic ADB Discovery

AutoLab Workbench **never hardcodes machine-specific paths**. `src/main/services/adb/adbLocator.ts` resolves `adb` (or `adb.exe` on Windows) dynamically in this order:

1. `$ANDROID_HOME/platform-tools/adb`
2. `$ANDROID_SDK_ROOT/platform-tools/adb`
3. Standard SDK paths (`~/Library/Android/sdk/platform-tools/adb` on macOS, `~/Android/Sdk/platform-tools/adb` on Linux, `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe` on Windows)
4. `PATH` directories and `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`

---

## 2. Installing Android Platform Tools

### macOS
- Installed automatically with Android Studio, or via Homebrew:
  ```bash
  brew install --cask android-platform-tools
  ```

### Enabling Debugging on the Android Head Unit
1. Open **Settings → About device / About car** and tap **Build number** 7 times to enable **Developer options**.
2. Enable **USB debugging** (and **Wireless debugging** for ADB over Wi-Fi).
3. Connect the Head Unit over USB and accept the **Allow USB debugging?** RSA prompt on the HU screen.

---

## 3. Troubleshooting Device States

- **`unauthorized`**: Accept the RSA fingerprint prompt on the Head Unit, or click **Restart ADB Server** in **Device Manager**.
- **`offline`**: Check USB cable/hub or click **Reconnect** in **Device Manager**.
- **ADB over Wi-Fi**: Use **Device Manager → ADB over Wi-Fi** with `IP:PORT` and optional 6-digit Android 11+ pairing code.
