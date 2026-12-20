package app.unknown.modules.profile;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "user_preferences")
public class UserPreferenceEntity {

    @Id
    @Column(name = "user_id")
    private UUID userId;

    @Column(name = "min_age", nullable = false)
    private int minAge;

    @Column(name = "max_age", nullable = false)
    private int maxAge;

    @Column(name = "interested_in", nullable = false, length = 24)
    private String interestedIn;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<String> cities = new ArrayList<>(List.of("Dhaka"));

    @Column(name = "anonymous_queue_enabled", nullable = false)
    private boolean anonymousQueueEnabled;

    @Column(name = "anon_min_age", nullable = false)
    private int anonMinAge;

    @Column(name = "anon_max_age", nullable = false)
    private int anonMaxAge;

    @Column(name = "anon_interested_in", nullable = false, length = 24)
    private String anonInterestedIn;

    @Column(name = "anon_language", nullable = false, length = 16)
    private String anonLanguage;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected UserPreferenceEntity() {}

    public static UserPreferenceEntity defaultsFor(UUID userId, Instant now) {
        UserPreferenceEntity e = new UserPreferenceEntity();
        e.userId = userId;
        e.minAge = 18;
        e.maxAge = 45;
        e.interestedIn = "EVERYONE";
        e.cities = new ArrayList<>(List.of("Dhaka"));
        e.anonymousQueueEnabled = true;
        e.anonMinAge = 18;
        e.anonMaxAge = 45;
        e.anonInterestedIn = "EVERYONE";
        e.anonLanguage = "both";
        e.updatedAt = now;
        return e;
    }

    public UUID getUserId() { return userId; }
    public int getMinAge() { return minAge; }
    public void setMinAge(int minAge) { this.minAge = minAge; }
    public int getMaxAge() { return maxAge; }
    public void setMaxAge(int maxAge) { this.maxAge = maxAge; }
    public String getInterestedIn() { return interestedIn; }
    public void setInterestedIn(String interestedIn) { this.interestedIn = interestedIn; }
    public List<String> getCities() { return cities; }
    public void setCities(List<String> cities) { this.cities = cities; }
    public boolean isAnonymousQueueEnabled() { return anonymousQueueEnabled; }
    public void setAnonymousQueueEnabled(boolean anonymousQueueEnabled) { this.anonymousQueueEnabled = anonymousQueueEnabled; }
    public int getAnonMinAge() { return anonMinAge; }
    public void setAnonMinAge(int anonMinAge) { this.anonMinAge = anonMinAge; }
    public int getAnonMaxAge() { return anonMaxAge; }
    public void setAnonMaxAge(int anonMaxAge) { this.anonMaxAge = anonMaxAge; }
    public String getAnonInterestedIn() { return anonInterestedIn; }
    public void setAnonInterestedIn(String anonInterestedIn) { this.anonInterestedIn = anonInterestedIn; }
    public String getAnonLanguage() { return anonLanguage; }
    public void setAnonLanguage(String anonLanguage) { this.anonLanguage = anonLanguage; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
