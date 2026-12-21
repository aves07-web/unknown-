-- Alap — Supabase PostgreSQL Schema & Row-Level Security
-- Run this script in the Supabase SQL Editor before enabling VITE_API_PROVIDER=supabase.

create extension if not exists "pgcrypto";

-- =============================================================================
-- 1. PROFILES
-- =============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  public_profile_id text unique not null,
  email text,
  phone text,
  date_of_birth text,
  role text not null default 'USER' check (role in ('USER', 'MODERATOR', 'ADMIN')),
  account_status text not null default 'PENDING_AGE_CONSENT' check (
    account_status in ('PENDING_AGE_CONSENT', 'ACTIVE', 'SUSPENDED', 'DELETION_REQUESTED')
  ),
  is_18_plus_verified boolean not null default false,
  onboarding_complete boolean not null default false,
  consents jsonb not null default '[]'::jsonb,
  consent_timestamps jsonb not null default '{}'::jsonb,
  privacy_settings jsonb not null default '{}'::jsonb,
  discovery_preferences jsonb not null default '{}'::jsonb,
  anonymous_preferences jsonb not null default '{}'::jsonb,
  blocked_profile_ids text[] not null default '{}',
  onboarding_draft jsonb,
  display_name text,
  age integer check (age is null or age >= 18),
  gender text check (gender is null or gender in ('WOMAN', 'MAN', 'NON_BINARY', 'CUSTOM')),
  gender_custom text,
  interested_in text check (interested_in is null or interested_in in ('WOMEN', 'MEN', 'EVERYONE')),
  intention text check (intention is null or intention in ('SERIOUS', 'CASUAL', 'NEW_FRIENDS', 'FIGURING_IT_OUT')),
  city text,
  location text,
  area text,
  bio text default '',
  interests text[] not null default '{}',
  prompts jsonb not null default '[]'::jsonb,
  languages text[] not null default '{en}',
  cover_photo_url text,
  avatar_url text,
  gallery_photos jsonb not null default '[]'::jsonb,
  moderation_warnings integer not null default 0,
  moderation_photos_hidden boolean not null default false,
  moderation_suspended boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_public_profile_id on public.profiles(public_profile_id);
create index if not exists idx_profiles_discovery_eligible on public.profiles(onboarding_complete, is_18_plus_verified, account_status, moderation_suspended);

create or replace function public.is_moderation_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role in ('ADMIN', 'MODERATOR')
  );
$$;

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_authenticated" on public.profiles;
create policy "profiles_select_authenticated"
  on public.profiles for select
  to authenticated
  using (
    auth.uid() = id
    or (onboarding_complete = true and account_status = 'ACTIVE' and moderation_suspended = false)
    or public.is_moderation_admin()
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own_or_moderator" on public.profiles;
create policy "profiles_update_own_or_moderator"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id or public.is_moderation_admin())
  with check (auth.uid() = id or public.is_moderation_admin());

-- =============================================================================
-- 2. SWIPES (LIKE / PASS)
-- =============================================================================
create table if not exists public.swipes (
  id uuid primary key default gen_random_uuid(),
  swiper_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('LIKE', 'PASS')),
  created_at timestamptz not null default now(),
  constraint swipes_unique_pair unique (swiper_id, target_id),
  constraint swipes_no_self check (swiper_id <> target_id)
);

create index if not exists idx_swipes_swiper_created on public.swipes(swiper_id, action, created_at desc);
create index if not exists idx_swipes_target_action on public.swipes(target_id, action);

alter table public.swipes enable row level security;

drop policy if exists "swipes_select_participants" on public.swipes;
create policy "swipes_select_participants"
  on public.swipes for select
  to authenticated
  using (auth.uid() = swiper_id or auth.uid() = target_id);

drop policy if exists "swipes_insert_own" on public.swipes;
create policy "swipes_insert_own"
  on public.swipes for insert
  to authenticated
  with check (auth.uid() = swiper_id);

drop policy if exists "swipes_update_own" on public.swipes;
create policy "swipes_update_own"
  on public.swipes for update
  to authenticated
  using (auth.uid() = swiper_id)
  with check (auth.uid() = swiper_id);

drop policy if exists "swipes_delete_own" on public.swipes;
create policy "swipes_delete_own"
  on public.swipes for delete
  to authenticated
  using (auth.uid() = swiper_id or auth.uid() = target_id);

-- =============================================================================
-- 3. MATCHES
-- =============================================================================
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  match_key text unique not null,
  user_a_id uuid not null references public.profiles(id) on delete cascade,
  user_b_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('DISCOVERY', 'ANONYMOUS_REVEAL')),
  shared_interests text[] not null default '{}',
  shared_city text,
  photo_visible_a boolean not null default true,
  photo_visible_b boolean not null default true,
  last_message_preview text,
  last_message_at timestamptz,
  matched_at timestamptz not null default now(),
  constraint matches_no_self check (user_a_id <> user_b_id)
);

create index if not exists idx_matches_user_a on public.matches(user_a_id);
create index if not exists idx_matches_user_b on public.matches(user_b_id);

alter table public.matches enable row level security;

drop policy if exists "matches_select_participants" on public.matches;
create policy "matches_select_participants"
  on public.matches for select
  to authenticated
  using (auth.uid() = user_a_id or auth.uid() = user_b_id);

drop policy if exists "matches_insert_participants" on public.matches;
create policy "matches_insert_participants"
  on public.matches for insert
  to authenticated
  with check (auth.uid() = user_a_id or auth.uid() = user_b_id);

drop policy if exists "matches_update_participants" on public.matches;
create policy "matches_update_participants"
  on public.matches for update
  to authenticated
  using (auth.uid() = user_a_id or auth.uid() = user_b_id)
  with check (auth.uid() = user_a_id or auth.uid() = user_b_id);

drop policy if exists "matches_delete_participants" on public.matches;
create policy "matches_delete_participants"
  on public.matches for delete
  to authenticated
  using (auth.uid() = user_a_id or auth.uid() = user_b_id);

-- =============================================================================
-- 4. ANONYMOUS SESSIONS (QUEUE + ACTIVE CHATS + REVEALS + REPORT LOCKS)
-- =============================================================================
create table if not exists public.anonymous_sessions (
  id uuid primary key default gen_random_uuid(),
  participant_a_id uuid not null references public.profiles(id) on delete cascade,
  participant_b_id uuid references public.profiles(id) on delete set null,
  status text not null default 'QUEUED' check (
    status in ('QUEUED', 'CANCELLED', 'EXPIRED', 'ACTIVE', 'REVEALED', 'ENDED', 'REPORTED')
  ),
  queue_preferences jsonb not null default '{}'::jsonb,
  queued_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 minutes'),
  started_at timestamptz,
  ended_at timestamptz,
  reported_at timestamptz,
  reported_by_id uuid references public.profiles(id) on delete set null,
  report_reason text,
  report_details text,
  locked_for_review boolean not null default false,
  matched boolean not null default false,
  shared_interests text[] not null default '{}',
  reveal_requested_by_a boolean not null default false,
  reveal_requested_by_b boolean not null default false,
  reveal_declined_by text,
  revealed_match_id text
);

create index if not exists idx_anon_sessions_status_queued on public.anonymous_sessions(status, queued_at) where participant_b_id is null;
create index if not exists idx_anon_sessions_participants on public.anonymous_sessions(participant_a_id, participant_b_id, status);

alter table public.anonymous_sessions enable row level security;

drop policy if exists "anon_sessions_select" on public.anonymous_sessions;
create policy "anon_sessions_select"
  on public.anonymous_sessions for select
  to authenticated
  using (
    auth.uid() = participant_a_id
    or auth.uid() = participant_b_id
    or (status = 'QUEUED' and participant_b_id is null)
    or public.is_moderation_admin()
  );

drop policy if exists "anon_sessions_insert" on public.anonymous_sessions;
create policy "anon_sessions_insert"
  on public.anonymous_sessions for insert
  to authenticated
  with check (auth.uid() = participant_a_id);

drop policy if exists "anon_sessions_update" on public.anonymous_sessions;
create policy "anon_sessions_update"
  on public.anonymous_sessions for update
  to authenticated
  using (
    auth.uid() = participant_a_id
    or auth.uid() = participant_b_id
    or (status = 'QUEUED' and participant_b_id is null)
    or public.is_moderation_admin()
  )
  with check (
    auth.uid() = participant_a_id
    or auth.uid() = participant_b_id
    or public.is_moderation_admin()
  );

-- =============================================================================
-- 5. MESSAGES (MATCH CHAT + TEXT-ONLY ANONYMOUS SESSION CHAT)
-- =============================================================================
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('MATCH', 'ANONYMOUS_SESSION')),
  match_id text references public.matches(match_key) on delete cascade,
  session_id uuid references public.anonymous_sessions(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_alias text,
  client_message_id text,
  body text not null check (char_length(body) between 1 and 1500),
  sent_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists idx_messages_match_sent on public.messages(match_id, sent_at desc) where scope = 'MATCH';
create index if not exists idx_messages_session_sent on public.messages(session_id, sent_at asc) where scope = 'ANONYMOUS_SESSION';

alter table public.messages enable row level security;

drop policy if exists "messages_select" on public.messages;
create policy "messages_select"
  on public.messages for select
  to authenticated
  using (
    (
      scope = 'MATCH'
      and exists (
        select 1 from public.matches m
        where m.match_key = messages.match_id
          and (m.user_a_id = auth.uid() or m.user_b_id = auth.uid())
      )
    )
    or (
      scope = 'ANONYMOUS_SESSION'
      and exists (
        select 1 from public.anonymous_sessions s
        where s.id = messages.session_id
          and (
            s.participant_a_id = auth.uid()
            or s.participant_b_id = auth.uid()
            or public.is_moderation_admin()
          )
      )
    )
  );

drop policy if exists "messages_insert" on public.messages;
create policy "messages_insert"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid() = sender_id
    and (
      (
        scope = 'MATCH'
        and exists (
          select 1 from public.matches m
          where m.match_key = messages.match_id
            and (m.user_a_id = auth.uid() or m.user_b_id = auth.uid())
        )
      )
      or (
        scope = 'ANONYMOUS_SESSION'
        and exists (
          select 1 from public.anonymous_sessions s
          where s.id = messages.session_id
            and s.status = 'ACTIVE'
            and s.locked_for_review = false
            and (s.participant_a_id = auth.uid() or s.participant_b_id = auth.uid())
        )
      )
    )
  );

drop policy if exists "messages_update_read" on public.messages;
create policy "messages_update_read"
  on public.messages for update
  to authenticated
  using (
    scope = 'MATCH'
    and exists (
      select 1 from public.matches m
      where m.match_key = messages.match_id
        and (m.user_a_id = auth.uid() or m.user_b_id = auth.uid())
    )
  );

drop policy if exists "messages_delete_anon" on public.messages;
create policy "messages_delete_anon"
  on public.messages for delete
  to authenticated
  using (
    scope = 'ANONYMOUS_SESSION'
    and exists (
      select 1 from public.anonymous_sessions s
      where s.id = messages.session_id
        and (
          (
            (s.participant_a_id = auth.uid() or s.participant_b_id = auth.uid())
            and s.locked_for_review = false
          )
          or public.is_moderation_admin()
        )
    )
  );

-- =============================================================================
-- 6. SAFETY REPORTS & MODERATION AUDIT EVENTS
-- =============================================================================
create table if not exists public.safety_reports (
  id text primary key,
  target_type text not null check (target_type in ('PROFILE', 'MATCH', 'ANONYMOUS_SESSION', 'MESSAGE')),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.anonymous_sessions(id) on delete set null,
  session_status text,
  locked_for_review boolean not null default false,
  session_matched boolean not null default false,
  target_user_id uuid references public.profiles(id) on delete set null,
  target_profile_id text not null,
  target_label text not null,
  reason text not null,
  details text not null default '',
  status text not null default 'OPEN' check (status in ('OPEN', 'RESOLVED')),
  submitted_at timestamptz not null default now(),
  evidence jsonb not null default '{}'::jsonb,
  resolution_action text,
  resolved_by_admin_id uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz
);

alter table public.safety_reports enable row level security;

drop policy if exists "safety_reports_insert_own" on public.safety_reports;
create policy "safety_reports_insert_own"
  on public.safety_reports for insert
  to authenticated
  with check (auth.uid() = reporter_id);

drop policy if exists "safety_reports_admin_select" on public.safety_reports;
create policy "safety_reports_admin_select"
  on public.safety_reports for select
  to authenticated
  using (auth.uid() = reporter_id or public.is_moderation_admin());

drop policy if exists "safety_reports_admin_update" on public.safety_reports;
create policy "safety_reports_admin_update"
  on public.safety_reports for update
  to authenticated
  using (public.is_moderation_admin());

create table if not exists public.moderation_audit_events (
  id text primary key,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  target_id text not null,
  report_id text not null references public.safety_reports(id) on delete cascade,
  action text not null,
  reason text not null,
  created_at timestamptz not null default now()
);

alter table public.moderation_audit_events enable row level security;

drop policy if exists "audit_events_admin_only" on public.moderation_audit_events;
create policy "audit_events_admin_only"
  on public.moderation_audit_events for all
  to authenticated
  using (public.is_moderation_admin())
  with check (public.is_moderation_admin());

-- =============================================================================
-- 7. BILLING ENTITLEMENTS, PUSH DEVICES & VOICE CALLS
-- =============================================================================
create table if not exists public.billing_entitlements (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tier text not null default 'FREE' check (tier in ('FREE', 'PREMIUM')),
  status text not null default 'EXPIRED',
  provider text not null default 'NONE',
  product_id text,
  valid_until timestamptz,
  grace_until timestamptz,
  auto_renewing boolean not null default false,
  last_verified_at timestamptz,
  is_sandbox boolean not null default false,
  idempotency_key text,
  updated_at timestamptz not null default now()
);

alter table public.billing_entitlements enable row level security;

drop policy if exists "billing_select_own" on public.billing_entitlements;
create policy "billing_select_own"
  on public.billing_entitlements for select
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.push_devices (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null,
  token_hash text not null,
  registered_at timestamptz not null default now(),
  active boolean not null default true
);

alter table public.push_devices enable row level security;

drop policy if exists "push_devices_own" on public.push_devices;
create policy "push_devices_own"
  on public.push_devices for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.voice_calls (
  id text primary key,
  scope text not null check (scope in ('MATCH', 'ANONYMOUS_SESSION')),
  target_id text not null,
  caller_id uuid not null references public.profiles(id) on delete cascade,
  callee_id uuid not null references public.profiles(id) on delete cascade,
  peer_label_caller text not null,
  peer_label_callee text not null,
  status text not null,
  ended_reason text,
  ice_servers jsonb not null default '[]'::jsonb,
  max_duration_seconds integer not null default 300,
  started_at timestamptz not null default now(),
  connected_at timestamptz,
  ended_at timestamptz,
  signals jsonb not null default '[]'::jsonb
);

alter table public.voice_calls enable row level security;

drop policy if exists "voice_calls_participants" on public.voice_calls;
create policy "voice_calls_participants"
  on public.voice_calls for all
  to authenticated
  using (auth.uid() = caller_id or auth.uid() = callee_id)
  with check (auth.uid() = caller_id or auth.uid() = callee_id);

-- =============================================================================
-- 8. REALTIME PUBLICATION
-- =============================================================================
alter publication supabase_realtime add table public.matches;
alter publication supabase_realtime add table public.anonymous_sessions;
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.voice_calls;
