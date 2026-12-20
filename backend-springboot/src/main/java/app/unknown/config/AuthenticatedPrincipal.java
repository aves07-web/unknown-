package app.unknown.config;

import java.util.UUID;

public record AuthenticatedPrincipal(
        UUID userId,
        String role,
        int sessionEpoch,
        UUID deviceSessionId) {}
