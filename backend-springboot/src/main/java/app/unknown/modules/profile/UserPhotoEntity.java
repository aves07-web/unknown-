package app.unknown.modules.profile;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "user_photos")
public class UserPhotoEntity {

    @Id
    private UUID id;

    @Column(name = "profile_id", nullable = false)
    private UUID profileId;

    @Column(name = "storage_key", nullable = false, length = 255)
    private String storageKey;

    @Column(name = "public_url", nullable = false, columnDefinition = "TEXT")
    private String publicUrl;

    @Column(name = "order_index", nullable = false)
    private int orderIndex;

    @Column(name = "moderation_status", nullable = false, length = 24)
    private String moderationStatus;

    @Column(name = "rejection_reason", length = 255)
    private String rejectionReason;

    @Column(name = "uploaded_at", nullable = false)
    private Instant uploadedAt;

    protected UserPhotoEntity() {}

    public UserPhotoEntity(
            UUID id,
            UUID profileId,
            String storageKey,
            String publicUrl,
            int orderIndex,
            String moderationStatus,
            Instant uploadedAt) {
        this.id = id;
        this.profileId = profileId;
        this.storageKey = storageKey;
        this.publicUrl = publicUrl;
        this.orderIndex = orderIndex;
        this.moderationStatus = moderationStatus;
        this.uploadedAt = uploadedAt;
    }

    public UUID getId() { return id; }
    public UUID getProfileId() { return profileId; }
    public String getStorageKey() { return storageKey; }
    public String getPublicUrl() { return publicUrl; }
    public int getOrderIndex() { return orderIndex; }
    public void setOrderIndex(int orderIndex) { this.orderIndex = orderIndex; }
    public String getModerationStatus() { return moderationStatus; }
    public void setModerationStatus(String moderationStatus) { this.moderationStatus = moderationStatus; }
    public String getRejectionReason() { return rejectionReason; }
    public void setRejectionReason(String rejectionReason) { this.rejectionReason = rejectionReason; }
    public Instant getUploadedAt() { return uploadedAt; }
}
