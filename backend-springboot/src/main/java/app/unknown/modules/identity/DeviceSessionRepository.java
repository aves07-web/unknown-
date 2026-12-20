package app.unknown.modules.identity;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface DeviceSessionRepository extends JpaRepository<DeviceSessionEntity, UUID> {
    List<DeviceSessionEntity> findByUserIdAndRevokedAtIsNullOrderByLastActiveAtDesc(UUID userId);

    @Modifying
    @Query("update DeviceSessionEntity d set d.revokedAt = :now where d.userId = :userId and d.revokedAt is null")
    void revokeAllByUserId(UUID userId, Instant now);
}
