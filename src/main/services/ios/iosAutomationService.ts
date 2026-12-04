import type {
  IosAutomationActionRequest,
  IosAutomationActionResult,
  IosAutomationStatus
} from '../../../shared/types/iosCarplay';
import type { StructuredLogger } from '../logging/structuredLogger';

export class IOSAutomationService {
  private readonly logger: StructuredLogger;
  private readonly fetchFn: typeof fetch;
  private wdaEndpoint = 'http://127.0.0.1:8100';
  private appiumEndpoint = 'http://127.0.0.1:4723';
  private activeSessionId: string | null = null;

  constructor(logger: StructuredLogger, fetchFn: typeof fetch = fetch) {
    this.logger = logger;
    this.fetchFn = fetchFn;
  }

  configureEndpoints(wdaEndpoint: string, appiumEndpoint: string): void {
    if (wdaEndpoint.trim()) this.wdaEndpoint = wdaEndpoint.trim().replace(/\/+$/, '');
    if (appiumEndpoint.trim()) this.appiumEndpoint = appiumEndpoint.trim().replace(/\/+$/, '');
  }

  private async checkHttpOk(url: string): Promise<boolean> {
    try {
      const res = await this.fetchFn(url, { signal: AbortSignal.timeout(1500) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async getStatus(): Promise<IosAutomationStatus> {
    const [wdaReachable, appiumReachable] = await Promise.all([
      this.checkHttpOk(`${this.wdaEndpoint}/status`),
      this.checkHttpOk(`${this.appiumEndpoint}/status`)
    ]);

    return {
      wdaEndpoint: this.wdaEndpoint,
      wdaReachable,
      appiumEndpoint: this.appiumEndpoint,
      appiumReachable,
      activeSessionId: this.activeSessionId,
      supportedActions: ['launchApp', 'findElements', 'tap', 'swipe', 'inputText', 'waitForElement', 'screenshot', 'validateTextPresent'],
      unsupportedNotice:
        'UI automation applies only to normal unlocked iPhone UI via signed WebDriverAgent/Appium XCUITest. CarPlay projection UI and OS Trust/Bluetooth security alerts require manual interaction.'
    };
  }

  private async ensureWdaSession(bundleId?: string): Promise<string> {
    if (this.activeSessionId && !bundleId) {
      return this.activeSessionId;
    }
    const baseUrl = (await this.checkHttpOk(`${this.wdaEndpoint}/status`))
      ? this.wdaEndpoint
      : this.appiumEndpoint;

    const capabilities = bundleId
      ? { alwaysMatch: { platformName: 'iOS', bundleId } }
      : { alwaysMatch: { platformName: 'iOS' } };

    const res = await this.fetchFn(`${baseUrl}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ capabilities }),
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      throw new Error(`Failed to establish XCUITest/WDA session (HTTP ${res.status})`);
    }
    const json = (await res.json()) as { sessionId?: string; value?: { sessionId?: string } };
    const sid = json.sessionId ?? json.value?.sessionId;
    if (!sid) {
      throw new Error('WDA/Appium did not return a sessionId.');
    }
    this.activeSessionId = sid;
    return sid;
  }

  async executeAction(req: IosAutomationActionRequest): Promise<IosAutomationActionResult> {
    if (req.scope === 'carplay-ui') {
      return {
        ok: false,
        scope: req.scope,
        action: req.action,
        requiresManualIntervention: true,
        message: 'CarPlay projection UI automation is not supported via third-party public APIs.',
        manualInstructions:
          'Perform this action manually on the CarPlay display or iPhone. Apple XCUITest cannot inject touch events into external CarPlay projection surfaces.'
      };
    }

    if (req.scope === 'hu-carplay-display') {
      return {
        ok: false,
        scope: req.scope,
        action: req.action,
        requiresManualIntervention: true,
        message: 'Head Unit display actions run via Android HU Workspace (ADB input), not iOS XCUITest.',
        manualInstructions:
          'Switch to the Android Head Unit panel in Device Workspace to interact with the HU CarPlay receiver window.'
      };
    }

    const status = await this.getStatus();
    if (!status.wdaReachable && !status.appiumReachable) {
      return {
        ok: false,
        scope: req.scope,
        action: req.action,
        requiresManualIntervention: true,
        message: `WebDriverAgent (${this.wdaEndpoint}) and Appium (${this.appiumEndpoint}) are not reachable.`,
        manualInstructions:
          'Start WebDriverAgentRunner (signed with an Apple Developer Team) or Appium XCUITest server, or execute this step manually on the iPhone.'
      };
    }

    const baseUrl = status.wdaReachable ? this.wdaEndpoint : this.appiumEndpoint;

    try {
      if (req.action === 'screenshot') {
        const res = await this.fetchFn(`${baseUrl}/screenshot`, { signal: AbortSignal.timeout(5000) });
        const json = (await res.json()) as { value?: string };
        if (!res.ok || !json.value) throw new Error('WDA screenshot failed');
        return {
          ok: true,
          scope: req.scope,
          action: req.action,
          message: 'Captured iPhone UI screenshot via WDA/XCUITest',
          screenshotDataUrl: `data:image/png;base64,${json.value}`
        };
      }

      if (req.action === 'launchApp') {
        const sid = await this.ensureWdaSession(req.bundleId);
        this.logger.appendSystemLog('I', 'IOSAutomation', `Launched ${req.bundleId} (session ${sid})`, req.deviceId);
        return {
          ok: true,
          scope: req.scope,
          action: req.action,
          message: `Launched iOS app ${req.bundleId} (session ${sid})`
        };
      }

      const sid = await this.ensureWdaSession();

      if (req.action === 'findElements') {
        const res = await this.fetchFn(`${baseUrl}/session/${sid}/elements`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ using: req.using, value: req.value }),
          signal: AbortSignal.timeout(5000)
        });
        const json = (await res.json()) as { value?: Array<{ ELEMENT?: string; 'element-6066-11e4-a52e-4f735466cecf'?: string }> };
        const items = (json.value ?? []).map((e) => ({
          elementId: e['element-6066-11e4-a52e-4f735466cecf'] ?? e.ELEMENT ?? 'unknown'
        }));
        return {
          ok: res.ok,
          scope: req.scope,
          action: req.action,
          message: `Found ${items.length} element(s) matching ${req.using}="${req.value}"`,
          elements: items
        };
      }

      if (req.action === 'tap') {
        const res = await this.fetchFn(`${baseUrl}/session/${sid}/wda/tap/0`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ x: req.x, y: req.y }),
          signal: AbortSignal.timeout(5000)
        });
        return {
          ok: res.ok,
          scope: req.scope,
          action: req.action,
          message: res.ok ? `Tapped (${req.x}, ${req.y})` : `Tap failed (HTTP ${res.status})`
        };
      }

      if (req.action === 'swipe') {
        const duration = Math.max(0.1, (req.durationMs ?? 400) / 1000);
        const res = await this.fetchFn(`${baseUrl}/session/${sid}/wda/dragfromtoforduration`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fromX: req.x1, fromY: req.y1, toX: req.x2, toY: req.y2, duration }),
          signal: AbortSignal.timeout(6000)
        });
        return {
          ok: res.ok,
          scope: req.scope,
          action: req.action,
          message: res.ok ? `Swiped (${req.x1},${req.y1}) -> (${req.x2},${req.y2})` : `Swipe failed (HTTP ${res.status})`
        };
      }

      if (req.action === 'inputText') {
        const res = await this.fetchFn(`${baseUrl}/session/${sid}/wda/keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: req.text.split('') }),
          signal: AbortSignal.timeout(5000)
        });
        return {
          ok: res.ok,
          scope: req.scope,
          action: req.action,
          message: res.ok ? `Sent ${req.text.length} character(s) to focused iPhone input` : `Text input failed`
        };
      }

      if (req.action === 'waitForElement') {
        const deadline = Date.now() + Math.min(15000, Math.max(500, req.timeoutMs ?? 5000));
        while (Date.now() < deadline) {
          const res = await this.fetchFn(`${baseUrl}/session/${sid}/elements`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ using: req.using, value: req.value }),
            signal: AbortSignal.timeout(3000)
          });
          const json = (await res.json()) as { value?: unknown[] };
          if (res.ok && Array.isArray(json.value) && json.value.length > 0) {
            return {
              ok: true,
              scope: req.scope,
              action: req.action,
              message: `Element "${req.value}" appeared (${json.value.length} match)`
            };
          }
          await new Promise((r) => setTimeout(r, 400));
        }
        return {
          ok: false,
          scope: req.scope,
          action: req.action,
          message: `Timed out waiting for element "${req.value}"`
        };
      }

      // validateTextPresent
      const srcRes = await this.fetchFn(`${baseUrl}/session/${sid}/source`, { signal: AbortSignal.timeout(5000) });
      const srcJson = (await srcRes.json()) as { value?: string };
      const present = Boolean(srcJson.value && srcJson.value.includes(req.expectedText));
      return {
        ok: present,
        scope: req.scope,
        action: req.action,
        message: present
          ? `Validated text "${req.expectedText}" present in iPhone UI tree`
          : `Text "${req.expectedText}" not found in iPhone UI hierarchy`
      };
    } catch (err) {
      return {
        ok: false,
        scope: req.scope,
        action: req.action,
        message: err instanceof Error ? err.message : 'XCUITest automation call failed'
      };
    }
  }
}
