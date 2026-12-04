# AutoLab Workbench — Workflow Definition Schema (`1.0`)

Validated by [src/main/services/automation/workflowParser.ts](file:///Users/bmohanty/.gemini/antigravity/scratch/device-deck/src/main/services/automation/workflowParser.ts). Legacy `0.9` or unversioned JSON imports migrate automatically to `"1.0"` if valid. Embedded JavaScript (`eval`, `new Function`, `require`, `child_process`, dynamic `import()`) is rejected on import and save.

```json
{
  "schemaVersion": "1.0",
  "id": "wf-custom-01",
  "suiteId": "suite-bluetooth",
  "name": "Bluetooth Pairing Test",
  "description": "Pair Android HU with iPhone",
  "category": "Bluetooth",
  "tags": ["bluetooth", "pairing"],
  "devices": {
    "android": "selected-device",
    "ios": "selected-iphone"
  },
  "variables": {
    "bluetoothDeviceName": "iPhone"
  },
  "timeoutMs": 300000,
  "steps": [
    {
      "id": "step-1",
      "action": "device.verifyConnected",
      "target": "android",
      "timeoutMs": 10000
    },
    {
      "id": "step-2",
      "action": "manual.confirmPairing",
      "target": "all",
      "description": "Confirm matching passkey on both devices",
      "retries": 0,
      "mode": "sequential",
      "assertions": [
        {
          "id": "assert-1",
          "type": "bluetoothBonded",
          "target": "android",
          "operator": "true",
          "expected": "{{bluetoothDeviceName}}"
        }
      ]
    }
  ]
}
```
