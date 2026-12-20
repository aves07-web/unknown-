package app.unknown.config;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/features")
public class FeatureController {

    private final FeatureProperties featureProperties;

    public FeatureController(FeatureProperties featureProperties) {
        this.featureProperties = featureProperties;
    }

    @GetMapping
    public FeatureFlagsResponse getFeatureFlags() {
        return new FeatureFlagsResponse(featureProperties.isAnonymousQueueEnabled());
    }

    public record FeatureFlagsResponse(boolean anonymousQueueEnabled) {}
}
