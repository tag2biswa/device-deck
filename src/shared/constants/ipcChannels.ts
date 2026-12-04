export const IPC_CHANNELS = {
  GET_CAPABILITIES: 'autolab:get-capabilities',
  LIST_DEVICES: 'autolab:list-devices',
  REFRESH_DEVICES: 'autolab:refresh-devices',

  // ADB server & device management
  RESTART_ADB_SERVER: 'autolab:restart-adb-server',
  CONNECT_ANDROID_WIFI: 'autolab:connect-android-wifi',
  PAIR_ANDROID_WIFI: 'autolab:pair-android-wifi',
  DISCONNECT_ANDROID_WIFI: 'autolab:disconnect-android-wifi',
  RECONNECT_ANDROID_DEVICE: 'autolab:reconnect-android-device',

  // Mirroring, recording & input
  CAPTURE_SCREENSHOT: 'autolab:capture-screenshot',
  SAVE_SCREENSHOT_AS: 'autolab:save-screenshot-as',
  START_ANDROID_MIRROR: 'autolab:start-android-mirror',
  STOP_ANDROID_MIRROR: 'autolab:stop-android-mirror',
  START_ANDROID_RECORDING: 'autolab:start-android-recording',
  STOP_ANDROID_RECORDING: 'autolab:stop-android-recording',
  SEND_ANDROID_INPUT: 'autolab:send-android-input',

  // File Explorer (Local + Android)
  LIST_LOCAL_DIR: 'autolab:list-local-dir',
  GET_HOME_DIR: 'autolab:get-home-dir',
  PICK_LOCAL_FILES: 'autolab:pick-local-files',
  LIST_ANDROID_DIR: 'autolab:list-android-dir',
  PUSH_ANDROID_FILE: 'autolab:push-android-file',
  PULL_ANDROID_FILE: 'autolab:pull-android-file',
  DELETE_ANDROID_PATH: 'autolab:delete-android-path',
  MKDIR_ANDROID_PATH: 'autolab:mkdir-android-path',
  RENAME_ANDROID_PATH: 'autolab:rename-android-path',
  CANCEL_TRANSFER: 'autolab:cancel-transfer',
  GET_TRANSFER_HISTORY: 'autolab:get-transfer-history',

  // Application Manager
  LIST_ANDROID_APPS: 'autolab:list-android-apps',
  GET_ANDROID_APP_VERSION: 'autolab:get-android-app-version',
  PICK_APK_FILES: 'autolab:pick-apk-files',
  INSTALL_ANDROID_APK: 'autolab:install-android-apk',
  APP_ACTION_ANDROID: 'autolab:app-action-android',
  EXTRACT_ANDROID_APK: 'autolab:extract-android-apk',

  // Live Logcat, Diagnostics & Console
  START_LOGCAT: 'autolab:start-logcat',
  STOP_LOGCAT: 'autolab:stop-logcat',
  CLEAR_DEVICE_LOGCAT: 'autolab:clear-device-logcat',
  EXPORT_TEXT_FILE: 'autolab:export-text-file',
  GET_ANDROID_DIAGNOSTICS: 'autolab:get-android-diagnostics',
  EXEC_ANDROID_SHELL: 'autolab:exec-android-shell',

  // Phase 3: Advanced Diagnostics, Events, Sessions, Crashes, Timeline & Comparison
  GET_LOGCAT_SNAPSHOT: 'autolab:get-logcat-snapshot',
  CLEAR_MEMORY_LOGCAT: 'autolab:clear-memory-logcat',
  LIST_LOG_FILTERS: 'autolab:list-log-filters',
  SAVE_LOG_FILTER: 'autolab:save-log-filter',
  DELETE_LOG_FILTER: 'autolab:delete-log-filter',

  LIST_DETECTED_EVENTS: 'autolab:list-detected-events',
  CLEAR_DETECTED_EVENTS: 'autolab:clear-detected-events',
  LIST_EVENT_RULES: 'autolab:list-event-rules',
  SAVE_EVENT_RULE: 'autolab:save-event-rule',
  DELETE_EVENT_RULE: 'autolab:delete-event-rule',

  START_DIAGNOSTIC_SESSION: 'autolab:start-diagnostic-session',
  PAUSE_DIAGNOSTIC_SESSION: 'autolab:pause-diagnostic-session',
  RESUME_DIAGNOSTIC_SESSION: 'autolab:resume-diagnostic-session',
  STOP_DIAGNOSTIC_SESSION: 'autolab:stop-diagnostic-session',
  LIST_DIAGNOSTIC_SESSIONS: 'autolab:list-diagnostic-sessions',
  GET_DIAGNOSTIC_SESSION: 'autolab:get-diagnostic-session',
  DELETE_DIAGNOSTIC_SESSION: 'autolab:delete-diagnostic-session',
  ATTACH_SESSION_SCREENSHOT: 'autolab:attach-session-screenshot',
  ADD_SESSION_ANNOTATION: 'autolab:add-session-annotation',
  TOGGLE_ANNOTATION_BOOKMARK: 'autolab:toggle-annotation-bookmark',
  EXPORT_DIAGNOSTIC_SESSION: 'autolab:export-diagnostic-session',
  GET_DIAGNOSTIC_TIMELINE: 'autolab:get-diagnostic-timeline',

  LIST_CRASH_RECORDS: 'autolab:list-crash-records',
  IMPORT_TOMBSTONE_FILE: 'autolab:import-tombstone-file',
  PULL_TOMBSTONES_FROM_DEVICE: 'autolab:pull-tombstones-from-device',
  EXPORT_CRASH_RECORD: 'autolab:export-crash-record',

  COMPARE_DIAGNOSTIC_SESSIONS: 'autolab:compare-diagnostic-sessions',
  COMPARE_LOG_FILES: 'autolab:compare-log-files',
  EXPORT_COMPARISON_REPORT: 'autolab:export-comparison-report',

  GET_DIAGNOSTIC_SETTINGS: 'autolab:get-diagnostic-settings',
  UPDATE_DIAGNOSTIC_SETTINGS: 'autolab:update-diagnostic-settings',

  // Phase 4: iPhone, CarPlay & iOS Automation
  PAIR_IOS_DEVICE: 'autolab:pair-ios-device',
  GET_IOS_SCREEN_STATUS: 'autolab:get-ios-screen-status',
  SAVE_IOS_SCREENSHOT_AS: 'autolab:save-ios-screenshot-as',
  START_IOS_SYSLOG: 'autolab:start-ios-syslog',
  STOP_IOS_SYSLOG: 'autolab:stop-ios-syslog',
  PULL_IOS_CRASH_REPORTS: 'autolab:pull-ios-crash-reports',

  GET_CARPLAY_STATE: 'autolab:get-carplay-state',
  RESET_CARPLAY_STATE: 'autolab:reset-carplay-state',
  SET_CARPLAY_MANUAL_HINT: 'autolab:set-carplay-manual-hint',
  LIST_CARPLAY_SCENARIOS: 'autolab:list-carplay-scenarios',
  RUN_CARPLAY_SCENARIO: 'autolab:run-carplay-scenario',

  GET_IOS_AUTOMATION_STATUS: 'autolab:get-ios-automation-status',
  CONFIGURE_IOS_AUTOMATION_ENDPOINTS: 'autolab:configure-ios-automation-endpoints',
  EXEC_IOS_AUTOMATION_ACTION: 'autolab:exec-ios-automation-action',

  // Phase 5: Cross-Device Automation Engine & Studio
  LIST_TEST_SUITES: 'autolab:list-test-suites',
  SAVE_TEST_SUITE: 'autolab:save-test-suite',
  DELETE_TEST_SUITE: 'autolab:delete-test-suite',

  LIST_WORKFLOWS: 'autolab:list-workflows',
  SAVE_WORKFLOW: 'autolab:save-workflow',
  DUPLICATE_WORKFLOW: 'autolab:duplicate-workflow',
  DELETE_WORKFLOW: 'autolab:delete-workflow',
  VALIDATE_WORKFLOW: 'autolab:validate-workflow',
  IMPORT_WORKFLOW_FILE: 'autolab:import-workflow-file',
  EXPORT_WORKFLOW_FILE: 'autolab:export-workflow-file',

  START_WORKFLOW_RUN: 'autolab:start-workflow-run',
  PAUSE_WORKFLOW_RUN: 'autolab:pause-workflow-run',
  RESUME_WORKFLOW_RUN: 'autolab:resume-workflow-run',
  CANCEL_WORKFLOW_RUN: 'autolab:cancel-workflow-run',
  RESOLVE_MANUAL_INTERVENTION: 'autolab:resolve-manual-intervention',
  GET_ACTIVE_EXECUTION: 'autolab:get-active-execution',
  LIST_EXECUTION_HISTORY: 'autolab:list-execution-history',
  GET_EXECUTION_DETAIL: 'autolab:get-execution-detail',
  DELETE_EXECUTION_RUN: 'autolab:delete-execution-run',

  // Workbench logs & events
  GET_RECENT_EVENTS: 'autolab:get-recent-events',
  GET_RECENT_LOGS: 'autolab:get-recent-logs',
  CLEAR_LOGS: 'autolab:clear-logs',

  // Push events
  EVENT_DEVICES_UPDATED: 'autolab:event:devices-updated',
  EVENT_DEVICE_LIFECYCLE: 'autolab:event:device-lifecycle',
  EVENT_LOG_ENTRY: 'autolab:event:log-entry',
  EVENT_VIDEO_FRAME: 'autolab:event:video-frame',
  EVENT_MIRROR_STATUS: 'autolab:event:mirror-status',
  EVENT_LOGCAT_BATCH: 'autolab:event:logcat-batch',
  EVENT_LOGCAT_STATUS: 'autolab:event:logcat-status',
  EVENT_TRANSFER_PROGRESS: 'autolab:event:transfer-progress',
  EVENT_DIAGNOSTIC_EVENT: 'autolab:event:diagnostic-event',
  EVENT_CRASH_DETECTED: 'autolab:event:crash-detected',
  EVENT_SESSION_UPDATED: 'autolab:event:session-updated',
  EVENT_IOS_SYSLOG_BATCH: 'autolab:event:ios-syslog-batch',
  EVENT_IOS_SYSLOG_STATUS: 'autolab:event:ios-syslog-status',
  EVENT_CARPLAY_STATE: 'autolab:event:carplay-state',
  EVENT_CARPLAY_SIGNAL: 'autolab:event:carplay-signal',
  EVENT_EXECUTION_UPDATED: 'autolab:event:execution-updated'
} as const;
