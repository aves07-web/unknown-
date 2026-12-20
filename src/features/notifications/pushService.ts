import {
  AppLocale,
  GenericPushPayloadDTO,
  PushDeviceRegistrationDTO,
  PushEventType,
  PushPlatform,
} from '../../domain';
import { getBillingRepository } from '../../repositories';
import { readNotificationPreferences } from '../settings/notificationPreferences';

const PUSH_REG_STORAGE_PREFIX = 'unknown_push_registration_v1:';

interface CapacitorRuntime {
  getPlatform?: () => string;
  Plugins?: {
    PushNotifications?: {
      requestPermissions?: () => Promise<{ receive?: string }>;
      register?: () => Promise<void>;
    };
  };
}

function getCapacitorRuntime(): CapacitorRuntime | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorRuntime }).Capacitor;
}

/**
 * Detects target push transport (FCM on Android, APNs on iOS, Web Push fallback)
 * without requiring build-time native plugin imports.
 */
export function detectPushPlatform(): PushPlatform {
  const cap = getCapacitorRuntime();
  const capPlatform = cap?.getPlatform?.();
  if (capPlatform === 'android') return 'ANDROID_FCM';
  if (capPlatform === 'ios') return 'IOS_APNS';

  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('android') && ua.includes('wv')) return 'ANDROID_FCM';
    if (/iphone|ipad|ipod/.test(ua) && !('MSStream' in window)) {
      const standalone =
        (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
      if (standalone && cap) return 'IOS_APNS';
    }
  }
  return 'WEB';
}

/**
 * Builds a strictly generic push notification payload with zero PII.
 * Never includes sender names, message excerpts, photos, or city data.
 */
export function buildPrivacySafePushPayload(
  eventType: PushEventType,
  locale: AppLocale
): GenericPushPayloadDTO {
  if (locale === 'bn') {
    switch (eventType) {
      case 'NEW_MATCH':
        return {
          eventType,
          title: 'UNKNOWN',
          body: 'UNKNOWN-এ নতুন ম্যাচ তৈরি হয়েছে',
          deepLinkTab: 'matches',
          containsPii: false,
        };
      case 'NEW_MESSAGE':
        return {
          eventType,
          title: 'UNKNOWN',
          body: 'নতুন বার্তা এসেছে',
          deepLinkTab: 'matches',
          containsPii: false,
        };
      case 'ANONYMOUS_SESSION_READY':
        return {
          eventType,
          title: 'UNKNOWN',
          body: 'অজ্ঞাত ম্যাচ প্রস্তুত',
          deepLinkTab: 'anonymous',
          containsPii: false,
        };
    }
  }

  switch (eventType) {
    case 'NEW_MATCH':
      return {
        eventType,
        title: 'UNKNOWN',
        body: 'New match on UNKNOWN',
        deepLinkTab: 'matches',
        containsPii: false,
      };
    case 'NEW_MESSAGE':
      return {
        eventType,
        title: 'UNKNOWN',
        body: 'New message',
        deepLinkTab: 'matches',
        containsPii: false,
      };
    case 'ANONYMOUS_SESSION_READY':
      return {
        eventType,
        title: 'UNKNOWN',
        body: 'Anonymous match ready',
        deepLinkTab: 'anonymous',
        containsPii: false,
      };
  }
}

export function isPushEventEnabled(
  uid: string,
  eventType: PushEventType
): boolean {
  const prefs = readNotificationPreferences(uid);
  switch (eventType) {
    case 'NEW_MATCH':
      return prefs.newMatches;
    case 'NEW_MESSAGE':
      return prefs.newMessages;
    case 'ANONYMOUS_SESSION_READY':
      return prefs.anonymousSessionAlerts;
  }
}

export function composePrivacySafePushIfEnabled(
  uid: string,
  eventType: PushEventType,
  locale: AppLocale
): GenericPushPayloadDTO | null {
  if (!isPushEventEnabled(uid, eventType)) {
    return null;
  }
  return buildPrivacySafePushPayload(eventType, locale);
}

export function readLocalPushRegistration(
  uid: string
): PushDeviceRegistrationDTO | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${PUSH_REG_STORAGE_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as PushDeviceRegistrationDTO) : null;
  } catch {
    return null;
  }
}

function writeLocalPushRegistration(
  uid: string,
  registration: PushDeviceRegistrationDTO | null
): void {
  if (typeof window === 'undefined') return;
  if (!registration) {
    window.localStorage.removeItem(`${PUSH_REG_STORAGE_PREFIX}${uid}`);
    return;
  }
  window.localStorage.setItem(
    `${PUSH_REG_STORAGE_PREFIX}${uid}`,
    JSON.stringify(registration)
  );
}

export async function registerDevicePushAlerts(
  uid: string,
  platformOverride?: PushPlatform
): Promise<PushDeviceRegistrationDTO> {
  const platform = platformOverride ?? detectPushPlatform();
  const cap = getCapacitorRuntime();

  if (cap?.Plugins?.PushNotifications?.requestPermissions) {
    const perm = await cap.Plugins.PushNotifications.requestPermissions();
    if (perm.receive === 'granted') {
      await cap.Plugins.PushNotifications.register?.();
    }
  } else if (
    platform === 'WEB' &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'default'
  ) {
    try {
      await Notification.requestPermission();
    } catch {
      // Browser permission prompt unavailable in headless/iframe contexts
    }
  }

  const pseudoDeviceToken = `tok_${platform.toLowerCase()}_${uid.slice(0, 8)}_${Date.now().toString(36)}`;
  const registration = await getBillingRepository().registerPushToken(
    platform,
    pseudoDeviceToken
  );
  writeLocalPushRegistration(uid, registration);
  return registration;
}

export async function revokeDevicePushAlerts(uid: string): Promise<void> {
  try {
    await getBillingRepository().revokePushTokens();
  } finally {
    writeLocalPushRegistration(uid, null);
  }
}
