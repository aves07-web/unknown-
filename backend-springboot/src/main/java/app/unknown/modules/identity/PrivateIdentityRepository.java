package app.unknown.modules.identity;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PrivateIdentityRepository extends JpaRepository<PrivateIdentityEntity, UUID> {
    Optional<PrivateIdentityEntity> findByUserId(UUID userId);
    Optional<PrivateIdentityEntity> findByEmailIgnoreCase(String email);
    Optional<PrivateIdentityEntity> findByGoogleSub(String googleSub);
    boolean existsByEmailIgnoreCase(String email);
}
