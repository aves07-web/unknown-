package app.unknown.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "unknown.rate-limit")
public record RateLimitProperties(
        Boolean enabled,
        Boolean redisBacked,
        int authRequestsPerMinute,
        int apiRequestsPerMinute,
        int chatMessagesPerMinute) {

    public RateLimitProperties {
        if (enabled == null) enabled = Boolean.TRUE;
        if (redisBacked == null) redisBacked = Boolean.TRUE;
        if (authRequestsPerMinute <= 0) authRequestsPerMinute = 20;
        if (apiRequestsPerMinute <= 0) apiRequestsPerMinute = 120;
        if (chatMessagesPerMinute <= 0) chatMessagesPerMinute = 30;
    }

    public boolean isEnabled() {
        return Boolean.TRUE.equals(enabled);
    }

    public boolean isRedisBacked() {
        return Boolean.TRUE.equals(redisBacked);
    }
}
