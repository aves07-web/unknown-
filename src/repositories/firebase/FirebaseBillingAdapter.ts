import {
  AppStoreVerifyTransactionInput,
  BillingEntitlementDTO,
  DomainError,
  DomainErrorCode,
  GooglePlayVerifyPurchaseInput,
  PushDeviceRegistrationDTO,
  PushPlatform,
} from '../../domain';
import { BillingRepository } from '../contracts';

/**
 * Typed Firebase Cloud Functions bridge for server-verified store purchases
 * and privacy-safe FCM/APNs push device tokens.
 *
 * Security Contract:
 * - Client NEVER computes or writes `tier: 'PREMIUM'` directly to Firestore.
 * - Cloud Functions verify Google Play Developer API purchase tokens and Apple
 *   App Store Server API transactions using server-held store credentials, then
 *   atomically write `entitlements/{uid}` with idempotency keys.
 */
export interface FirebaseBillingBridge {
  getCurrentUid(): string | null;
  getEntitlement(uid: string): Promise<BillingEntitlementDTO>;
  verifyGooglePlayPurchase(
    uid: string,
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO>;
  verifyAppStoreTransaction(
    uid: string,
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO>;
  registerPushToken(
    uid: string,
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO>;
  revokePushTokens(uid: string): Promise<void>;
}

export class FirebaseBillingAdapter implements BillingRepository {
  private readonly bridge: FirebaseBillingBridge | null;

  constructor(bridge: FirebaseBillingBridge | null = null) {
    this.bridge = bridge;
  }

  private requireBridge(): { bridge: FirebaseBillingBridge; uid: string } {
    if (!this.bridge) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Firebase Billing Cloud Functions bridge is not configured in this preview.'
      );
    }
    const uid = this.bridge.getCurrentUid();
    if (!uid) {
      throw new DomainError(
        DomainErrorCode.UNAUTHENTICATED,
        'Sign in required.'
      );
    }
    return { bridge: this.bridge, uid };
  }

  async getEntitlement(): Promise<BillingEntitlementDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.getEntitlement(uid);
  }

  async verifyGooglePlayPurchase(
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.verifyGooglePlayPurchase(uid, input);
  }

  async verifyAppStoreTransaction(
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.verifyAppStoreTransaction(uid, input);
  }

  async registerPushToken(
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO> {
    const { bridge, uid } = this.requireBridge();
    return bridge.registerPushToken(uid, platform, token);
  }

  async revokePushTokens(): Promise<void> {
    const { bridge, uid } = this.requireBridge();
    await bridge.revokePushTokens(uid);
  }
}
