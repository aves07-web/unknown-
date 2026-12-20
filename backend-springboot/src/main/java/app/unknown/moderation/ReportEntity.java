package app.unknown.moderation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "reports")
public class ReportEntity {

    @Id
    private UUID id;

    @Column(name = "reporter_user_id", nullable = false)
    private UUID reporterUserId;

    @Column(name = "reporter_profile_id")
    private UUID reporterProfileId;

    @Column(name = "target_type", nullable = false)
    private String targetType;

    @Column(name = "target_id", nullable = false)
    private UUID targetId;

    @Column(name = "session_id")
    private UUID sessionId;

    @Column(name = "target_profile_id")
    private UUID targetProfileId;

    @Column(name = "target_user_id")
    private UUID targetUserId;

    @Column(name = "target_label", nullable = false)
    private String targetLabel;

    @Column(name = "reason", nullable = false)
    private String reason;

    @Column(name = "details", nullable = false)
    private String details;

    @Column(name = "status", nullable = false)
    private String status;

    @Column(name = "locked_for_review", nullable = false)
    private boolean lockedForReview;

    @Column(name = "session_matched", nullable = false)
    private boolean sessionMatched;

    @Column(name = "bounded_evidence", nullable = false, columnDefinition = "jsonb")
    private String boundedEvidenceJson;

    @Column(name = "retained_messages", nullable = false, columnDefinition = "jsonb")
    private String retainedMessagesJson;

    @Column(name = "retention_days", nullable = false)
    private int retentionDays;

    @Column(name = "retention_expires_at", nullable = false)
    private Instant retentionExpiresAt;

    @Column(name = "resolution_action")
    private String resolutionAction;

    @Column(name = "resolved_by_admin_id")
    private UUID resolvedByAdminId;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public UUID getId() { return id; }
    public void setId(UUID id) { this.id = id; }
    public UUID getReporterUserId() { return reporterUserId; }
    public void setReporterUserId(UUID reporterUserId) { this.reporterUserId = reporterUserId; }
    public UUID getReporterProfileId() { return reporterProfileId; }
    public void setReporterProfileId(UUID reporterProfileId) { this.reporterProfileId = reporterProfileId; }
    public String getTargetType() { return targetType; }
    public void setTargetType(String targetType) { this.targetType = targetType; }
    public UUID getTargetId() { return targetId; }
    public void setTargetId(UUID targetId) { this.targetId = targetId; }
    public UUID getSessionId() { return sessionId; }
    public void setSessionId(UUID sessionId) { this.sessionId = sessionId; }
    public UUID getTargetProfileId() { return targetProfileId; }
    public void setTargetProfileId(UUID targetProfileId) { this.targetProfileId = targetProfileId; }
    public UUID getTargetUserId() { return targetUserId; }
    public void setTargetUserId(UUID targetUserId) { this.targetUserId = targetUserId; }
    public String getTargetLabel() { return targetLabel; }
    public void setTargetLabel(String targetLabel) { this.targetLabel = targetLabel; }
    public String getReason() { return reason; }
    public void setReason(String reason) { this.reason = reason; }
    public String getDetails() { return details; }
    public void setDetails(String details) { this.details = details; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public boolean isLockedForReview() { return lockedForReview; }
    public void setLockedForReview(boolean lockedForReview) { this.lockedForReview = lockedForReview; }
    public boolean isSessionMatched() { return sessionMatched; }
    public void setSessionMatched(boolean sessionMatched) { this.sessionMatched = sessionMatched; }
    public String getBoundedEvidenceJson() { return boundedEvidenceJson; }
    public void setBoundedEvidenceJson(String boundedEvidenceJson) { this.boundedEvidenceJson = boundedEvidenceJson; }
    public String getRetainedMessagesJson() { return retainedMessagesJson; }
    public void setRetainedMessagesJson(String retainedMessagesJson) { this.retainedMessagesJson = retainedMessagesJson; }
    public int getRetentionDays() { return retentionDays; }
    public void setRetentionDays(int retentionDays) { this.retentionDays = retentionDays; }
    public Instant getRetentionExpiresAt() { return retentionExpiresAt; }
    public void setRetentionExpiresAt(Instant retentionExpiresAt) { this.retentionExpiresAt = retentionExpiresAt; }
    public String getResolutionAction() { return resolutionAction; }
    public void setResolutionAction(String resolutionAction) { this.resolutionAction = resolutionAction; }
    public UUID getResolvedByAdminId() { return resolvedByAdminId; }
    public void setResolvedByAdminId(UUID resolvedByAdminId) { this.resolvedByAdminId = resolvedByAdminId; }
    public Instant getResolvedAt() { return resolvedAt; }
    public void setResolvedAt(Instant resolvedAt) { this.resolvedAt = resolvedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}
