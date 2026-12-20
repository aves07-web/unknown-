package app.unknown.modules.profile;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface InterestRepository extends JpaRepository<InterestEntity, UUID> {
    List<InterestEntity> findByProfileId(UUID profileId);

    @Modifying
    @Query("delete from InterestEntity i where i.profileId = :profileId")
    void deleteAllByProfileId(UUID profileId);
}
