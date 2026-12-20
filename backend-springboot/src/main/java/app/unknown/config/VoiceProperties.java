package app.unknown.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "unknown.voice")
public record VoiceProperties(
        int freeDailyCalls,
        int freeMaxSeconds,
        int premiumDailyCalls,
        int premiumMaxSeconds,
        String turnUrls,
        String turnSharedSecret) {

    public VoiceProperties {
        if (freeDailyCalls <= 0) freeDailyCalls = 2;
        if (freeMaxSeconds <= 0) freeMaxSeconds = 300;
        if (premiumDailyCalls <= 0) premiumDailyCalls = 15;
        if (premiumMaxSeconds <= 0) premiumMaxSeconds = 1800;
    }
}
