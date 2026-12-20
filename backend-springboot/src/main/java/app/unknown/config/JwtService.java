package app.unknown.config;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.UUID;
import javax.crypto.SecretKey;
import org.springframework.stereotype.Service;

@Service
public class JwtService {

    private final SecretKey signingKey;
    private final long accessTokenTtlMinutes;

    public JwtService(SecurityProperties props) {
        String configured = props.jwtSecret() != null ? props.jwtSecret().trim() : "";
        if (configured.getBytes(StandardCharsets.UTF_8).length >= 32) {
            this.signingKey = Keys.hmacShaKeyFor(configured.getBytes(StandardCharsets.UTF_8));
        } else {
            // Ephemeral cryptographically random key when no secret is injected
            this.signingKey = Jwts.SIG.HS256.key().build();
        }
        this.accessTokenTtlMinutes = props.accessTokenTtlMinutes();
    }

    public String issueAccessToken(UUID userId, String role, int sessionEpoch, UUID deviceSessionId) {
        Instant now = Instant.now();
        Instant expiresAt = now.plus(accessTokenTtlMinutes, ChronoUnit.MINUTES);
        return Jwts.builder()
                .subject(userId.toString())
                .claim("role", role)
                .claim("epoch", sessionEpoch)
                .claim("sid", deviceSessionId != null ? deviceSessionId.toString() : null)
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt))
                .signWith(signingKey)
                .compact();
    }

    public AuthenticatedPrincipal parseAndVerify(String token) {
        try {
            Claims claims = Jwts.parser()
                    .verifyWith(signingKey)
                    .build()
                    .parseSignedClaims(token)
                    .getPayload();
            UUID userId = UUID.fromString(claims.getSubject());
            String role = claims.get("role", String.class);
            Integer epoch = claims.get("epoch", Integer.class);
            String sidRaw = claims.get("sid", String.class);
            UUID sid = sidRaw != null ? UUID.fromString(sidRaw) : null;
            return new AuthenticatedPrincipal(
                    userId,
                    role != null ? role : "USER",
                    epoch != null ? epoch : 1,
                    sid);
        } catch (JwtException | IllegalArgumentException ex) {
            return null;
        }
    }
}
