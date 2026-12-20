import { getAppEnvironment } from '../../config/env';
import {
  DomainError,
  DomainErrorCode,
  PrivateIdentityDTO,
} from '../../domain';
import { UnsubscribeFn } from '../contracts';

export interface SpringBootAuthTokenPayload {
  accessToken: string;
  refreshToken?: string | null;
  identity: PrivateIdentityDTO;
}

interface SpringBootErrorBody {
  code?: string;
  message?: string;
  field?: string;
  retryAfterSeconds?: number;
}

type IdentityListener = (identity: PrivateIdentityDTO | null) => void;

const KNOWN_ERROR_CODES = new Set<string>(Object.values(DomainErrorCode));

function toDomainErrorCode(raw?: string, httpStatus?: number): DomainErrorCode {
  if (raw && KNOWN_ERROR_CODES.has(raw)) {
    return raw as DomainErrorCode;
  }
  if (httpStatus === 401) return DomainErrorCode.UNAUTHENTICATED;
  if (httpStatus === 403) return DomainErrorCode.FORBIDDEN;
  if (httpStatus === 404) return DomainErrorCode.NOT_FOUND;
  if (httpStatus === 409) return DomainErrorCode.DUPLICATE_ACTION;
  if (httpStatus === 429) return DomainErrorCode.RATE_LIMITED;
  if (httpStatus && httpStatus >= 400 && httpStatus < 500) {
    return DomainErrorCode.VALIDATION_ERROR;
  }
  return DomainErrorCode.NETWORK_ERROR;
}

/**
 * In-memory HTTP + STOMP/WebSocket client for the Phase 2 Spring Boot backend.
 * Access and refresh tokens remain strictly in memory (never written to Web Storage).
 */
export class SpringBootClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private currentIdentity: PrivateIdentityDTO | null = null;
  private readonly identityListeners = new Set<IdentityListener>();
  private inFlightRefresh: Promise<boolean> | null = null;

  getBaseUrl(): string {
    return getAppEnvironment().springApiUrl.replace(/\/+$/, '');
  }

  getWebSocketUrl(): string {
    return `${this.getBaseUrl().replace(/^http/i, 'ws')}/ws`;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  getCurrentIdentitySnapshot(): PrivateIdentityDTO | null {
    return this.currentIdentity;
  }

  setSession(
    accessToken: string | null,
    refreshToken: string | null,
    identity: PrivateIdentityDTO | null
  ): void {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.setIdentity(identity);
  }

  setIdentity(identity: PrivateIdentityDTO | null): void {
    this.currentIdentity = identity;
    for (const listener of this.identityListeners) {
      listener(identity);
    }
  }

  clearSession(): void {
    this.accessToken = null;
    this.refreshToken = null;
    this.setIdentity(null);
  }

  onIdentityChanged(listener: IdentityListener): UnsubscribeFn {
    this.identityListeners.add(listener);
    return () => {
      this.identityListeners.delete(listener);
    };
  }

  async request<T>(
    path: string,
    options: RequestInit & { skipAuth?: boolean; retryOnUnauthorized?: boolean } = {}
  ): Promise<T> {
    const {
      skipAuth = false,
      retryOnUnauthorized = true,
      headers: customHeaders,
      ...fetchInit
    } = options;

    const headers = new Headers(customHeaders);
    if (!headers.has('Content-Type') && !(fetchInit.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (!skipAuth && this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    let response: Response;
    try {
      response = await fetch(`${this.getBaseUrl()}${path}`, {
        ...fetchInit,
        headers,
      });
    } catch (err) {
      throw new DomainError(
        DomainErrorCode.NETWORK_ERROR,
        'Unable to reach the Spring Boot server. Ensure it is running on VITE_SPRING_API_URL.',
        { cause: err }
      );
    }

    if (
      response.status === 401 &&
      !skipAuth &&
      retryOnUnauthorized &&
      this.refreshToken
    ) {
      const refreshed = await this.rotateRefreshToken();
      if (refreshed) {
        return this.request<T>(path, {
          ...options,
          retryOnUnauthorized: false,
        });
      }
    }

    if (!response.ok) {
      const errBody = await this.parseErrorBody(response);
      if (response.status === 401 && !skipAuth) {
        this.clearSession();
      }
      throw new DomainError(
        toDomainErrorCode(errBody?.code, response.status),
        errBody?.message || `Request failed (${response.status}).`,
        {
          field: errBody?.field,
          retryAfterSeconds: errBody?.retryAfterSeconds,
        }
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  /**
   * Subscribes to a Spring STOMP topic over native WebSocket frames without requiring external STOMP libraries.
   */
  subscribeStompTopic<T>(
    destination: string,
    onPayload: (payload: T) => void
  ): UnsubscribeFn {
    if (typeof WebSocket === 'undefined' || !this.accessToken) {
      return () => {};
    }

    const token = this.accessToken;
    const subId = `sub-${Math.random().toString(36).slice(2, 10)}`;
    let closed = false;
    let connected = false;
    let buffer = '';

    const socket = new WebSocket(this.getWebSocketUrl());

    const sendFrame = (
      command: string,
      frameHeaders: Record<string, string>,
      body = ''
    ) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const lines = [command];
      for (const [k, v] of Object.entries(frameHeaders)) {
        lines.push(`${k}:${v}`);
      }
      socket.send(`${lines.join('\n')}\n\n${body}\0`);
    };

    socket.onopen = () => {
      if (closed) {
        socket.close();
        return;
      }
      sendFrame('CONNECT', {
        'accept-version': '1.2',
        'heart-beat': '10000,10000',
        Authorization: `Bearer ${token}`,
      });
    };

    socket.onmessage = (event) => {
      if (closed || typeof event.data !== 'string') return;
      buffer += event.data;

      let nullIdx = buffer.indexOf('\0');
      while (nullIdx !== -1) {
        const rawFrame = buffer.slice(0, nullIdx);
        buffer = buffer.slice(nullIdx + 1);
        nullIdx = buffer.indexOf('\0');

        const trimmed = rawFrame.replace(/^\n+/, '');
        if (!trimmed) continue;

        const sepIdx = trimmed.indexOf('\n\n');
        const headerBlock = sepIdx === -1 ? trimmed : trimmed.slice(0, sepIdx);
        const body = sepIdx === -1 ? '' : trimmed.slice(sepIdx + 2);
        const command = headerBlock.split('\n')[0]?.trim();

        if (command === 'CONNECTED' && !connected) {
          connected = true;
          sendFrame('SUBSCRIBE', {
            id: subId,
            destination,
            ack: 'auto',
          });
        } else if (command === 'MESSAGE' && body) {
          try {
            onPayload(JSON.parse(body) as T);
          } catch {
            // Ignore malformed STOMP JSON payloads
          }
        }
      }
    };

    return () => {
      closed = true;
      if (socket.readyState === WebSocket.OPEN) {
        if (connected) {
          sendFrame('UNSUBSCRIBE', { id: subId });
          sendFrame('DISCONNECT', {});
        }
        socket.close();
      } else if (socket.readyState === WebSocket.CONNECTING) {
        socket.addEventListener(
          'open',
          () => {
            socket.close();
          },
          { once: true }
        );
      }
    };
  }

  private async rotateRefreshToken(): Promise<boolean> {
    if (this.inFlightRefresh) {
      return this.inFlightRefresh;
    }

    const tokenToRotate = this.refreshToken;
    if (!tokenToRotate) return false;

    this.inFlightRefresh = (async () => {
      try {
        const res = await fetch(`${this.getBaseUrl()}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokenToRotate }),
        });
        if (!res.ok) {
          this.clearSession();
          return false;
        }
        const data = (await res.json()) as SpringBootAuthTokenPayload;
        this.setSession(
          data.accessToken,
          data.refreshToken ?? null,
          data.identity
        );
        return true;
      } catch {
        return false;
      } finally {
        this.inFlightRefresh = null;
      }
    })();

    return this.inFlightRefresh;
  }

  private async parseErrorBody(
    response: Response
  ): Promise<SpringBootErrorBody | null> {
    try {
      const text = await response.text();
      if (!text) return null;
      return JSON.parse(text) as SpringBootErrorBody;
    } catch {
      return null;
    }
  }
}
