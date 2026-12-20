import {
  AppStoreVerifyTransactionInput,
  BillingEntitlementDTO,
  BillingStoreProvider,
  EntitlementTier,
  GooglePlayVerifyPurchaseInput,
  SubscriptionState,
} from '../domain';

/**
 * Canonical store verification record returned by server-side Google Play
 * Developer API (`purchases.subscriptionsv2.get`) or Apple App Store Server API
 * (`/inApps/v1/transactions/{transactionId}`) verifiers.
 */
export interface VerifiedStoreSubscriptionRecord {
  provider: Exclude<BillingStoreProvider, 'NONE'>;
  productId: string;
  storeTransactionKey: string;
  rawStoreState: string;
  normalizedState: SubscriptionState;
  validUntilIso: string | null;
  graceUntilIso: string | null;
  autoRenewing: boolean;
  isSandbox: boolean;
  verifiedAtIso: string;
}

/**
 * Server-side Google Play Billing verifier interface.
 * Production backend implementations call Android Publisher API v3
 * (`purchases.subscriptionsv2.get`) using service account credentials held
 * strictly server-side.
 */
export interface GooglePlayBillingVerifier {
  verifyPurchaseToken(
    uid: string,
    input: GooglePlayVerifyPurchaseInput
  ): Promise<VerifiedStoreSubscriptionRecord>;
}

/**
 * Server-side Apple App Store Server API verifier interface.
 * Production backend implementations verify JWS signatures chained to Apple Root
 * CA or query `/inApps/v1/transactions/{transactionId}` via App Store Connect API keys
 * held strictly server-side.
 */
export interface AppStoreServerApiVerifier {
  verifyTransaction(
    uid: string,
    input: AppStoreVerifyTransactionInput
  ): Promise<VerifiedStoreSubscriptionRecord>;
}

/**
 * Derives authoritative tier strictly from verified subscription status and
 * server timestamps. Never trusts any client-side boolean.
 */
export function resolveAuthoritativeTier(
  status: SubscriptionState,
  validUntilIso: string | null,
  graceUntilIso?: string | null,
  nowMs: number = Date.now()
): EntitlementTier {
  if (status === 'EXPIRED' || status === 'REFUNDED') {
    return 'FREE';
  }

  if (status === 'GRACE_PERIOD') {
    const graceEnd = graceUntilIso ?? validUntilIso;
    if (!graceEnd) return 'PREMIUM';
    const graceMs = Date.parse(graceEnd);
    return Number.isFinite(graceMs) && graceMs > nowMs ? 'PREMIUM' : 'FREE';
  }

  if (status === 'CANCELED') {
    if (!validUntilIso) return 'FREE';
    const endMs = Date.parse(validUntilIso);
    return Number.isFinite(endMs) && endMs > nowMs ? 'PREMIUM' : 'FREE';
  }

  // ACTIVE
  if (!validUntilIso) return 'PREMIUM';
  const validMs = Date.parse(validUntilIso);
  return Number.isFinite(validMs) && validMs > nowMs ? 'PREMIUM' : 'FREE';
}

export function normalizeGooglePlaySubscriptionState(
  playState:
    | 'SUBSCRIPTION_STATE_ACTIVE'
    | 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD'
    | 'SUBSCRIPTION_STATE_CANCELED'
    | 'SUBSCRIPTION_STATE_EXPIRED'
    | 'SUBSCRIPTION_STATE_ON_HOLD'
    | 'SUBSCRIPTION_STATE_REVOKED'
): SubscriptionState {
  switch (playState) {
    case 'SUBSCRIPTION_STATE_ACTIVE':
      return 'ACTIVE';
    case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
      return 'GRACE_PERIOD';
    case 'SUBSCRIPTION_STATE_CANCELED':
      return 'CANCELED';
    case 'SUBSCRIPTION_STATE_REVOKED':
      return 'REFUNDED';
    case 'SUBSCRIPTION_STATE_EXPIRED':
    case 'SUBSCRIPTION_STATE_ON_HOLD':
    default:
      return 'EXPIRED';
  }
}

export function normalizeAppStoreTransactionStatus(
  appStoreStatus: 'ACTIVE' | 'BILLING_GRACE_PERIOD' | 'CANCELLED' | 'EXPIRED' | 'REVOKED'
): SubscriptionState {
  switch (appStoreStatus) {
    case 'ACTIVE':
      return 'ACTIVE';
    case 'BILLING_GRACE_PERIOD':
      return 'GRACE_PERIOD';
    case 'CANCELLED':
      return 'CANCELED';
    case 'REVOKED':
      return 'REFUNDED';
    case 'EXPIRED':
    default:
      return 'EXPIRED';
  }
}

export function toAuthoritativeEntitlementDto(
  record: VerifiedStoreSubscriptionRecord,
  idempotencyKey?: string
): BillingEntitlementDTO {
  const tier = resolveAuthoritativeTier(
    record.normalizedState,
    record.validUntilIso,
    record.graceUntilIso
  );
  return {
    tier,
    status: record.normalizedState,
    provider: record.provider,
    productId: record.productId,
    validUntilIso: record.validUntilIso,
    graceUntilIso: record.graceUntilIso,
    autoRenewing: record.autoRenewing,
    lastVerifiedAtIso: record.verifiedAtIso,
    isSandbox: record.isSandbox,
    idempotencyKey,
  };
}
