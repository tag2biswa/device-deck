# AutoLab Workbench — CarPlay Automation Scenario Templates

Included out-of-the-box in the **Apple CarPlay Scenarios** suite (`src/main/services/automation/builtinWorkflows.ts`):

- **Scenario A (`wf-builtin-cp-connect`)**: Verifies HU & iPhone, starts diagnostics session, pauses at Manual Gate for user initiation/lock-screen permission, waits for `CarPlayService` `CONNECTED` state, captures HU projection screenshot, and collects `carplay-signals.json`.
- **Scenario B (`wf-builtin-cp-reconnect`)**: Captures baseline HU projection screenshot, guides disconnect -> `carplay.waitForDisconnection` -> reconnect -> `carplay.waitForConnection`, collecting recovery artifacts.
- **Scenario C (`wf-builtin-cp-stability`)**: Repeats connect/disconnect verification cycles tracking durations and failures.
- **Scenario D (`wf-builtin-cp-audio`)**: Validates active CarPlay state and waits for measurable Android `AudioFocus`/`CarAudio`/`AudioPolicy`/`setForceUse` logcat transitions before saving evidence. Audio route quality is never marked passed without observable Android audio routing logs.
