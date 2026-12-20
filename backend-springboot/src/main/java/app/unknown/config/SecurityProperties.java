package app.unknown.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "unknown.security")
public record SecurityProperties(
        String jwtSecret,
        long accessTokenTtlMinutes,
        long refreshTokenTtlDays,
        List<String> corsAllowedOrigins) {

    public SecurityProperties {
        if (accessTokenTtlMinutes <= 0) {
            accessTokenTtlMinutes = 15;
        }
        if (refreshTokenTtlDays <= 0) {
            refreshTokenTtlDays = 30;
        }
        if (corsAllowedOrigins == null || corsAllowedOrigins.isEmpty()) {
            corsAllowedOrigins = List.of("http://localhost:3000", "http://localhost:5173");
        }
    }
}
