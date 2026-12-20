import { EntitlementTier, IceServerDTO } from '../domain';

export interface TierVoiceQuotaPolicy {
  tier: EntitlementTier;
  dailyLimitCalls: number;
  maxCallDurationSeconds: number;
  dailyLimitMinutes: number;
}

/**
 * Server-authoritative voice quota policy table.
 * Values can be overridden via environment configuration without client recompilation
 * and are enforced server-side (Mock adapter in preview, Cloud Functions / Spring Boot in production).
 *
 * Security & Fairness Rule:
 * - Receiving incoming calls, declining calls, blocking, and reporting are NEVER quota-limited or paywalled.
 */
function parsePositiveInt(raw: unknown, fallback: number): number {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

export function getVoiceQuotaPolicy(tier: EntitlementTier): TierVoiceQuotaPolicy {
  const env =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env
      : ({} as Record<string, unknown>);

  if (tier === 'PREMIUM') {
    const dailyLimitCalls = parsePositiveInt(
      env.VITE_VOICE_PREMIUM_DAILY_CALLS,
      15
    );
    const maxCallDurationSeconds = parsePositiveInt(
      env.VITE_VOICE_PREMIUM_MAX_SECONDS,
      30 * 60
    );
    return {
      tier: 'PREMIUM',
      dailyLimitCalls,
      maxCallDurationSeconds,
      dailyLimitMinutes: Math.round(
        (dailyLimitCalls * maxCallDurationSeconds) / 60
      ),
    };
  }

  const dailyLimitCalls = parsePositiveInt(env.VITE_VOICE_FREE_DAILY_CALLS, 2);
  const maxCallDurationSeconds = parsePositiveInt(
    env.VITE_VOICE_FREE_MAX_SECONDS,
    5 * 60
  );
  return {
    tier: 'FREE',
    dailyLimitCalls,
    maxCallDurationSeconds,
    dailyLimitMinutes: Math.round(
      (dailyLimitCalls * maxCallDurationSeconds) / 60
    ),
  };
}

/**
 * Low-cost P2P-first ICE server configuration:
 * - Uses public STUN for direct P2P negotiation.
 * - Optional short-lived TURN credentials (never permanent secrets) are minted
 *   per-call by the backend / Cloud Function when NAT traversal requires a relay.
 */
export function buildDefaultIceServers(
  expiresAtIso: string,
  shortLivedTurn?: {
    urls: string[];
    username: string;
    credential: string;
  }
): IceServerDTO[] {
  const servers: IceServerDTO[] = [
    {
      urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'],
      expiresAtIso,
    },
  ];

  if (
    shortLivedTurn &&
    shortLivedTurn.urls.length > 0 &&
    shortLivedTurn.username &&
    shortLivedTurn.credential
  ) {
    servers.push({
      urls: shortLivedTurn.urls,
      username: shortLivedTurn.username,
      credential: shortLivedTurn.credential,
      expiresAtIso,
    });
  }

  return servers;
}
