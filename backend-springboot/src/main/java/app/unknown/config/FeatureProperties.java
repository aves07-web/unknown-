package app.unknown.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "unknown.features")
public record FeatureProperties(Boolean anonymousQueueEnabled) {

    public FeatureProperties {
        if (anonymousQueueEnabled == null) {
            anonymousQueueEnabled = Boolean.TRUE;
        }
    }

    public boolean isAnonymousQueueEnabled() {
        return Boolean.TRUE.equals(anonymousQueueEnabled);
    }
}
