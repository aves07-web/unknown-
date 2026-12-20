package app.unknown.modules.profile;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name = "profiles")
public class ProfileEntity {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false, unique = true)
    private UUID userId;

    @Column(name = "display_name", nullable = false, length = 40)
    private String displayName;

    @Column(nullable = false)
    private int age;

    @Column(nullable = false, length = 24)
    private String gender;

    @Column(name = "interested_in", nullable = false, length = 24)
    private String interestedIn;

    @Column(nullable = false, length = 40)
    private String city;

    @Column(length = 60)
    private String area;

    @Column(nullable = false, length = 300)
    private String bio;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<Map<String, String>> prompts = new ArrayList<>();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false, columnDefinition = "jsonb")
    private List<String> languages = new ArrayList<>(List.of("en"));

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(name = "visibility_settings", nullable = false, columnDefinition = "jsonb")
    private Map<String, Object> visibilitySettings = new HashMap<>();

    @Column(name = "photos_hidden", nullable = false)
    private boolean photosHidden;

    @Column(name = "warnings_count", nullable = false)
    private int warningsCount;

    @Column(name = "last_active_bucket", nullable = false, length = 24)
    private String lastActiveBucket;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected ProfileEntity() {}

    public ProfileEntity(
            UUID id,
            UUID userId,
            String displayName,
            int age,
            String gender,
            String interestedIn,
            String city,
            Map<String, Object> visibilitySettings,
            Instant now) {
        this.id = id;
        this.userId = userId;
        this.displayName = displayName;
        this.age = age;
        this.gender = gender;
        this.interestedIn = interestedIn;
        this.city = city;
        this.bio = "";
        this.visibilitySettings = visibilitySettings;
        this.lastActiveBucket = "RECENT";
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getDisplayName() { return displayName; }
    public void setDisplayName(String displayName) { this.displayName = displayName; }
    public int getAge() { return age; }
    public void setAge(int age) { this.age = age; }
    public String getGender() { return gender; }
    public void setGender(String gender) { this.gender = gender; }
    public String getInterestedIn() { return interestedIn; }
    public void setInterestedIn(String interestedIn) { this.interestedIn = interestedIn; }
    public String getCity() { return city; }
    public void setCity(String city) { this.city = city; }
    public String getArea() { return area; }
    public void setArea(String area) { this.area = area; }
    public String getBio() { return bio; }
    public void setBio(String bio) { this.bio = bio; }
    public List<Map<String, String>> getPrompts() { return prompts; }
    public void setPrompts(List<Map<String, String>> prompts) { this.prompts = prompts; }
    public List<String> getLanguages() { return languages; }
    public void setLanguages(List<String> languages) { this.languages = languages; }
    public Map<String, Object> getVisibilitySettings() { return visibilitySettings; }
    public void setVisibilitySettings(Map<String, Object> visibilitySettings) { this.visibilitySettings = visibilitySettings; }
    public boolean isPhotosHidden() { return photosHidden; }
    public void setPhotosHidden(boolean photosHidden) { this.photosHidden = photosHidden; }
    public int getWarningsCount() { return warningsCount; }
    public void setWarningsCount(int warningsCount) { this.warningsCount = warningsCount; }
    public String getLastActiveBucket() { return lastActiveBucket; }
    public void setLastActiveBucket(String lastActiveBucket) { this.lastActiveBucket = lastActiveBucket; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
