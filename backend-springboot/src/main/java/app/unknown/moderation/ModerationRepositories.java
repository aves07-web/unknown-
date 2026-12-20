package app.unknown.moderation;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AnonymousSessionRepository extends JpaRepository<AnonymousSessionEntity, UUID> {
}

interface AnonymousMessageRepository extends JpaRepository<AnonymousMessageEntity, UUID> {

    List<AnonymousMessageEntity> findBySessionIdOrderBySentAtAsc(UUID sessionId);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("DELETE FROM AnonymousMessageEntity m WHERE m.sessionId = :sessionId")
    int deleteAllBySessionId(@Param("sessionId") UUID sessionId);
}

interface ReportRepository extends JpaRepository<ReportEntity, UUID> {

    List<ReportEntity> findByStatusOrderByCreatedAtDesc(String status);

    List<ReportEntity> findAllByOrderByCreatedAtDesc();
}
