-- UNKNOWN Phase 2 PostgreSQL Schema (Flyway V2)
-- Adds anonymous_messages table, reported/locked_for_review retention fields,
-- ADMIN role support, and DELETE_CHAT_PERMANENTLY moderation action.

-- 1. Expand users.role to support ADMIN alongside MODERATOR and USER
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users
    ADD CONSTRAINT users_role_check CHECK (role IN ('USER', 'MODERATOR', 'ADMIN'));

-- 2. Ephemeral Anonymous Chat Messages (wiped immediately on non-match unless reported)
CREATE TABLE IF NOT EXISTS anonymous_messages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id        UUID NOT NULL REFERENCES anonymous_sessions(id) ON DELETE CASCADE,
    sender_user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    sender_alias      VARCHAR(32) NOT NULL,
    client_message_id VARCHAR(64),
    body              VARCHAR(1000) NOT NULL CHECK (char_length(body) >= 1 AND char_length(body) <= 1000),
    sent_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (session_id, client_message_id)
);

CREATE INDEX IF NOT EXISTS idx_anonymous_messages_session_sent
    ON anonymous_messages (session_id, sent_at ASC);

-- 3. Add retention & report-lock status fields to anonymous_sessions
ALTER TABLE anonymous_sessions DROP CONSTRAINT IF EXISTS anonymous_sessions_status_check;
ALTER TABLE anonymous_sessions
    ADD CONSTRAINT anonymous_sessions_status_check
        CHECK (status IN ('ACTIVE', 'REVEALED', 'ENDED', 'REPORTED', 'EXPIRED'));

ALTER TABLE anonymous_sessions
    ADD COLUMN IF NOT EXISTS locked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS matched BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS reported_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reporter_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS report_id UUID;

CREATE INDEX IF NOT EXISTS idx_anon_sessions_review_lock
    ON anonymous_sessions (status, locked_for_review);

-- 4. Update reports, moderation_actions, and audit_events for full reported logs & admin tracking
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_reason_check;
ALTER TABLE reports
    ADD CONSTRAINT reports_reason_check CHECK (reason IN (
        'UNSPECIFIED', 'HARASSMENT', 'THREATS_VIOLENCE', 'SEXUAL_HARASSMENT',
        'NON_CONSENSUAL_CONTENT', 'UNDERAGE_SUSPICION',
        'SCAM_FRAUD', 'IMPERSONATION_OR_FAKE', 'SPAM', 'OTHER'
    ));

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_resolution_action_check;
ALTER TABLE reports
    ADD CONSTRAINT reports_resolution_action_check CHECK (resolution_action IN (
        'DELETE_CHAT_PERMANENTLY', 'DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT'
    ));

ALTER TABLE reports
    ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES anonymous_sessions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reporter_profile_id UUID,
    ADD COLUMN IF NOT EXISTS locked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS session_matched BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS retained_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS resolved_by_admin_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reports_session_lock
    ON reports (session_id, locked_for_review, status);

ALTER TABLE moderation_actions DROP CONSTRAINT IF EXISTS moderation_actions_action_type_check;
ALTER TABLE moderation_actions
    ADD CONSTRAINT moderation_actions_action_type_check CHECK (action_type IN (
        'DELETE_CHAT_PERMANENTLY', 'DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT'
    ));

ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS audit_events_action_check;
ALTER TABLE audit_events
    ADD CONSTRAINT audit_events_action_check CHECK (action IN (
        'DELETE_CHAT_PERMANENTLY', 'DISMISS', 'WARN_USER', 'HIDE_PHOTO', 'SUSPEND_ACCOUNT'
    ));
