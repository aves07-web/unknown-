import { isSupabaseConfigured, supabase, supabaseUrl } from '../lib/supabase';

export type ApiProvider = 'mock' | 'firebase' | 'springboot' | 'supabase';

export interface FeatureFlagsConfig {
  anonymousQueueEnabled: boolean;
}

export interface AppEnvironment {
  apiProvider: ApiProvider;
  springApiUrl: string;
  firebaseProjectId: string | null;
  supabaseUrl: string | null;
  supabaseConfigured: boolean;
  appVersion: string;
  defaultCity: 'Dhaka';
  dailyFreeLikes: number;
  featureFlags: FeatureFlagsConfig;
}

export type SystemHealthStatus = 'READY' | 'CONFIG_REQUIRED';

export interface SystemHealthReport {
  provider: ApiProvider;
  status: SystemHealthStatus;
  checkedAtIso: string;
  endpointLabel: string;
  persistenceMode:
    | 'in-memory-local'
    | 'cloud-firestore'
    | 'postgresql-redis'
    | 'supabase-postgres';
}

function parseProvider(raw: unknown): ApiProvider {
  if (
    raw === 'firebase' ||
    raw === 'springboot' ||
    raw === 'supabase' ||
    raw === 'mock'
  ) {
    return raw;
  }
  return 'mock';
}

function parseBooleanFlag(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0') return false;
    if (normalized === 'true' || normalized === '1') return true;
  }
  return fallback;
}

function parsePositiveInt(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (Number.isFinite(num) && num >= 1) {
    return Math.min(1000, Math.floor(num));
  }
  return fallback;
}

export function getAppEnvironment(): AppEnvironment {
  const env = import.meta.env;
  return {
    apiProvider: parseProvider(env.VITE_API_PROVIDER),
    springApiUrl:
      typeof env.VITE_SPRING_API_URL === 'string' &&
      env.VITE_SPRING_API_URL.trim().length > 0
        ? env.VITE_SPRING_API_URL.trim()
        : 'http://localhost:8080',
    firebaseProjectId:
      typeof env.VITE_FIREBASE_PROJECT_ID === 'string' &&
      env.VITE_FIREBASE_PROJECT_ID.trim().length > 0
        ? env.VITE_FIREBASE_PROJECT_ID.trim()
        : null,
    supabaseUrl: supabaseUrl || null,
    supabaseConfigured: isSupabaseConfigured,
    appVersion: '0.1.0-stage1',
    defaultCity: 'Dhaka',
    dailyFreeLikes: parsePositiveInt(env.VITE_DAILY_FREE_LIKES, 20),
    featureFlags: {
      anonymousQueueEnabled: parseBooleanFlag(
        env.VITE_FEATURE_ANONYMOUS_QUEUE_ENABLED,
        true
      ),
    },
  };
}

export async function fetchServerFeatureFlags(
  env: AppEnvironment = getAppEnvironment()
): Promise<FeatureFlagsConfig> {
  if (env.apiProvider !== 'springboot') {
    return env.featureFlags;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const response = await fetch(`${env.springApiUrl.replace(/\/+$/, '')}/api/v1/features`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return env.featureFlags;
    const data = (await response.json()) as { anonymousQueueEnabled?: boolean };
    if (typeof data.anonymousQueueEnabled === 'boolean') {
      return { anonymousQueueEnabled: data.anonymousQueueEnabled };
    }
    return env.featureFlags;
  } catch {
    return env.featureFlags;
  }
}

function formatSupabaseHost(urlString: string | null): string {
  if (!urlString) return 'Supabase (Unconfigured)';
  try {
    return new URL(urlString).host;
  } catch {
    return 'Supabase';
  }
}

export async function checkSystemHealth(
  env: AppEnvironment = getAppEnvironment()
): Promise<SystemHealthReport> {
  const checkedAtIso = new Date().toISOString();

  if (env.apiProvider === 'mock') {
    return {
      provider: 'mock',
      status: 'READY',
      checkedAtIso,
      endpointLabel: 'Local Adapter (Browser)',
      persistenceMode: 'in-memory-local',
    };
  }

  if (env.apiProvider === 'firebase') {
    return {
      provider: 'firebase',
      status: env.firebaseProjectId ? 'READY' : 'CONFIG_REQUIRED',
      checkedAtIso,
      endpointLabel: env.firebaseProjectId
        ? `Firebase (${env.firebaseProjectId})`
        : 'Firebase (Unconfigured)',
      persistenceMode: 'cloud-firestore',
    };
  }

  if (env.apiProvider === 'supabase') {
    if (!env.supabaseConfigured || !supabase) {
      return {
        provider: 'supabase',
        status: 'CONFIG_REQUIRED',
        checkedAtIso,
        endpointLabel: 'Supabase (Unconfigured)',
        persistenceMode: 'supabase-postgres',
      };
    }

    try {
      const { error } = await supabase.auth.getSession();
      return {
        provider: 'supabase',
        status: error ? 'CONFIG_REQUIRED' : 'READY',
        checkedAtIso,
        endpointLabel: formatSupabaseHost(env.supabaseUrl),
        persistenceMode: 'supabase-postgres',
      };
    } catch {
      return {
        provider: 'supabase',
        status: 'CONFIG_REQUIRED',
        checkedAtIso,
        endpointLabel: formatSupabaseHost(env.supabaseUrl),
        persistenceMode: 'supabase-postgres',
      };
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const response = await fetch(`${env.springApiUrl}/actuator/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timer);

    return {
      provider: 'springboot',
      status: response.ok ? 'READY' : 'CONFIG_REQUIRED',
      checkedAtIso,
      endpointLabel: env.springApiUrl,
      persistenceMode: 'postgresql-redis',
    };
  } catch {
    return {
      provider: 'springboot',
      status: 'CONFIG_REQUIRED',
      checkedAtIso,
      endpointLabel: env.springApiUrl,
      persistenceMode: 'postgresql-redis',
    };
  }
}
