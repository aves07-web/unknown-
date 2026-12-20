package app.unknown.modules.identity;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SubscriptionEntitlementRepository extends JpaRepository<SubscriptionEntitlementEntity, UUID> {
    Optional<SubscriptionEntitlementEntity> findByUserId(UUID userId);
}
