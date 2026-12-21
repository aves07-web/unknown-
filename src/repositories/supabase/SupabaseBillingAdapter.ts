import {
  AppStoreVerifyTransactionInput,
  BillingEntitlementDTO,
  BillingStoreProvider,
  DomainError,
  DomainErrorCode,
  GooglePlayVerifyPurchaseInput,
  PushDeviceRegistrationDTO,
  PushPlatform,
  SubscriptionState,
} from '../../domain';
import { requireSupabase } from '../../lib/supabase';
import { resolveAuthoritativeTier } from '../billingVerifiers';
import { BillingRepository } from '../contracts';
import { mapSupabaseError, requireAuthenticatedOwnRow } from './supabaseHelpers';

interface SupabaseEntitlementRow {
  user_id: string;
  tier: 'FREE' | 'PREMIUM';
  status: SubscriptionState;
  provider: BillingStoreProvider;
  product_id: string | null;
  valid_until: string | null;
  grace_until: string | null;
  auto_renewing: boolean;
  last_verified_at: string | null;
  is_sandbox: boolean;
  idempotency_key: string | null;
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

function hashTokenPreview(token: string): string {
  let acc = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    acc ^= token.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return `pt_${(acc >>> 0).toString(16)}`;
}

export class SupabaseBillingAdapter implements BillingRepository {
  async getEntitlement(): Promise<BillingEntitlementDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { data, error } = await client
      .from('billing_entitlements')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle<SupabaseEntitlementRow>();

    if (error || !data) {
      return defaultFreeEntitlement();
    }

    const effectiveTier = resolveAuthoritativeTier(
      data.status,
      data.valid_until,
      data.grace_until
    );

    return {
      tier: effectiveTier,
      status:
        effectiveTier === 'FREE' && data.status !== 'REFUNDED'
          ? 'EXPIRED'
          : data.status,
      provider: data.provider,
      productId: data.product_id,
      validUntilIso: data.valid_until,
      graceUntilIso: data.grace_until,
      autoRenewing: Boolean(data.auto_renewing),
      lastVerifiedAtIso: data.last_verified_at,
      isSandbox: Boolean(data.is_sandbox),
      idempotencyKey: data.idempotency_key ?? undefined,
    };
  }

  async verifyGooglePlayPurchase(
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    if (!input.purchaseToken.trim() || !input.subscriptionId.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Google Play purchase token and subscriptionId are required.'
      );
    }

    const { data: rpcData, error: rpcErr } = await client.functions.invoke(
      'verify-google-play-purchase',
      { body: { ...input, userId: user.id } }
    );

    if (!rpcErr && rpcData) {
      return rpcData as BillingEntitlementDTO;
    }

    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'Subscription verification requires the configured server-side store webhook or Edge Function.'
    );
  }

  async verifyAppStoreTransaction(
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    if (!input.transactionId.trim() || !input.bundleId.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'App Store transactionId and bundleId are required.'
      );
    }

    const { data: rpcData, error: rpcErr } = await client.functions.invoke(
      'verify-app-store-transaction',
      { body: { ...input, userId: user.id } }
    );

    if (!rpcErr && rpcData) {
      return rpcData as BillingEntitlementDTO;
    }

    throw new DomainError(
      DomainErrorCode.FORBIDDEN,
      'Subscription verification requires the configured server-side store webhook or Edge Function.'
    );
  }

  async registerPushToken(
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);
    if (!token.trim()) {
      throw new DomainError(
        DomainErrorCode.VALIDATION_ERROR,
        'Push registration token is required.'
      );
    }

    const tokenHash = hashTokenPreview(token);
    const deviceId = `dev_${platform.toLowerCase()}_${tokenHash.slice(3, 9)}`;
    const nowIso = new Date().toISOString();

    const { error } = await client.from('push_devices').upsert(
      {
        id: deviceId,
        user_id: user.id,
        platform,
        token_hash: tokenHash,
        registered_at: nowIso,
        active: true,
      },
      { onConflict: 'id' }
    );

    if (error) {
      throw mapSupabaseError(error);
    }

    return {
      deviceId,
      platform,
      registeredAtIso: nowIso,
      active: true,
    };
  }

  async revokePushTokens(): Promise<void> {
    const client = requireSupabase();
    const { user } = await requireAuthenticatedOwnRow(client);

    const { error } = await client
      .from('push_devices')
      .delete()
      .eq('user_id', user.id);

    if (error) {
      throw mapSupabaseError(error);
    }
  }
}
