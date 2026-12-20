package app.unknown.moderation;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AnonymousModerationController {

    public record SubmitSafetyReportRequest(
            String targetType,
            UUID targetId,
            String reason,
            String details
    ) {}

    public record ApplyAdminActionRequest(
            String action,
            String reason
    ) {}

    private final AnonymousRetentionService retentionService;

    public AnonymousModerationController(AnonymousRetentionService retentionService) {
        this.retentionService = retentionService;
    }

    @PostMapping("/api/v1/anonymous/sessions/{sessionId}/end")
    public ResponseEntity<?> endAnonymousSession(
            @PathVariable UUID sessionId,
            Authentication authentication
    ) {
        UUID callerUserId = UUID.fromString(authentication.getName());
        AnonymousSessionEntity updated = retentionService.endAnonymousSession(sessionId, callerUserId);
        return ResponseEntity.ok(Map.of(
                "sessionId", updated.getId(),
                "status", updated.getStatus(),
                "lockedForReview", updated.isLockedForReview(),
                "matched", updated.isMatched()
        ));
    }

    @GetMapping("/api/v1/chat/anonymous/{sessionId}/messages")
    public ResponseEntity<?> getAnonymousMessages(
            @PathVariable UUID sessionId,
            Authentication authentication
    ) {
        UUID callerUserId = UUID.fromString(authentication.getName());
        List<AnonymousMessageEntity> messages =
                retentionService.getReadableMessagesForParticipant(sessionId, callerUserId);
        return ResponseEntity.ok(messages);
    }

    @PostMapping("/api/v1/safety/reports")
    public ResponseEntity<?> submitSafetyReport(
            @RequestBody SubmitSafetyReportRequest body,
            Authentication authentication
    ) {
        UUID reporterUserId = UUID.fromString(authentication.getName());
        if (!"ANONYMOUS_SESSION".equalsIgnoreCase(body.targetType())) {
            return ResponseEntity.badRequest().body(Map.of("message", "Handled by profile/match safety service."));
        }
        ReportEntity report = retentionService.reportAnonymousChat(
                body.targetId(),
                reporterUserId,
                null,
                body.reason(),
                body.details()
        );
        return ResponseEntity.ok(Map.of(
                "reportId", report.getId(),
                "submittedAtIso", report.getCreatedAt(),
                "status", "RECEIVED",
                "retentionDays", report.getRetentionDays()
        ));
    }

    @PreAuthorize("hasAnyRole('ADMIN', 'MODERATOR')")
    @GetMapping("/api/v1/admin/moderation/reports")
    public ResponseEntity<?> listReportedChatsForAdmins(
            @RequestParam(required = false) String status,
            Authentication authentication
    ) {
        UUID adminUserId = UUID.fromString(authentication.getName());
        List<ReportEntity> reports = retentionService.listReportsForAdmin(adminUserId, status);
        var payload = reports.stream().map(r -> Map.of(
                "reportId", r.getId(),
                "targetType", r.getTargetType(),
                "reporterId", r.getReporterUserId(),
                "sessionId", r.getSessionId() != null ? r.getSessionId() : "",
                "lockedForReview", r.isLockedForReview(),
                "sessionMatched", r.isSessionMatched(),
                "targetProfileId", r.getTargetProfileId() != null ? r.getTargetProfileId() : "",
                "targetLabel", r.getTargetLabel(),
                "reason", r.getReason(),
                "details", r.getDetails(),
                "status", r.getStatus(),
                "submittedAtIso", r.getCreatedAt(),
                "resolvedByAdminId", r.getResolvedByAdminId() != null ? r.getResolvedByAdminId() : "",
                "evidence", Map.of(
                        "evidenceId", "ev_" + r.getId(),
                        "sourceType", r.getTargetType(),
                        "boundedMessages", retentionService.parseRetainedMessages(r.getBoundedEvidenceJson()),
                        "fullMessages", retentionService.parseRetainedMessages(r.getRetainedMessagesJson()),
                        "retentionExpiresAtIso", r.getRetentionExpiresAt(),
                        "retentionDays", r.getRetentionDays()
                )
        )).toList();
        return ResponseEntity.ok(payload);
    }

    @PreAuthorize("hasAnyRole('ADMIN', 'MODERATOR')")
    @PostMapping("/api/v1/admin/moderation/reports/{reportId}/actions")
    public ResponseEntity<?> applyAdminDecision(
            @PathVariable UUID reportId,
            @RequestBody ApplyAdminActionRequest body,
            Authentication authentication
    ) {
        UUID adminUserId = UUID.fromString(authentication.getName());
        retentionService.applyAdminDecision(reportId, adminUserId, body.action(), body.reason());
        return ResponseEntity.ok(Map.of(
                "reportId", reportId,
                "action", body.action(),
                "actorId", adminUserId
        ));
    }
}
