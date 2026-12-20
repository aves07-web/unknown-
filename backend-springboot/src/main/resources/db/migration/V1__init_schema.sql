-- UNKNOWN Phase 2 PostgreSQL Schema (Flyway V1)
-- Enforces strict separation between PRIVATE_IDENTITY, PUBLIC_PROFILE,
-- EPHEMERAL_ANONYMOUS_SESSION, MODERATION_EVIDENCE, and BILLING_ENTITLEMENTS.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Core Account Principal
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role          VARCHAR(24) NOT NULL DEFAULT 'USER'
                  CHECK (role IN ('USER', 'MODERATOR')),
    status        VARCHAR(32) NOT NULL DEFAULT 'PENDING_AGE_CONSENT'
                  CHECK (status IN ('PENDING_AGE_CONSENT', 'ACTIVE', 'SUSPENDED', 'DELETION_REQUESTED')),
    session_epoch INTEGER NOT NULL DEFAULT 1 CHECK (session_epoch >= 1),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_status ON users (status);

-- 2. Private Identity (Strictly isolated from public reads)
CREATE TABLE private_identities (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    email               VARCHAR(254) UNIQUE,
    phone               VARCHAR(32) UNIQUE,
    password_hash       TEXT,
    google_sub          VARCHAR(128) UNIQUE,
    date_of_birth       DATE,
    is_18_plus_verified BOOLEAN NOT NULL DEFAULT FALSE,
    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
    age_assurance_tier  VARCHAR(40) NOT NULL DEFAULT 'SELF_DECLARED_DOB'
                        CHECK (age_assurance_tier IN ('SELF_DECLARED_DOB', 'PLAY_AGE_SIGNALS', 'APP_STORE_AGE_RANGE')),
    consent_version     VARCHAR(32),
    consent_timestamps  JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_private_identities_email ON private_identities (LOWER(email));

-- 3. Pseudonymous Public Profile (Separate UUID from users.id)
CREATE TABLE profiles (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    display_name        VARCHAR(40) NOT NULL,
    age                 INTEGER NOT NULL CHECK (age >= 18 AND age <= 120),
    gender              VARCHAR(24) NOT NULL CHECK (gender IN ('WOMAN', 'MAN', 'NON_BINARY')),
    interested_in       VARCHAR(24) NOT NULL CHECK (interested_in IN ('WOMEN', 'MEN', 'EVERYONE')),
    city                VARCHAR(40) NOT NULL,
    area                VARCHAR(60),
    bio                 VARCHAR(300) NOT NULL DEFAULT '',
    prompts             JSONB NOT NULL DEFAULT '[]'::jsonb,
    languages           JSONB NOT NULL DEFAULT '["en"]'::jsonb,
    visibility_settings JSONB NOT NULL DEFAULT '{"discoveryVisible":true,"photoVisibility":"PUBLIC","anonymousQueueEnabled":true,"showCityArea":true,"readReceiptsEnabled":true,"preferredLocale":"en"}'::jsonb,
    photos_hidden       BOOLEAN NOT NULL DEFAULT FALSE,
    warnings_count      INTEGER NOT NULL DEFAULT 0 CHECK (warnings_count >= 0),
    last_active_bucket  VARCHAR(24) NOT NULL DEFAULT 'RECENT'
                        CHECK (last_active_bucket IN ('RECENT', 'TODAY', 'THIS_WEEK', 'AWAY')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_profiles_discovery_filter ON profiles (city, gender, age, last_active_bucket);

-- 4. User Discovery & Anonymous Queue Preferences
CREATE TABLE user_preferences (
    user_id                 UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    min_age                 INTEGER NOT NULL DEFAULT 18 CHECK (min_age >= 18 AND min_age <= 99),
    max_age                 INTEGER NOT NULL DEFAULT 45 CHECK (max_age >= min_age AND max_age <= 99),
    interested_in           VARCHAR(24) NOT NULL DEFAULT 'EVERYONE'
                            CHECK (interested_in IN ('WOMEN', 'MEN', 'EVERYONE')),
    cities                  JSONB NOT NULL DEFAULT '["Dhaka"]'::jsonb,
    anonymous_queue_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    anon_min_age            INTEGER NOT NULL DEFAULT 18 CHECK (anon_min_age >= 18 AND anon_min_age <= 99),
    anon_max_age            INTEGER NOT NULL DEFAULT 45 CHECK (anon_max_age >= anon_min_age AND anon_max_age <= 99),
    anon_interested_in      VARCHAR(24) NOT NULL DEFAULT 'EVERYONE'
                            CHECK (anon_interested_in IN ('WOMEN', 'MEN', 'EVERYONE')),
    anon_language           VARCHAR(16) NOT NULL DEFAULT 'both'
                            CHECK (anon_language IN ('en', 'bn', 'both')),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Profile Photos (EXIF-stripped client-compressed keys)
CREATE TABLE user_photos (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id        UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    storage_key       VARCHAR(255) NOT NULL,
    public_url        TEXT NOT NULL,
    order_index       INTEGER NOT NULL CHECK (order_index >= 0 AND order_index < 6),
    moderation_status VARCHAR(24) NOT NULL DEFAULT 'APPROVED'
                      CHECK (moderation_status IN ('PENDING_REVIEW', 'APPROVED', 'REJECTED')),
    rejection_reason  VARCHAR(255),
    uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (profile_id, order_index)
);

CREATE INDEX idx_user_photos_profile ON user_photos (profile_id, order_index);

-- 6. Selectable Profile Interests
CREATE TABLE interests (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    tag        VARCHAR(40) NOT NULL,
    UNIQUE (profile_id, tag)
);

CREATE INDEX idx_interests_tag ON interests (tag);

-- 7. Active Device Sessions
CREATE TABLE device_sessions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_label   VARCHAR(120) NOT NULL,
    platform       VARCHAR(16) NOT NULL CHECK (platform IN ('WEB', 'ANDROID', 'IOS')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at     TIMESTAMPTZ
);

CREATE INDEX idx_device_sessions_user ON device_sessions (user_id, revoked_at);

-- 8. Rotating Hashed Refresh Tokens (SHA-256 hex digest only)
CREATE TABLE refresh_tokens (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_session_id UUID NOT NULL REFERENCES device_sessions(id) ON DELETE CASCADE,
    family_id         UUID NOT NULL,
    token_hash        CHAR(64) NOT NULL UNIQUE,
    expires_at        TIMESTAMPTZ NOT NULL,
    rotated_at        TIMESTAMPTZ,
    revoked_at        TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id, revoked_at);
CREATE INDEX idx_refresh_tokens_family ON refresh_tokens (family_id);

-- 9. Bidirectional Blocks (Always Free)
CREATE TABLE blocks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    blocker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_label   VARCHAR(80) NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (blocker_user_id <> blocked_user_id),
    UNIQUE (blocker_user_id, blocked_user_id)
);

CREATE INDEX idx_blocks_blocker ON blocks (blocker_user_id);
CREATE INDEX idx_blocks_blocked ON blocks (blocked_user_id);

-- 10. Discovery Likes & Passes
CREATE TABLE likes (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_profile_id  UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    target_profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    action_type       VARCHAR(12) NOT NULL DEFAULT 'LIKE' CHECK (action_type IN ('LIKE', 'PASS')),
    pair_key          VARCHAR(100) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (actor_profile_id <> target_profile_id),
    UNIQUE (actor_profile_id, target_profile_id)
);

CREATE INDEX idx_likes_target ON likes (target_profile_id, action_type);
CREATE INDEX idx_likes_pair ON likes (pair_key);

-- 11. Mutual Matches (Deterministic sorted pair_key)
CREATE TABLE matches (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pair_key             VARCHAR(100) NOT NULL UNIQUE,
    profile_a_id         UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    profile_b_id         UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    source               VARCHAR(24) NOT NULL CHECK (source IN ('DISCOVERY', 'ANONYMOUS_REVEAL')),
    status               VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'UNMATCHED', 'BLOCKED')),
    matched_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    unmatched_at         TIMESTAMPTZ,
    last_message_preview VARCHAR(140),
    last_message_at      TIMESTAMPTZ,
    last_read_a_at       TIMESTAMPTZ,
    last_read_b_at       TIMESTAMPTZ,
    CHECK (profile_a_id <> profile_b_id)
);

CREATE INDEX idx_matches_profile_a ON matches (profile_a_id, status, last_message_at DESC);
CREATE INDEX idx_matches_profile_b ON matches (profile_b_id, status, last_message_at DESC);

-- 12. Match Messages (TLS in transit, ACL-protected at rest)
CREATE TABLE messages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id          UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    sender_profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    client_message_id VARCHAR(64),
    body              VARCHAR(1000) NOT NULL CHECK (char_length(body) >= 1 AND char_length(body) <= 1000),
    sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at           TIMESTAMPTZ,
    UNIQUE (match_id, client_message_id)
);

CREATE INDEX idx_messages_match_sent ON messages (match_id, sent_at DESC);

-- 13. Ephemeral 15-Minute Anonymous Sessions & Two-Consent Mutual Reveal
CREATE TABLE anonymous_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_a_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    alias_a           VARCHAR(32) NOT NULL DEFAULT 'Participant A',
    alias_b           VARCHAR(32) NOT NULL DEFAULT 'Participant B',
    status            VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                      CHECK (status IN ('ACTIVE', 'REVEALED', 'ENDED', 'EXPIRED')),
    reveal_a          BOOLEAN,
    reveal_b          BOOLEAN,
    reveal_state      VARCHAR(24) NOT NULL DEFAULT 'NONE'
                      CHECK (reveal_state IN ('NONE', 'SELF_REQUESTED', 'PEER_REQUESTED', 'MUTUAL_ACCEPTED', 'DECLINED', 'EXPIRED')),
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at        TIMESTAMPTZ NOT NULL,
    ended_at          TIMESTAMPTZ,
    revealed_match_id UUID REFERENCES matches(id) ON DELETE SET NULL,
    CHECK (user_a_id <> user_b_id),
    CHECK (expires_at > started_at)
);

CREATE INDEX idx_anon_sessions_users ON anonymous_sessions (user_a_id, user_b_id, status);
CREATE INDEX idx_anon_sessions_expiry ON anonymous_sessions (status, expires_at);

-- 14. WebRTC Voice Call Metadata (Zero Call Recording)
CREATE TABLE voice_calls (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope                VARCHAR(24) NOT NULL CHECK (scope IN ('MATCH', 'ANONYMOUS_SESSION')),
    target_id            UUID NOT NULL,
    caller_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    callee_user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status               VARCHAR(24) NOT NULL DEFAULT 'RINGING'
                         CHECK (status IN ('RINGING', 'CONNECTING', 'CONNECTED', 'ENDED', 'REJECTED', 'QUOTA_EXCEEDED')),
    ended_reason         VARCHAR(20) CHECK (ended_reason IN ('HANGUP', 'REJECTED', 'TIMEOUT', 'BLOCKED', 'FAILED')),
    max_duration_seconds INTEGER NOT NULL CHECK (max_duration_seconds > 0),
    started_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    connected_at         TIMESTAMPTZ,
    ended_at             TIMESTAMPTZ,
    CHECK (caller_user_id <> callee_user_id)
);

CREATE INDEX idx_voice_calls_caller_day ON voice_calls (caller_user_id, started_at DESC);
CREATE INDEX idx_voice_calls_callee_status ON voice_calls (callee_user_id, status);

-- 15. Safety Reports & Bounded Retention-Limited Evidence
CREATE TABLE reports (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type          VARCHAR(24) NOT NULL CHECK (target_type IN ('PROFILE', 'MATCH', 'ANONYMOUS_SESSION', 'MESSAGE')),
    target_id            UUID NOT NULL,
    target_profile_id    UUID REFERENCES profiles(id) ON DELETE SET NULL,
    target_user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
    target_label         VARCHAR(80) NOT NULL,
    reason               VARCHAR(32) NOT NULL CHECK (reason IN (
                             'HARASSMENT', 'THREATS_VIOLENCE', 'SEXUAL_HARASSMENT',
                             'NON_CONSENSUAL_CONTENT', 'UNDERAGE_SUSPICION',
                             'SCAM_FRAUD', 'IMPERSONATION_OR_FAKE', 'SPAM', 'OTHER'
                         )),
    details              VARCHAR(1000) NOT NULL DEFAULT '',
    status               VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
    bounded_evidence     JSONB NOT NULL DEFAULT '[]'::jsonb,
    retention_days       INTEGER NOT NULL DEFAULT 30 CHECK (retention_days > 0 AND retention_days <= 90),
    retention_expires_at TIMESTAMPTZ NOT NULL,
    resolution_action    VARCHAR(24) CHECK (resolution_action IN ('DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT')),
    resolved_at          TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_reports_status_created ON reports (status, created_at DESC);

-- 16. Moderator Actions
CREATE TABLE moderation_actions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_id         UUID NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    moderator_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    target_profile_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    action_type       VARCHAR(24) NOT NULL CHECK (action_type IN ('DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT')),
    reason            VARCHAR(500) NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_moderation_actions_report ON moderation_actions (report_id, created_at DESC);

-- 17. Immutable Security & Moderation Audit Ledger
CREATE TABLE audit_events (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID NOT NULL,
    target_id     UUID NOT NULL,
    report_id     UUID NOT NULL,
    action        VARCHAR(24) NOT NULL CHECK (action IN ('DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT')),
    reason        VARCHAR(500) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_events_created ON audit_events (created_at DESC);

-- 18. Server-Authoritative Subscription Entitlements
CREATE TABLE subscription_entitlements (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    tier        VARCHAR(16) NOT NULL DEFAULT 'FREE' CHECK (tier IN ('FREE', 'PREMIUM')),
    status      VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'GRACE', 'EXPIRED')),
    provider    VARCHAR(24) NOT NULL DEFAULT 'NONE' CHECK (provider IN ('NONE', 'GOOGLE_PLAY', 'APP_STORE', 'WEB_BILLING')),
    valid_until TIMESTAMPTZ,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
