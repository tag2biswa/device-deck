export const IPC_CHANNELS = {
  GET_CAPABILITIES: 'autolab:get-capabilities',
  LIST_DEVICES: 'autolab:list-devices',
  REFRESH_DEVICES: 'autolab:refresh-devices',
  CONNECT_ANDROID_WIFI: 'autolab:connect-android-wifi',
  DISCONNECT_ANDROID_WIFI: 'autolab:disconnect-android-wifi',
  CAPTURE_SCREENSHOT: 'autolab:capture-screenshot',
  GET_RECENT_EVENTS: 'autolab:get-recent-events',
  GET_RECENT_LOGS: 'autolab:get-recent-logs',
  CLEAR_LOGS: 'autolab:clear-logs',
  EVENT_DEVICES_UPDATED: 'autolab:event:devices-updated',
  EVENT_DEVICE_LIFECYCLE: 'autolab:event:device-lifecycle',
  EVENT_LOG_ENTRY: 'autolab:event:log-entry'
} as const;
