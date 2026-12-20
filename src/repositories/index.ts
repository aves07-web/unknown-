import { getAppEnvironment } from '../config/env';
import {
  AuthRepository,
  BillingRepository,
  ChatRepository,
  DiscoveryRepository,
  MatchRepository,
  ProfileRepository,
  SafetyRepository,
  SessionRepository,
  VoiceRepository,
} from './contracts';
import { FirebaseAuthAdapter } from './firebase/FirebaseAuthAdapter';
import { FirebaseBillingAdapter } from './firebase/FirebaseBillingAdapter';
import { FirebaseChatAdapter } from './firebase/FirebaseChatAdapter';
import { FirebaseDiscoveryAdapter } from './firebase/FirebaseDiscoveryAdapter';
import { FirebaseMatchAdapter } from './firebase/FirebaseMatchAdapter';
import { FirebaseProfileAdapter } from './firebase/FirebaseProfileAdapter';
import { FirebaseSafetyAdapter } from './firebase/FirebaseSafetyAdapter';
import { FirebaseSessionAdapter } from './firebase/FirebaseSessionAdapter';
import { FirebaseVoiceAdapter } from './firebase/FirebaseVoiceAdapter';
import { MockAuthAdapter } from './mock/MockAuthAdapter';
import { MockBillingAdapter } from './mock/MockBillingAdapter';
import { MockChatAdapter } from './mock/MockChatAdapter';
import { MockDiscoveryAdapter } from './mock/MockDiscoveryAdapter';
import { MockMatchAdapter } from './mock/MockMatchAdapter';
import { MockProfileAdapter } from './mock/MockProfileAdapter';
import { MockSafetyAdapter } from './mock/MockSafetyAdapter';
import { MockSessionAdapter } from './mock/MockSessionAdapter';
import { MockVoiceAdapter } from './mock/MockVoiceAdapter';
import { SpringBootAuthAdapter } from './springboot/SpringBootAuthAdapter';
import { SpringBootBillingAdapter } from './springboot/SpringBootBillingAdapter';
import { SpringBootChatAdapter } from './springboot/SpringBootChatAdapter';
import { SpringBootClient } from './springboot/SpringBootClient';
import { SpringBootDiscoveryAdapter } from './springboot/SpringBootDiscoveryAdapter';
import { SpringBootMatchAdapter } from './springboot/SpringBootMatchAdapter';
import { SpringBootProfileAdapter } from './springboot/SpringBootProfileAdapter';
import { SpringBootSafetyAdapter } from './springboot/SpringBootSafetyAdapter';
import { SpringBootSessionAdapter } from './springboot/SpringBootSessionAdapter';

export * from './contracts';
export * from './billingVerifiers';
export { FirebaseAuthAdapter } from './firebase/FirebaseAuthAdapter';
export { FirebaseBillingAdapter } from './firebase/FirebaseBillingAdapter';
export { FirebaseChatAdapter } from './firebase/FirebaseChatAdapter';
export { FirebaseDiscoveryAdapter } from './firebase/FirebaseDiscoveryAdapter';
export { FirebaseMatchAdapter } from './firebase/FirebaseMatchAdapter';
export { FirebaseProfileAdapter } from './firebase/FirebaseProfileAdapter';
export { FirebaseSafetyAdapter } from './firebase/FirebaseSafetyAdapter';
export { FirebaseSessionAdapter } from './firebase/FirebaseSessionAdapter';
export { FirebaseVoiceAdapter } from './firebase/FirebaseVoiceAdapter';
export { MockAuthAdapter } from './mock/MockAuthAdapter';
export { MockBillingAdapter } from './mock/MockBillingAdapter';
export { MockChatAdapter } from './mock/MockChatAdapter';
export { MockDiscoveryAdapter } from './mock/MockDiscoveryAdapter';
export { MockMatchAdapter } from './mock/MockMatchAdapter';
export { MockProfileAdapter } from './mock/MockProfileAdapter';
export { MockSafetyAdapter } from './mock/MockSafetyAdapter';
export { MockSessionAdapter } from './mock/MockSessionAdapter';
export { MockVoiceAdapter } from './mock/MockVoiceAdapter';
export { SpringBootAuthAdapter } from './springboot/SpringBootAuthAdapter';
export { SpringBootBillingAdapter } from './springboot/SpringBootBillingAdapter';
export { SpringBootChatAdapter } from './springboot/SpringBootChatAdapter';
export { SpringBootClient } from './springboot/SpringBootClient';
export { SpringBootDiscoveryAdapter } from './springboot/SpringBootDiscoveryAdapter';
export { SpringBootMatchAdapter } from './springboot/SpringBootMatchAdapter';
export { SpringBootProfileAdapter } from './springboot/SpringBootProfileAdapter';
export { SpringBootSafetyAdapter } from './springboot/SpringBootSafetyAdapter';
export { SpringBootSessionAdapter } from './springboot/SpringBootSessionAdapter';

let springBootClientInstance: SpringBootClient | null = null;
let authRepoInstance: AuthRepository | null = null;
let profileRepoInstance: ProfileRepository | null = null;
let discoveryRepoInstance: DiscoveryRepository | null = null;
let matchRepoInstance: MatchRepository | null = null;
let sessionRepoInstance: SessionRepository | null = null;
let chatRepoInstance: ChatRepository | null = null;
let safetyRepoInstance: SafetyRepository | null = null;
let voiceRepoInstance: VoiceRepository | null = null;
let billingRepoInstance: BillingRepository | null = null;

export function getSpringBootClient(): SpringBootClient {
  if (!springBootClientInstance) {
    springBootClientInstance = new SpringBootClient();
  }
  return springBootClientInstance;
}

export function getAuthRepository(): AuthRepository {
  if (authRepoInstance) return authRepoInstance;
  const { apiProvider } = getAppEnvironment();
  authRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootAuthAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseAuthAdapter(null)
        : new MockAuthAdapter();
  return authRepoInstance;
}

export function getProfileRepository(): ProfileRepository {
  if (profileRepoInstance) return profileRepoInstance;
  const { apiProvider } = getAppEnvironment();
  profileRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootProfileAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseProfileAdapter(null)
        : new MockProfileAdapter();
  return profileRepoInstance;
}

export function getDiscoveryRepository(): DiscoveryRepository {
  if (discoveryRepoInstance) return discoveryRepoInstance;
  const { apiProvider } = getAppEnvironment();
  discoveryRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootDiscoveryAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseDiscoveryAdapter(null)
        : new MockDiscoveryAdapter();
  return discoveryRepoInstance;
}

export function getMatchRepository(): MatchRepository {
  if (matchRepoInstance) return matchRepoInstance;
  const { apiProvider } = getAppEnvironment();
  matchRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootMatchAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseMatchAdapter(null)
        : new MockMatchAdapter();
  return matchRepoInstance;
}

export function getSessionRepository(): SessionRepository {
  if (sessionRepoInstance) return sessionRepoInstance;
  const { apiProvider } = getAppEnvironment();
  sessionRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootSessionAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseSessionAdapter(null)
        : new MockSessionAdapter();
  return sessionRepoInstance;
}

export function getChatRepository(): ChatRepository {
  if (chatRepoInstance) return chatRepoInstance;
  const { apiProvider } = getAppEnvironment();
  chatRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootChatAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseChatAdapter(null)
        : new MockChatAdapter();
  return chatRepoInstance;
}

export function getSafetyRepository(): SafetyRepository {
  if (safetyRepoInstance) return safetyRepoInstance;
  const { apiProvider } = getAppEnvironment();
  safetyRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootSafetyAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseSafetyAdapter(null)
        : new MockSafetyAdapter();
  return safetyRepoInstance;
}

export function getVoiceRepository(): VoiceRepository {
  if (voiceRepoInstance) return voiceRepoInstance;
  const { apiProvider } = getAppEnvironment();
  voiceRepoInstance =
    apiProvider === 'firebase'
      ? new FirebaseVoiceAdapter(null)
      : new MockVoiceAdapter();
  return voiceRepoInstance;
}

export function getBillingRepository(): BillingRepository {
  if (billingRepoInstance) return billingRepoInstance;
  const { apiProvider } = getAppEnvironment();
  billingRepoInstance =
    apiProvider === 'springboot'
      ? new SpringBootBillingAdapter(getSpringBootClient())
      : apiProvider === 'firebase'
        ? new FirebaseBillingAdapter(null)
        : new MockBillingAdapter();
  return billingRepoInstance;
}
