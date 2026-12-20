package app.unknown.moderation;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AnonymousRetentionService {

    private static final int EVIDENCE_RETENTION_DAYS = 30;
    private static final int BOUNDED_EXCERPT_LIMIT = 5;

    public record RetainedMessageLogEntry(
            String messageId,
            String senderId,
            String senderAlias,
            String senderRole,
            String bodyExcerpt,
            String sentAtIso
    ) {}

    private final AnonymousSessionRepository sessionRepository;
    private final AnonymousMessageRepository messageRepository;
    private final ReportRepository reportRepository;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    public AnonymousRetentionService(
            AnonymousSessionRepository sessionRepository,
            AnonymousMessageRepository messageRepository,
            ReportRepository reportRepository,
            JdbcTemplate jdbcTemplate,
            ObjectMapper objectMapper
    ) {
        this.sessionRepository = sessionRepository;
        this.messageRepository = messageRepository;
        this.reportRepository = reportRepository;
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
    }

    /**
     * Ends an anonymous session.
     * Auto-delete on non-match: permanently deletes all messages immediately
     * UNLESS the session has been reported and locked_for_review = true.
     */
    @Transactional
    public AnonymousSessionEntity endAnonymousSession(UUID sessionId, UUID callerUserId) {
        AnonymousSessionEntity session = sessionRepository.findById(sessionId)
                .orElseThrow(() -> new IllegalArgumentException("Anonymous session not found."));

        if (!session.involvesUser(callerUserId)) {
            throw new AccessDeniedException("Only session participants can end this session.");
        }

        if ("REVEALED".equals(session.getStatus()) || session.isMatched()) {
            return session;
        }

        boolean isReported = session.isLockedForReview() || "REPORTED".equals(session.getStatus());
        if (session.getEndedAt() == null) {
            session.setEndedAt(Instant.now());
        }
        session.setMatched(false);
        session.setStatus(isReported ? "REPORTED" : "ENDED");
        sessionRepository.save(session);

        if (!isReported) {
            messageRepository.deleteAllBySessionId(sessionId);
        }

        return session;
    }

    /**
     * Server-side enforcement: non-admins can NEVER read anonymous messages once a
     * session has ended or been reported/locked for review.
     */
    @Transactional(readOnly = true)
    public List<AnonymousMessageEntity> getReadableMessagesForParticipant(UUID sessionId, UUID callerUserId) {
        AnonymousSessionEntity session = sessionRepository.findById(sessionId)
                .orElseThrow(() -> new IllegalArgumentException("Anonymous session not found."));

        if (!session.involvesUser(callerUserId)) {
            throw new AccessDeniedException("You are not a participant in this anonymous session.");
        }

        if (session.isLockedForReview()
                || "REPORTED".equals(session.getStatus())
                || "ENDED".equals(session.getStatus())) {
            throw new AccessDeniedException("Messages from this anonymous session are no longer accessible.");
        }

        return messageRepository.findBySessionIdOrderBySentAtAsc(sessionId);
    }

    /**
     * Reports an anonymous chat: skips/cancels auto-deletion, sets status=REPORTED
     * and locked_for_review=true, hides/ends the chat for regular users, and retains
     * the full message log (sender ID, timestamp, message text, reporter ID, reason).
     */
    @Transactional
    public ReportEntity reportAnonymousChat(
            UUID sessionId,
            UUID reporterUserId,
            UUID reporterProfileId,
            String reason,
            String optionalDetails
    ) {
        AnonymousSessionEntity session = sessionRepository.findById(sessionId)
                .orElseThrow(() -> new IllegalArgumentException("Anonymous session not found."));

        if (!session.involvesUser(reporterUserId)) {
            throw new AccessDeniedException("Only session participants can report this chat.");
        }

        UUID reportedUserId = session.getUserAId().equals(reporterUserId)
                ? session.getUserBId()
                : session.getUserAId();
        UUID reportedProfileId = resolveProfileIdForUser(reportedUserId);

        Instant now = Instant.now();
        UUID reportId = UUID.randomUUID();
        boolean matched = session.isMatched()
                || ("REVEALED".equals(session.getStatus()) && session.getRevealedMatchId() != null);

        List<AnonymousMessageEntity> thread = messageRepository.findBySessionIdOrderBySentAtAsc(sessionId);
        List<RetainedMessageLogEntry> fullLog = thread.stream()
                .map(msg -> new RetainedMessageLogEntry(
                        msg.getId().toString(),
                        msg.getSenderUserId().toString(),
                        msg.getSenderAlias(),
                        msg.getSenderUserId().equals(reporterUserId) ? "REPORTER" : "REPORTED_MEMBER",
                        msg.getBody(),
                        msg.getSentAt().toString()
                ))
                .toList();

        List<RetainedMessageLogEntry> boundedLog = fullLog.size() > BOUNDED_EXCERPT_LIMIT
                ? fullLog.subList(fullLog.size() - BOUNDED_EXCERPT_LIMIT, fullLog.size())
                : fullLog;

        // Lock session against auto-deletion and hide/end chat for regular users
        session.setLockedForReview(true);
        session.setMatched(matched);
        if (session.getReportedAt() == null) {
            session.setReportedAt(now);
        }
        session.setReporterUserId(reporterUserId);
        session.setReportId(reportId);
        if (!matched) {
            session.setStatus("REPORTED");
            if (session.getEndedAt() == null) {
                session.setEndedAt(now);
            }
        }
        sessionRepository.save(session);

        ReportEntity report = new ReportEntity();
        report.setId(reportId);
        report.setReporterUserId(reporterUserId);
        report.setReporterProfileId(reporterProfileId);
        report.setTargetType("ANONYMOUS_SESSION");
        report.setTargetId(sessionId);
        report.setSessionId(sessionId);
        report.setTargetUserId(reportedUserId);
        report.setTargetProfileId(reportedProfileId);
        report.setTargetLabel(matched ? resolveDisplayName(reportedProfileId) : "Anonymous session member");
        report.setReason(reason == null || reason.isBlank() ? "UNSPECIFIED" : reason.trim());
        report.setDetails(optionalDetails == null ? "" : optionalDetails.trim());
        report.setStatus("OPEN");
        report.setLockedForReview(true);
        report.setSessionMatched(matched);
        report.setBoundedEvidenceJson(serializeMessages(boundedLog));
        report.setRetainedMessagesJson(serializeMessages(fullLog));
        report.setRetentionDays(EVIDENCE_RETENTION_DAYS);
        report.setRetentionExpiresAt(now.plus(EVIDENCE_RETENTION_DAYS, ChronoUnit.DAYS));
        report.setCreatedAt(now);

        return reportRepository.save(report);
    }

    @PreAuthorize("hasAnyRole('ADMIN', 'MODERATOR')")
    @Transactional(readOnly = true)
    public List<ReportEntity> listReportsForAdmin(UUID adminUserId, String statusFilter) {
        assertAdminRoleInDb(adminUserId);
        if (statusFilter != null && !statusFilter.isBlank()) {
            return reportRepository.findByStatusOrderByCreatedAtDesc(statusFilter.trim().toUpperCase());
        }
        return reportRepository.findAllByOrderByCreatedAtDesc();
    }

    @PreAuthorize("hasAnyRole('ADMIN', 'MODERATOR')")
    @Transactional
    public void applyAdminDecision(
            UUID reportId,
            UUID adminUserId,
            String action,
            String auditReason
    ) {
        assertAdminRoleInDb(adminUserId);

        ReportEntity report = reportRepository.findById(reportId)
                .orElseThrow(() -> new IllegalArgumentException("Report not found."));

        Instant now = Instant.now();
        String normalizedAction = action.trim().toUpperCase();

        switch (normalizedAction) {
            case "DELETE_CHAT_PERMANENTLY" -> {
                if (report.getSessionId() != null) {
                    messageRepository.deleteAllBySessionId(report.getSessionId());
                    unlockSession(report.getSessionId(), report.isSessionMatched());
                }
                report.setBoundedEvidenceJson("[]");
                report.setRetainedMessagesJson("[]");
            }
            case "DISMISS" -> {
                if (report.getSessionId() != null) {
                    if (!report.isSessionMatched()) {
                        messageRepository.deleteAllBySessionId(report.getSessionId());
                        report.setBoundedEvidenceJson("[]");
                        report.setRetainedMessagesJson("[]");
                    }
                    unlockSession(report.getSessionId(), report.isSessionMatched());
                }
            }
            case "WARN_USER" -> {
                if (report.getTargetProfileId() != null) {
                    jdbcTemplate.update(
                            "UPDATE profiles SET warnings_count = warnings_count + 1, updated_at = NOW() WHERE id = ?",
                            report.getTargetProfileId()
                    );
                }
                if (report.getSessionId() != null) {
                    if (!report.isSessionMatched()) {
                        messageRepository.deleteAllBySessionId(report.getSessionId());
                    }
                    unlockSession(report.getSessionId(), report.isSessionMatched());
                }
            }
            case "SUSPEND_ACCOUNT" -> {
                if (report.getTargetUserId() != null) {
                    jdbcTemplate.update(
                            "UPDATE users SET status = 'SUSPENDED', session_epoch = session_epoch + 1, updated_at = NOW() WHERE id = ?",
                            report.getTargetUserId()
                    );
                    jdbcTemplate.update(
                            "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL",
                            report.getTargetUserId()
                    );
                }
                if (report.getSessionId() != null) {
                    if (!report.isSessionMatched()) {
                        messageRepository.deleteAllBySessionId(report.getSessionId());
                    }
                    unlockSession(report.getSessionId(), report.isSessionMatched());
                }
            }
            case "HIDE_PHOTO" -> {
                if (report.getTargetProfileId() != null) {
                    jdbcTemplate.update(
                            "UPDATE profiles SET photos_hidden = TRUE, updated_at = NOW() WHERE id = ?",
                            report.getTargetProfileId()
                    );
                }
            }
            default -> throw new IllegalArgumentException("Unsupported moderation action: " + action);
        }

        report.setStatus("RESOLVED");
        report.setLockedForReview(false);
        report.setResolutionAction(normalizedAction);
        report.setResolvedByAdminId(adminUserId);
        report.setResolvedAt(now);
        reportRepository.save(report);

        UUID targetIdForAudit = report.getTargetProfileId() != null ? report.getTargetProfileId() : report.getTargetId();
        jdbcTemplate.update(
                "INSERT INTO moderation_actions (id, report_id, moderator_user_id, target_profile_id, action_type, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), reportId, adminUserId, report.getTargetProfileId(), normalizedAction, auditReason, java.sql.Timestamp.from(now)
        );
        jdbcTemplate.update(
                "INSERT INTO audit_events (id, actor_user_id, target_id, report_id, action, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), adminUserId, targetIdForAudit, reportId, normalizedAction, auditReason, java.sql.Timestamp.from(now)
        );
    }

    public List<RetainedMessageLogEntry> parseRetainedMessages(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<>() {});
        } catch (JsonProcessingException ex) {
            return List.of();
        }
    }

    private void unlockSession(UUID sessionId, boolean matched) {
        sessionRepository.findById(sessionId).ifPresent(sess -> {
            sess.setLockedForReview(false);
            sess.setStatus(matched ? "REVEALED" : "ENDED");
            sessionRepository.save(sess);
        });
    }

    private void assertAdminRoleInDb(UUID userId) {
        String role = jdbcTemplate.queryForObject(
                "SELECT role FROM users WHERE id = ?",
                String.class,
                userId
        );
        if (!"ADMIN".equals(role) && !"MODERATOR".equals(role)) {
            throw new AccessDeniedException("Admin or Moderator role required.");
        }
    }

    private UUID resolveProfileIdForUser(UUID userId) {
        List<UUID> ids = jdbcTemplate.query(
                "SELECT id FROM profiles WHERE user_id = ?",
                (rs, rowNum) -> UUID.fromString(rs.getString("id")),
                userId
        );
        return ids.isEmpty() ? null : ids.getFirst();
    }

    private String resolveDisplayName(UUID profileId) {
        if (profileId == null) return "Member profile";
        List<String> names = jdbcTemplate.query(
                "SELECT display_name FROM profiles WHERE id = ?",
                (rs, rowNum) -> rs.getString("display_name"),
                profileId
        );
        return names.isEmpty() ? "Member profile" : names.getFirst();
    }

    private String serializeMessages(List<RetainedMessageLogEntry> entries) {
        try {
            return objectMapper.writeValueAsString(entries);
        } catch (JsonProcessingException ex) {
            return "[]";
        }
    }
}
