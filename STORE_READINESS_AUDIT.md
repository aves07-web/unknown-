# UNKNOWN — Stage 12 Store Release Readiness, Privacy Audit & Launch Runbook

> **Important Scope Disclaimer:** This engineering readiness package documents technical controls, submission metadata, and operational procedures verified in the codebase. It does **not** constitute legal advice, regulatory certification, or a guarantee of Google Play or Apple App Store approval. Exact items requiring founder and legal counsel sign-off before production release are itemized in Section 4.

---

## 1. Security & Privacy Audit (OWASP API Top 10 & MASVS)

| Control Area | Verification Status | Implementation & Verification Notes |
|---|---|---|
| **Broken Object Level Authorization (IDOR)** | Verified | Backend `ProfileService` derives user identity solely from `AuthenticatedPrincipal.userId()`. Ownership checks verify `profileId` ownership on photo refresh/delete (`findByIdAndProfileId`). Client adapters never pass trusted `uid`/`isPremium` flags; mock adapters filter matches/sessions/blocks against the signed-in session context. **Note for Phase 2 completion:** Ensure all upcoming Spring Boot controllers (Match, Session, Chat, Voice, Safety) reuse this same principal-scoped ownership pattern. |
| **Authentication & Session Management** | Verified | Spring Security uses Argon2id (`Argon2PasswordEncoder.defaultsForSpringSecurity_v5_8()`), stateless 15-minute HMAC-SHA256 JWTs validated against `users.status` and `session_epoch`, rotating SHA-256 hashed `refresh_tokens`, and in-memory JS token storage (`SpringBootClient`). |
| **Firestore & Spring Security Rules** | Verified (Code & Config) | `SecurityConfig.java` enforces `SessionCreationPolicy.STATELESS`, permits only `/actuator/health`, `/api/v1/features`, and `/api/v1/auth/{signup,signin,google,refresh}`, restricts `/api/v1/moderation/**` to `ROLE_MODERATOR`, and enables `X-Content-Type-Options: nosniff` + `X-Frame-Options: DENY`. Typed Firebase adapter contracts isolate privileged mutations (billing verification, moderation, queue pairing) behind Cloud Functions bridges. *(When provisioning Firebase in production, generate and deploy explicit `firestore.rules` denying direct writes to `entitlements`, `audit_events`, and `private_identities`.)* |
| **EXIF / Metadata Stripping** | Verified (Client + Server) | Client `processProfilePhotoForUpload` (`src/features/profile/photoPipeline.ts`) redraws every uploaded image onto HTML Canvas (`<= 1080px`, WebP/JPEG `<= 250 KB`), stripping EXIF/GPS tags. Server `ProfileService.uploadPhoto` validates JPEG/WebP binary magic headers, enforces `<= 2048px` bounds, and re-encodes JPEGs via `ImageIO` (`TYPE_INT_RGB`) to strip residual EXIF/APPn segments. |
| **Input Sanitization & Safe Rendering** | Verified | `src/domain/validation.ts` enforces age (`>= 18`), pseudonym/bio length, email/phone/URL rejection on public bios/names, chat length (`<= 1000`), and `isSafeImageSrc` scheme allowlisting (`https:`, localhost, `blob:`, raster base64 only). Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or SQL string concatenation occurrences found. |
| **Rate Limits & Abuse Throttling** | Verified | `RateLimitFilter` + Bucket4j (`RateLimitService`) enforce distributed per-user / per-IP limits on auth (`20/min`), chat (`30/min`), and general API (`120/min`) returning `429` + `Retry-After`. |
| **Secrets & Dependency Supply Chain** | Verified | Zero hardcoded API keys, JWT secrets, or TURN secrets in repository files. `bun audit` checked 257 packages with 0 known vulnerabilities. |
| **WebRTC Audio Privacy (MASVS-NETWORK / PRIVACY)** | Verified | Peer audio uses ephemeral STUN (`stun:stun.l.google.com:19302`) and time-bounded TURN relay interfaces; phone numbers are never collected for P2P calls and zero call audio is recorded. |
| **Push Notification Lock-Screen Privacy** | Verified | `pushService.ts` produces strictly generic lock-screen strings (`"New match on UNKNOWN"`, `"New message"`, `"Anonymous match ready"`) containing zero sender names, message text, or location details (`containsPii: false`). |

---

## 2. Google Play Console & Apple App Store Submission Package

### A. Store Risk Review & Server Feature Flag Kill-Switch

- **High-Risk Review Category:** Dating apps combining an **anonymous 1-on-1 chat queue** trigger heightened human review under both Apple App Store Guideline **1.2 (User Generated Content)** / **4.3(b) (Dating Apps)** and Google Play **UGC, Dating, and Child Safety Standards** policies. Reviewers frequently reject or delay anonymous chat flows if onboarding moderation visibility or safety friction is ambiguous.
- **Server-Controlled Feature Flag Implemented:**
  - **Spring Boot Backend:** `unknown.features.anonymous-queue-enabled` (env `FEATURE_ANONYMOUS_QUEUE_ENABLED`, default `true`) exposed via `GET /api/v1/features`.
  - **Frontend Shell:** `App.tsx` reads `fetchServerFeatureFlags()` (and `VITE_FEATURE_ANONYMOUS_QUEUE_ENABLED` fallback). Setting the server environment variable to `false` hides the Anonymous tab in `BottomNav` and blocks `enterQueue` cleanly without requiring a new binary release.

### B. Google Play Data Safety & Apple App Privacy Nutrition Label Inventory

| Data Category | Collected? | Purpose in App | Linked to Identity? | Shared With Third Parties? | Retention / Deletion |
|---|---|---|---|---|---|
| **Email Address / Google Sign-In ID** | Yes | Authentication, account recovery, abuse prevention | Yes (`private_identities`) | No (Auth provider verification only) | Deleted immediately upon self-service deletion |
| **Date of Birth** | Yes | Server-side 18+ eligibility gate | Yes (`private_identities`, never exposed publicly) | No | Deleted immediately upon self-service deletion |
| **Pseudonymous Profile (Name, Age Bucket, City, Bio, Interests)** | Yes | Discovery & matched profiles | Public profile UUID isolated from private UID | Shown only to matched/discovery app users | Deleted immediately upon self-service deletion |
| **User Photos (EXIF-stripped JPEG/WebP)** | Yes (Optional) | Profile display & photo moderation | Linked to public profile UUID | Shown per user visibility setting (`PUBLIC` / `MATCHED_ONLY`) | Deleted immediately upon self-service deletion |
| **Messages (Match & 15-min Ephemeral Anonymous)** | Yes | Real-time 1-on-1 messaging & safety snippet capture if reported | Match / session scoped | No | Ephemeral anonymous messages expire; reported snippets bounded (5 messages, 30-day expiry) |
| **Device Push Token & Session Metadata** | Yes | Generic lock-screen notifications & multi-device session revocation | Yes (`device_sessions`, `push_devices`) | FCM / APNs transport only (no PII in payload) | Revoked immediately on sign-out or account deletion |
| **Purchase Tokens / Store Receipts** | Yes (If subscribing) | Server-side Google Play / App Store entitlement verification | Yes (`subscription_entitlements`) | Verified against Google Play / Apple Store APIs | Entitlement ledger cleaned per policy; store billing records governed by store tax rules |
| **Exact GPS Location / Contacts / Call Audio** | **No** | Never requested (`ACCESS_FINE_LOCATION`, `READ_CONTACTS`, call recording absent) | N/A | N/A | N/A |

### C. Required Declarations & Policy URL Checklist

1. **Age Rating (18+ Mature):**
   - Google Play IARC questionnaire: Declare **Dating / Social Interaction** + **User-Generated Content**, targeting **18+ only** (minimum age gate enforced in onboarding + database constraint `age >= 18`).
   - Apple App Store: Select **17+ (Frequent/Intense Mature or Suggestive Themes / Unfiltered Internet-Style UGC Dating)** and enable Apple's age-assurance declaration fields.
2. **UGC Moderation & Blocking Disclosures (Mandatory):**
   - Every profile card, match conversation, anonymous session, and active audio call includes one-tap **Block** (immediate bidirectional removal + messaging/call lock) and **Report** (structured safety categories).
   - Dedicated role-gated Moderation Console (`#/moderation`, `ROLE_MODERATOR`) with 30-day bounded snippet retention and immutable audit log.
3. **Google Play Child Safety Standards Policy:**
   - Publish a dedicated public HTTPS URL (`https://<domain>/child-safety`) explicitly stating zero tolerance for CSAM/CSAE, 18+ age verification, instant in-app reporting (`UNDERAGE_SUSPICION`), and NCMEC/local authority escalation contact (`safety@<domain>`), and register it in Play Console **App content -> Child safety standards**.
4. **Mandatory External Web Account-Deletion URL (Both Stores):**
   - In-app self-service deletion lives at **Settings -> Your Data & Account Control -> Delete account**.
   - Public web instructions and redirect route implemented at `https://<domain>/#/account-deletion`, documenting step-by-step web deletion, immediate session/token/profile erasure, and transparent retention of legally required moderation audit logs. *(For App Store / Play Console listing forms, serve this over custom production HTTPS domain rather than a preview host.)*

---

## 3. Controlled Bangladesh Launch Runbook

### A. Closed Beta Rollout Plan (Dhaka-First Soft Launch)

1. **Google Play 14-Day Closed Testing Requirement:**
   - Recruit **15–20 opted-in testers** (exceeding Google's 12-tester minimum to absorb attrition) across Android 11–15 devices in Dhaka on Wi-Fi, Grameenphone, Robi, and Banglalink 4G.
   - Maintain continuous closed testing opt-in for **14 consecutive days** before applying for Production access; log tester feedback on Bengali/English typography, keyboard insets, and WebRTC audio on cellular NATs.
2. **Apple TestFlight Beta:**
   - Submit build via Xcode / Fastlane to **External TestFlight Review** (requires passing initial Beta App Review for 1.2 UGC + dating guidelines; keep `FEATURE_ANONYMOUS_QUEUE_ENABLED=false` during first review if advised by reviewer risk assessment, then enable post-approval).
   - Provide demo reviewer credentials (non-privileged `USER` account + separate `MODERATOR` credentials in App Store Connect Review Notes).
3. **Regional Staged Expansion:**
   - Week 1–2: Closed beta in Dhaka (`1,000` user soft cap via invite/waitlist).
   - Week 3–4: Controlled open rollout in Dhaka (`10% -> 25% -> 100%` staged rollout), then enable Chattogram & Sylhet discovery city pools once active liquidity stabilizes.

### B. Free-Tier & Infrastructure Quota Monitoring Alerts

| Resource / Service | Warning Threshold (Alert) | Hard Cap / Action |
|---|---|---|
| **WebRTC TURN Relay Bandwidth** | `>= 70%` of monthly free/budgeted GB | Alert engineering; keep STUN-first negotiation and reduce `freeMaxSeconds` (`300s`) via backend config |
| **PostgreSQL Connections / Storage** | `>= 75%` connection pool or storage quota | Verify Hikari pool sizing (`<= 10` per instance) and prune expired `refresh_tokens` / old `voice_calls` signaling rows |
| **Redis Memory (`queues`, `Bucket4j`)** | `>= 75%` maxmemory | Verify TTLs on anonymous queue tickets (`3 min`) and Bucket4j buckets (`5 min`) |
| **Firestore Daily Reads/Writes (if Phase 1 mode)** | `>= 70%` Spark/Blaze daily budget | Enable paginated cursor bounds (`limit <= 25`), inspect listener detachments on unmounted chat views |
| **Auth / Messaging Rate-Limit 429 Spikes** | `> 50` HTTP 429s in 5 min from `/api/v1/auth/**` | Inspect IP/ASN credential-stuffing burst; tighten `authRequestsPerMinute` via env without redeploy |

### C. Incident Response Playbook

1. **P0 — Suspected Minor (`UNDERAGE_SUSPICION`) or Non-Consensual Content Spike:**
   - Immediately suspend reported account via `#/moderation` (`SUSPEND_ACCOUNT` with audit reason), revoking `sessionEpoch` and all device tokens.
   - Preserve bounded immutable audit/report records strictly for legal compliance escalation; purge any cached public media URLs.
2. **P0 — Anonymous Queue Harassment or Bot Flood:**
   - Flip `FEATURE_ANONYMOUS_QUEUE_ENABLED=false` in server environment / Secrets (`GET /api/v1/features` propagates immediately to clients, hiding the Anonymous tab and rejecting `enterQueue`).
   - Tighten Redis rate limits and audit offending accounts before re-enabling.
3. **P1 — Exposed Credential or Compromised Moderator Account:**
   - Rotate `JWT_SECRET`, `TURN_SHARED_SECRET`, database, and Redis credentials; increment `users.session_epoch` for impacted principals to invalidate all issued access/refresh tokens immediately.

---

## 4. Mandatory Founder & Legal Counsel Review Checklist

Before submitting to Google Play Console or Apple App Store, the founder and legal counsel must independently complete and sign off on:

- [ ] **Legal Entity, Terms of Service & Privacy Policy:** Draft and host jurisdiction-reviewed Terms of Service and Privacy Policy compliant with Bangladesh laws (e.g., Cyber Security Act / applicable data privacy rules) and target store policies.
- [ ] **Child Safety Standards Policy Page:** Publish `https://<production-domain>/child-safety` and designate an operational abuse/NCMEC escalation email (`safety@<domain>`).
- [ ] **Production Web Domain for Account Deletion:** Bind a verified custom HTTPS domain pointing `https://<production-domain>/#/account-deletion` (or dedicated server route) for Play Console & App Store forms.
- [ ] **In-App Purchase & Tax Configuration:** Configure Google Play Billing merchant account, Apple Paid Applications Agreement, and Bangladeshi BDT/USD pricing tiers, and wire production Play Developer API service-account credentials + App Store Server API `.p8` key on the backend (`never in client env vars`).
- [ ] **Human Moderation Staffing & SLA:** Establish 24-hour moderation response coverage (`ROLE_MODERATOR` accounts) prior to opening public registration to satisfy App Store Guideline 1.2 and Play UGC requirements.
- [ ] **Trademark / Brand Clearance:** Verify **UNKNOWN** brand/app naming availability in Bangladesh and target store territories (`com.unknown.social` bundle/package ID).
- [ ] **Google Sign-In / OAuth Production Verification:** Complete Google Cloud OAuth consent screen verification and Firebase / Spring Boot production TLS domain configuration.
