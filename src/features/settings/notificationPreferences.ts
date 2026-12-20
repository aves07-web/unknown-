const NOTIFICATION_PREFS_KEY = 'unknown_notification_prefs_v1';

export interface NotificationPreferences {
  newMatches: boolean;
  newMessages: boolean;
  anonymousSessionAlerts: boolean;
  updatedAtIso: string;
}

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    newMatches: true,
    newMessages: true,
    anonymousSessionAlerts: true,
    updatedAtIso: new Date().toISOString(),
  };
}

function readAllPrefsMap(): Record<string, NotificationPreferences> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, NotificationPreferences>) : {};
  } catch {
    return {};
  }
}

export function readNotificationPreferences(
  uid: string
): NotificationPreferences {
  const map = readAllPrefsMap();
  const saved = map[uid];
  if (!saved) {
    return defaultNotificationPreferences();
  }
  return {
    newMatches: Boolean(saved.newMatches),
    newMessages: Boolean(saved.newMessages),
    anonymousSessionAlerts: Boolean(saved.anonymousSessionAlerts),
    updatedAtIso: saved.updatedAtIso || new Date().toISOString(),
  };
}

export function writeNotificationPreferences(
  uid: string,
  prefs: NotificationPreferences
): NotificationPreferences {
  const next: NotificationPreferences = {
    newMatches: Boolean(prefs.newMatches),
    newMessages: Boolean(prefs.newMessages),
    anonymousSessionAlerts: Boolean(prefs.anonymousSessionAlerts),
    updatedAtIso: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      const map = readAllPrefsMap();
      map[uid] = next;
      window.localStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return next;
}
