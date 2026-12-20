package app.unknown.moderation;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "anonymous_messages")
public class AnonymousMessageEntity {

    @Id
    private UUID id;

    @Column(name = "session_id", nullable = false)
    private UUID sessionId;

    @Column(name = "sender_user_id", nullable = false)
    private UUID senderUserId;

    @Column(name = "sender_profile_id", nullable = false)
    private UUID senderProfileId;

    @Column(name = "sender_alias", nullable = false)
    private String senderAlias;

    @Column(name = "client_message_id")
    private String clientMessageId;

    @Column(name = "body", nullable = false, length = 1000)
    private String body;

    @Column(name = "sent_at", nullable = false)
    private Instant sentAt;

    public UUID getId() { return id; }
    public void setId(UUID id) { this.id = id; }
    public UUID getSessionId() { return sessionId; }
    public void setSessionId(UUID sessionId) { this.sessionId = sessionId; }
    public UUID getSenderUserId() { return senderUserId; }
    public void setSenderUserId(UUID senderUserId) { this.senderUserId = senderUserId; }
    public UUID getSenderProfileId() { return senderProfileId; }
    public void setSenderProfileId(UUID senderProfileId) { this.senderProfileId = senderProfileId; }
    public String getSenderAlias() { return senderAlias; }
    public void setSenderAlias(String senderAlias) { this.senderAlias = senderAlias; }
    public String getClientMessageId() { return clientMessageId; }
    public void setClientMessageId(String clientMessageId) { this.clientMessageId = clientMessageId; }
    public String getBody() { return body; }
    public void setBody(String body) { this.body = body; }
    public Instant getSentAt() { return sentAt; }
    public void setSentAt(Instant sentAt) { this.sentAt = sentAt; }
}
