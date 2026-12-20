import {
  AppStoreVerifyTransactionInput,
  BillingEntitlementDTO,
  BillingStoreProvider,
  DomainError,
  DomainErrorCode,
  GooglePlayVerifyPurchaseInput,
  PrivateIdentityDTO,
  PushDeviceRegistrationDTO,
  PushPlatform,
  SubscriptionState,
} from '../../domain';
import {
  AppStoreServerApiVerifier,
  GooglePlayBillingVerifier,
  VerifiedStoreSubscriptionRecord,
  normalizeAppStoreTransactionStatus,
  normalizeGooglePlaySubscriptionState,
  resolveAuthoritativeTier,
  toAuthoritativeEntitlementDto,
} from '../billingVerifiers';
import { BillingRepository } from '../contracts';

const ENTITLEMENTS_KEY = 'unknown_mock_entitlements_v1';
const BILLING_LEDGER_KEY = 'unknown_mock_billing_ledger_v1';
const PUSH_DEVICES_KEY = 'unknown_mock_push_devices_v1';
const CURRENT_SESSION_KEY = 'unknown_mock_current_session_v1';
const PRIVATE_STORE_KEY = 'unknown_mock_private_identities_v1';

interface StoredLedgerEntry {
  uid: string;
  idempotencyKey: string;
  storeTransactionKey: string;
  entitlement: BillingEntitlementDTO;
  recordedAtIso: string;
}

interface StoredPushDevice extends PushDeviceRegistrationDTO {
  tokenHash: string;
}

function getAuthenticatedUid(): string {
  const rawSession = window.localStorage.getItem(CURRENT_SESSION_KEY);
  if (!rawSession) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Please sign in to verify subscriptions or manage push alerts.'
    );
  }
  const session = JSON.parse(rawSession) as { uid: string };
  const rawPrivate = window.localStorage.getItem(PRIVATE_STORE_KEY);
  const records = rawPrivate
    ? (JSON.parse(rawPrivate) as Record<
        string,
        { identity: PrivateIdentityDTO }
      >)
    : {};
  const identity = records[session.uid]?.identity;
  if (!identity) {
    throw new DomainError(
      DomainErrorCode.UNAUTHENTICATED,
      'Authenticated identity record not found.'
    );
  }
  return session.uid;
}

function readEntitlementMap(): Record<string, BillingEntitlementDTO> {
  try {
    const raw = window.localStorage.getItem(ENTITLEMENTS_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, BillingEntitlementDTO>)
      : {};
  } catch {
    return {};
  }
}

function writeEntitlementMap(
  map: Record<string, BillingEntitlementDTO>
): void {
  window.localStorage.setItem(ENTITLEMENTS_KEY, JSON.stringify(map));
}

function readLedger(): StoredLedgerEntry[] {
  try {
    const raw = window.localStorage.getItem(BILLING_LEDGER_KEY);
    return raw ? (JSON.parse(raw) as StoredLedgerEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLedger(entries: StoredLedgerEntry[]): void {
  window.localStorage.setItem(BILLING_LEDGER_KEY, JSON.stringify(entries));
}

function readPushDeviceMap(): Record<string, StoredPushDevice[]> {
  try {
    const raw = window.localStorage.getItem(PUSH_DEVICES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, StoredPushDevice[]>) : {};
  } catch {
    return {};
  }
}

function writePushDeviceMap(map: Record<string, StoredPushDevice[]>): void {
  window.localStorage.setItem(PUSH_DEVICES_KEY, JSON.stringify(map));
}

function hashTokenPreview(token: string): string {
  let acc = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    acc ^= token.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return `pt_${(acc >>> 0).toString(16)}`;
}

function defaultFreeEntitlement(): BillingEntitlementDTO {
  return {
    tier: 'FREE',
    status: 'EXPIRED',
    provider: 'NONE',
    productId: null,
    validUntilIso: null,
    graceUntilIso: null,
    autoRenewing: false,
    lastVerifiedAtIso: null,
    isSandbox: false,
  };
}

/**
 * Local sandbox Google Play Developer API simulator.
 * Parses sandbox purchase tokens cleanly into canonical VerifiedStoreSubscriptionRecord
 * and enforces exact state-to-entitlement semantics.
 */
class SandboxGooglePlayVerifier implements GooglePlayBillingVerifier {
  async verifyPurchaseToken(
    _uid: string,
    input: GooglePlayVerifyPurchaseInput
  ): Promise<VerifiedStoreSubscriptionRecord> {
    if (!input.purchaseToken.trim() || !input.subscriptionId.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Google Play purchase token and subscriptionId are required.'
      );
    }

    const tokenUpper = input.purchaseToken.toUpperCase();
    const nowMs = Date.now();
    const thirtyDaysIso = new Date(
      nowMs + 30 * 24 * 60 * 60 * 1000
    ).toISOString();
    const threeDaysIso = new Date(
      nowMs + 3 * 24 * 60 * 60 * 1000
    ).toISOString();
    const expiredIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

    let rawPlayState:
      | 'SUBSCRIPTION_STATE_ACTIVE'
      | 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
      | 'SUBSCRIPTION_STATE_CANCELED'
      | 'SUBSCRIPTION_STATE_EXPIRED'
      | 'SUBSCRIPTION_STATE_REVOKED' = 'SUBSCRIPTION_STATE_ACTIVE';

    if (tokenUpper.includes('GRACE')) {
      rawPlayState = 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';
    } else if (tokenUpper.includes('CANCELED')) {
      rawPlayState = 'SUBSCRIPTION_STATE_CANCELED';
    } else if (tokenUpper.includes('EXPIRED')) {
      rawPlayState = 'SUBSCRIPTION_STATE_EXPIRED';
    } else if (tokenUpper.includes('REFUND') || tokenUpper.includes('REVOKED')) {
      rawPlayState = 'SUBSCRIPTION_STATE_REVOKED';
    }

    const normalized = normalizeGooglePlaySubscriptionState(rawPlayState);
    return {
      provider: 'GOOGLE_PLAY',
      productId: input.subscriptionId,
      storeTransactionKey: `play:${input.packageName}:${input.purchaseToken}`,
      rawStoreState: rawPlayState,
      normalizedState: normalized,
      validUntilIso:
        normalized === 'EXPIRED' || normalized === 'REFUNDED'
          ? expiredIso
          : thirtyDaysIso,
      graceUntilIso: normalized === 'GRACE_PERIOD' ? threeDaysIso : null,
      autoRenewing: normalized === 'ACTIVE' || normalized === 'GRACE_PERIOD',
      isSandbox: true,
      verifiedAtIso: new Date(nowMs).toISOString(),
    };
  }
}

/**
 * Local sandbox Apple App Store Server API simulator.
 */
class SandboxAppStoreVerifier implements AppStoreServerApiVerifier {
  async verifyTransaction(
    _uid: string,
    input: AppStoreVerifyTransactionInput
  ): Promise<VerifiedStoreSubscriptionRecord> {
    if (!input.transactionId.trim() || !input.bundleId.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'App Store transactionId and bundleId are required.'
      );
    }

    const txUpper = input.transactionId.toUpperCase();
    const nowMs = Date.now();
    const thirtyDaysIso = new Date(
      nowMs + 30 * 24 * 60 * 60 * 1000
    ).toISOString();
    const threeDaysIso = new Date(
      nowMs + 3 * 24 * 60 * 60 * 1000
    ).toISOString();
    const expiredIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

    let rawStatus:
      | 'ACTIVE'
      | 'BILLING_GRACE_PERIOD'
      | 'CANCELLED'
      | 'EXPIRED'
      | 'REVOKED' = 'ACTIVE';

    if (txUpper.includes('GRACE')) {
      rawStatus = 'BILLING_GRACE_PERIOD';
    } else if (txUpper.includes('CANCELED') || txUpper.includes('CANCELLED')) {
      rawStatus = 'CANCELLED';
    } else if (txUpper.includes('EXPIRED')) {
      rawStatus = 'EXPIRED';
    } else if (txUpper.includes('REFUND') || txUpper.includes('REVOKED')) {
      rawStatus = 'REVOKED';
    }

    const normalized = normalizeAppStoreTransactionStatus(rawStatus);
    return {
      provider: 'APP_STORE',
      productId: 'com.unknown.social.premium.monthly',
      storeTransactionKey: `appstore:${input.bundleId}:${input.transactionId}`,
      rawStoreState: rawStatus,
      normalizedState: normalized,
      validUntilIso:
        normalized === 'EXPIRED' || normalized === 'REFUNDED'
          ? expiredIso
          : thirtyDaysIso,
      graceUntilIso: normalized === 'GRACE_PERIOD' ? threeDaysIso : null,
      autoRenewing: normalized === 'ACTIVE' || normalized === 'GRACE_PERIOD',
      isSandbox: input.environment === 'Sandbox',
      verifiedAtIso: new Date(nowMs).toISOString(),
    };
  }
}

export class MockBillingAdapter implements BillingRepository {
  private readonly playVerifier = new SandboxGooglePlayVerifier();
  private readonly appStoreVerifier = new SandboxAppStoreVerifier();

  async getEntitlement(): Promise<BillingEntitlementDTO> {
    const uid = getAuthenticatedUid();
    const map = readEntitlementMap();
    const existing = map[uid];
    if (!existing) {
      return defaultFreeEntitlement();
    }

    // Re-evaluate authoritative tier dynamically in case grace/period expired
    const effectiveTier = resolveAuthoritativeTier(
      existing.status,
      existing.validUntilIso,
      existing.graceUntilIso
    );
    if (effectiveTier !== existing.tier) {
      const updated: BillingEntitlementDTO = {
        ...existing,
        tier: effectiveTier,
        status:
          effectiveTier === 'FREE' && existing.status !== 'REFUNDED'
            ? 'EXPIRED'
            : existing.status,
      };
      map[uid] = updated;
      writeEntitlementMap(map);
      return updated;
    }

    return existing;
  }

  private persistVerifiedIdempotently(
    uid: string,
    idempotencyKey: string,
    record: VerifiedStoreSubscriptionRecord
  ): BillingEntitlementDTO {
    const ledger = readLedger();
    const existingByIdem = ledger.find(
      (item) =>
        item.uid === uid &&
        (item.idempotencyKey === idempotencyKey ||
          item.storeTransactionKey === record.storeTransactionKey)
    );
    if (existingByIdem) {
      return existingByIdem.entitlement;
    }

    const dto = toAuthoritativeEntitlementDto(record, idempotencyKey);
    const map = readEntitlementMap();
    map[uid] = dto;
    writeEntitlementMap(map);

    writeLedger([
      {
        uid,
        idempotencyKey,
        storeTransactionKey: record.storeTransactionKey,
        entitlement: dto,
        recordedAtIso: new Date().toISOString(),
      },
      ...ledger.slice(0, 49),
    ]);

    return dto;
  }

  async verifyGooglePlayPurchase(
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO> {
    const uid = getAuthenticatedUid();
    const ledger = readLedger();
    const replay = ledger.find(
      (e) => e.uid === uid && e.idempotencyKey === input.idempotencyKey
    );
    if (replay) {
      return replay.entitlement;
    }

    const verified = await this.playVerifier.verifyPurchaseToken(uid, input);
    return this.persistVerifiedIdempotently(uid, input.idempotencyKey, verified);
  }

  async verifyAppStoreTransaction(
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO> {
    const uid = getAuthenticatedUid();
    const ledger = readLedger();
    const replay = ledger.find(
      (e) => e.uid === uid && e.idempotencyKey === input.idempotencyKey
    );
    if (replay) {
      return replay.entitlement;
    }

    const verified = await this.appStoreVerifier.verifyTransaction(uid, input);
    return this.persistVerifiedIdempotently(uid, input.idempotencyKey, verified);
  }

  /**
   * DEVELOPMENT SANDBOX SIMULATOR ONLY:
   * Simulates a Google Play or App Store server-side verification transition
   * for QA verification of ACTIVE, GRACE_PERIOD, CANCELED, EXPIRED, and REFUNDED
   * states idempotently.
   */
  async simulateSandboxTransition(
    provider: Exclude<BillingStoreProvider, 'NONE'>,
    targetState: SubscriptionState
  ): Promise<BillingEntitlementDTO> {
    const uid = getAuthenticatedUid();
    const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const idempotencyKey = `sandbox_${provider}_${targetState}_${nonce}`;

    if (provider === 'GOOGLE_PLAY') {
      return this.verifyGooglePlayPurchase({
        packageName: 'com.unknown.social',
        subscriptionId: 'unknown_premium_monthly',
        purchaseToken: `sandbox_play_${targetState}_${nonce}`,
        idempotencyKey,
      });
    }

    return this.verifyAppStoreTransaction({
      bundleId: 'com.unknown.social',
      transactionId: `sandbox_appstore_${targetState}_${nonce}`,
      originalTransactionId: `orig_${uid.slice(0, 8)}`,
      environment: 'Sandbox',
      idempotencyKey,
    });
  }

  async registerPushToken(
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO> {
    const uid = getAuthenticatedUid();
    if (!token.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Push registration token is required.'
      );
    }
    const tokenHash = hashTokenPreview(token);
    const map = readPushDeviceMap();
    const current = map[uid] ?? [];
    const nowIso = new Date().toISOString();
    const existingIdx = current.findIndex((d) => d.tokenHash === tokenHash);

    const record: StoredPushDevice = {
      deviceId:
        existingIdx >= 0
          ? current[existingIdx].deviceId
          : `dev_${platform.toLowerCase()}_${tokenHash.slice(3, 9)}`,
      platform,
      registeredAtIso: nowIso,
      active: true,
      tokenHash,
    };

    if (existingIdx >= 0) {
      current[existingIdx] = record;
    } else {
      current.unshift(record);
    }
    map[uid] = current.slice(0, 5);
    writePushDeviceMap(map);

    return {
      deviceId: record.deviceId,
      platform: record.platform,
      registeredAtIso: record.registeredAtIso,
      active: record.active,
    };
  }

  async revokePushTokens(): Promise<void> {
    const uid = getAuthenticatedUid();
    const map = readPushDeviceMap();
    delete map[uid];
    writePushDeviceMap(map);
  }
}
