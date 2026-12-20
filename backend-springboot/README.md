# UNKNOWN — Phase 2 Backend Blueprint (Java 21 LTS + Spring Boot)

Reserved modular monolith layout for Phase 2 migration behind the TypeScript `RepositoryBundle` adapters (`src/repositories/springboot/`).

## Planned Module Layout
- `pom.xml` — Java 21 LTS, Spring Boot 3.x (Web, Security, Validation, Data JPA, WebSocket, Redis)
- `src/main/resources/db/migration/` — Flyway SQL migrations (`V1__identity_and_consents.sql`, `V2__profiles_and_discovery.sql`, `V3__anonymous_sessions_and_reveals.sql`, `V4__matches_and_messages.sql`, `V5__voice_quotas_and_safety.sql`)
- `modules/identity/` — Auth tokens, 18+ DOB gate, consent ledger, private identity isolation
- `modules/profile/` — Pseudonymous public profiles, R2 signed upload minting
- `modules/discovery/` — Preference-filtered feed, idempotent likes, mutual match creation
- `modules/anonymous/` — Redis-backed preference queue, authoritative 15:00 TTL sessions, atomic mutual reveal transaction
- `modules/messaging/` — Match chat & WebSocket STOMP fanout with privacy-safe push triggers
- `modules/voice/` — Ephemeral TURN credential minting + daily quota enforcement
- `modules/safety/` — Bidirectional blocks, moderation evidence sealing, GDPR/account cascade deletion
