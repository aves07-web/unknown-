package app.unknown.modules.profile;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserPhotoRepository extends JpaRepository<UserPhotoEntity, UUID> {
    List<UserPhotoEntity> findByProfileIdOrderByOrderIndexAsc(UUID profileId);
    Optional<UserPhotoEntity> findByIdAndProfileId(UUID id, UUID profileId);
    void deleteByProfileIdAndOrderIndex(UUID profileId, int orderIndex);
}
