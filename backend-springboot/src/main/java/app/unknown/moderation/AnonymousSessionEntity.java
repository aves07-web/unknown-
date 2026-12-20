package app.unknown.moderation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "anonymous_sessions")
public class AnonymousSessionEntity {

    @Id
    private UUID id;

    @Column(name = "user_a_id", nullable = false)
    private UUID userAId;

    @Column(name = "user_b_id", nullable = false)
    private UUID userBId;

    @Column(name = "alias_a", nullable = false)
    private String aliasA;

    @Column(name = "alias_b", nullable = false)
    private String aliasB;

    @Column(name = "status", nullable = false)
    private String status;

    @Column(name = "locked_for_review", nullable = false)
    private boolean lockedForReview;

    @Column(name = "matched", nullable = false)
    private boolean matched;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "ended_at")
    private Instant endedAt;

    @Column(name = "reported_at")
    private Instant reportedAt;

    @Column(name = "reporter_user_id")
    private UUID reporterUserId;

    @Column(name = "report_id")
    private UUID reportId;

    @Column(name = "revealed_match_id")
    private UUID revealedMatchId;

    public UUID getId() { return id; }
    public void setId(UUID id) { this.id = id; }
    public UUID getUserAId() { return userAId; }
    public void setUserAId(UUID userAId) { this.userAId = userAId; }
    public UUID getUserBId() { return userBId; }
    public void setUserBId(UUID userBId) { this.userBId = userBId; }
    public String getAliasA() { return aliasA; }
    public void setAliasA(String aliasA) { this.aliasA = aliasA; }
    public String getAliasB() { return aliasB; }
    public void setAliasB(String aliasB) { this.aliasB = aliasB; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public boolean isLockedForReview() { return lockedForReview; }
    public void setLockedForReview(boolean lockedForReview) { this.lockedForReview = lockedForReview; }
    public boolean isMatched() { return matched; }
    public void setMatched(boolean matched) { this.matched = matched; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public void setExpiresAt(Instant expiresAt) { this.expiresAt = expiresAt; }
    public Instant getEndedAt() { return endedAt; }
    public void setEndedAt(Instant endedAt) { this.endedAt = endedAt; }
    public Instant getReportedAt() { return reportedAt; }
    public void setReportedAt(Instant reportedAt) { this.reportedAt = reportedAt; }
    public UUID getReporterUserId() { return reporterUserId; }
    public void setReporterUserId(UUID reporterUserId) { this.reporterUserId = reporterUserId; }
    public UUID getReportId() { return reportId; }
    public void setReportId(UUID reportId) { this.reportId = reportId; }
    public UUID getRevealedMatchId() { return revealedMatchId; }
    public void setRevealedMatchId(UUID revealedMatchId) { this.revealedMatchId = revealedMatchId; }

    public boolean involvesUser(UUID userId) {
        return userAId.equals(userId) || userBId.equals(userId);
    }
}
