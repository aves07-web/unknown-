package app.unknown.modules.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "subscription_entitlements")
public class SubscriptionEntitlementEntity {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false, unique = true)
    private UUID userId;

    @Column(nullable = false, length = 16)
    private String tier;

    @Column(nullable = false, length = 16)
    private String status;

    @Column(nullable = false, length = 24)
    private String provider;

    @Column(name = "valid_until")
    private Instant validUntil;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected SubscriptionEntitlementEntity() {}

    public SubscriptionEntitlementEntity(UUID id, UUID userId, String tier, String status, String provider, Instant updatedAt) {
        this.id = id;
        this.userId = userId;
        this.tier = tier;
        this.status = status;
        this.provider = provider;
        this.updatedAt = updatedAt;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getTier() { return tier; }
    public void setTier(String tier) { this.tier = tier; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public String getProvider() { return provider; }
    public void setProvider(String provider) { this.provider = provider; }
    public Instant getValidUntil() { return validUntil; }
    public void setValidUntil(Instant validUntil) { this.validUntil = validUntil; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
