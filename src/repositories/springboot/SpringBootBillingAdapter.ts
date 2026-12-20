import {
  AppStoreVerifyTransactionInput,
  BillingEntitlementDTO,
  GooglePlayVerifyPurchaseInput,
  PushDeviceRegistrationDTO,
  PushPlatform,
} from '../../domain';
import { BillingRepository } from '../contracts';
import { SpringBootClient } from './SpringBootClient';

export class SpringBootBillingAdapter implements BillingRepository {
  private readonly client: SpringBootClient;

  constructor(client: SpringBootClient) {
    this.client = client;
  }

  async getEntitlement(): Promise<BillingEntitlementDTO> {
    return this.client.request<BillingEntitlementDTO>(
      '/api/v1/billing/entitlement',
      { method: 'GET' }
    );
  }

  async verifyGooglePlayPurchase(
    input: GooglePlayVerifyPurchaseInput
  ): Promise<BillingEntitlementDTO> {
    return this.client.request<BillingEntitlementDTO>(
      '/api/v1/billing/verify/google-play',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  }

  async verifyAppStoreTransaction(
    input: AppStoreVerifyTransactionInput
  ): Promise<BillingEntitlementDTO> {
    return this.client.request<BillingEntitlementDTO>(
      '/api/v1/billing/verify/app-store',
      {
        method: 'POST',
        body: JSON.stringify(input),
      }
    );
  }

  async registerPushToken(
    platform: PushPlatform,
    token: string
  ): Promise<PushDeviceRegistrationDTO> {
    return this.client.request<PushDeviceRegistrationDTO>(
      '/api/v1/notifications/devices',
      {
        method: 'POST',
        body: JSON.stringify({ platform, token }),
      }
    );
  }

  async revokePushTokens(): Promise<void> {
    await this.client.request<void>('/api/v1/notifications/devices', {
      method: 'DELETE',
    });
  }
}
