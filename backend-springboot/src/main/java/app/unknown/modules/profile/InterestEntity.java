package app.unknown.modules.profile;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "interests")
public class InterestEntity {

    @Id
    private UUID id;

    @Column(name = "profile_id", nullable = false)
    private UUID profileId;

    @Column(nullable = false, length = 40)
    private String tag;

    protected InterestEntity() {}

    public InterestEntity(UUID id, UUID profileId, String tag) {
        this.id = id;
        this.profileId = profileId;
        this.tag = tag;
    }

    public UUID getId() { return id; }
    public UUID getProfileId() { return profileId; }
    public String getTag() { return tag; }
}
