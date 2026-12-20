package app.unknown.modules.profile;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface ProfileRepository extends JpaRepository<ProfileEntity, UUID> {
    Optional<ProfileEntity> findByUserId(UUID userId);

    @Query("""
            select p from ProfileEntity p
            join UserEntity u on u.id = p.userId
            where u.status = 'ACTIVE'
              and p.id <> :selfProfileId
              and p.age between :minAge and :maxAge
            order by p.updatedAt desc, p.id asc
            """)
    List<ProfileEntity> findDiscoveryCandidates(
            UUID selfProfileId,
            int minAge,
            int maxAge,
            Pageable pageable);
}
