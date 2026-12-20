package app.unknown.modules.identity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "private_identities")
public class PrivateIdentityEntity {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false, unique = true)
    private UUID userId;

    @Column(length = 254, unique = true)
    private String email;

    @Column(length = 32, unique = true)
    private String phone;

    @Column(name = "password_hash", columnDefinition = "TEXT")
    private String passwordHash;

    @Column(name = "google_sub", length = 128, unique = true)
    private String googleSub;

    @Column(name = "date_of_birth")
    private LocalDate dateOfBirth;

    @Column(name = "is_18_plus_verified", nullable = false)
    private boolean is18PlusVerified;

    @Column(name = "onboarding_completed", nullable = false)
    private boolean onboardingCompleted;

    @Column(name = "age_assurance_tier", nullable = false, length = 40)
    private String ageAssuranceTier;

    @Column(name = "consent_version", length = 32)
    private String consentVersion;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "consent_timestamps", nullable = false, columnDefinition = "jsonb")
    private Map<String, String> consentTimestamps = new HashMap<>();

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected PrivateIdentityEntity() {}

    public PrivateIdentityEntity(
            UUID id,
            UUID userId,
            String email,
            String passwordHash,
            String ageAssuranceTier,
            Instant createdAt,
            Instant updatedAt) {
        this.id = id;
        this.userId = userId;
        this.email = email;
        this.passwordHash = passwordHash;
        this.ageAssuranceTier = ageAssuranceTier;
        this.createdAt = createdAt;
        this.updatedAt = updatedAt;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }
    public String getGoogleSub() { return googleSub; }
    public void setGoogleSub(String googleSub) { this.googleSub = googleSub; }
    public LocalDate getDateOfBirth() { return dateOfBirth; }
    public void setDateOfBirth(LocalDate dateOfBirth) { this.dateOfBirth = dateOfBirth; }
    public boolean isIs18PlusVerified() { return is18PlusVerified; }
    public void setIs18PlusVerified(boolean verified) { this.is18PlusVerified = verified; }
    public boolean isOnboardingCompleted() { return onboardingCompleted; }
    public void setOnboardingCompleted(boolean completed) { this.onboardingCompleted = completed; }
    public String getAgeAssuranceTier() { return ageAssuranceTier; }
    public void setAgeAssuranceTier(String tier) { this.ageAssuranceTier = tier; }
    public String getConsentVersion() { return consentVersion; }
    public void setConsentVersion(String consentVersion) { this.consentVersion = consentVersion; }
    public Map<String, String> getConsentTimestamps() { return consentTimestamps; }
    public void setConsentTimestamps(Map<String, String> consentTimestamps) { this.consentTimestamps = consentTimestamps; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
