package app.unknown.common;

import org.springframework.http.HttpStatus;

public class DomainException extends RuntimeException {

    private final DomainErrorCode code;
    private final HttpStatus httpStatus;
    private final String field;
    private final Integer retryAfterSeconds;

    public DomainException(DomainErrorCode code, HttpStatus httpStatus, String message) {
        this(code, httpStatus, message, null, null);
    }

    public DomainException(
            DomainErrorCode code,
            HttpStatus httpStatus,
            String message,
            String field,
            Integer retryAfterSeconds) {
        super(message);
        this.code = code;
        this.httpStatus = httpStatus;
        this.field = field;
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public DomainErrorCode getCode() {
        return code;
    }

    public HttpStatus getHttpStatus() {
        return httpStatus;
    }

    public String getField() {
        return field;
    }

    public Integer getRetryAfterSeconds() {
        return retryAfterSeconds;
    }
}
