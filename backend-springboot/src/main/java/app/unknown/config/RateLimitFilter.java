package app.unknown.config;

import app.unknown.common.ApiErrorResponse;
import app.unknown.common.DomainErrorCode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.bucket4j.ConsumptionProbe;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Instant;
import java.util.concurrent.TimeUnit;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private final RateLimitService rateLimitService;
    private final RateLimitProperties props;
    private final ObjectMapper objectMapper;

    public RateLimitFilter(
            RateLimitService rateLimitService,
            RateLimitProperties props,
            ObjectMapper objectMapper) {
        this.rateLimitService = rateLimitService;
        this.props = props;
        this.objectMapper = objectMapper;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain)
            throws ServletException, IOException {

        String path = request.getRequestURI();
        if (!props.isEnabled() || path.startsWith("/actuator/") || path.startsWith("/ws")) {
            filterChain.doFilter(request, response);
            return;
        }

        String actorKey = resolveActorKey(request);
        String bucketKey;
        int limit;

        if (path.startsWith("/api/v1/auth/")) {
            bucketKey = "rl:auth:" + actorKey;
            limit = props.authRequestsPerMinute();
        } else if (path.startsWith("/api/v1/chat/") && "POST".equalsIgnoreCase(request.getMethod())) {
            bucketKey = "rl:chat:" + actorKey;
            limit = props.chatMessagesPerMinute();
        } else {
            bucketKey = "rl:api:" + actorKey;
            limit = props.apiRequestsPerMinute();
        }

        ConsumptionProbe probe = rateLimitService.tryConsume(bucketKey, limit);
        response.setHeader("X-Rate-Limit-Remaining", String.valueOf(probe.getRemainingTokens()));

        if (!probe.isConsumed()) {
            long retryAfter = Math.max(1, TimeUnit.NANOSECONDS.toSeconds(probe.getNanosToWaitForRefill()));
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.setHeader("Retry-After", String.valueOf(retryAfter));
            var body = new ApiErrorResponse(
                    DomainErrorCode.RATE_LIMITED.name(),
                    "Too many requests. Please wait a moment and try again.",
                    null,
                    (int) retryAfter,
                    Instant.now());
            objectMapper.writeValue(response.getWriter(), body);
            return;
        }

        filterChain.doFilter(request, response);
    }

    private String resolveActorKey(HttpServletRequest request) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof AuthenticatedPrincipal principal) {
            return "u:" + principal.userId();
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return "ip:" + forwarded.split(",")[0].trim();
        }
        return "ip:" + request.getRemoteAddr();
    }
}
