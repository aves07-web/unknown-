package app.unknown.common;

import java.time.Instant;
import java.util.List;

public record ApiErrorResponse(
        String code,
        String message,
        String field,
        Integer retryAfterSeconds,
        Instant timestamp) {

    public static ApiErrorResponse of(DomainException ex) {
        return new ApiErrorResponse(
                ex.getCode().name(),
                ex.getMessage(),
                ex.getField(),
                ex.getRetryAfterSeconds(),
                Instant.now());
    }

    public static ApiErrorResponse validation(String message, String field) {
        return new ApiErrorResponse(
                DomainErrorCode.VALIDATION_ERROR.name(),
                message,
                field,
                null,
                Instant.now());
    }
}
