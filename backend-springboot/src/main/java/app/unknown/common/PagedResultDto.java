package app.unknown.common;

import java.util.List;

public record PagedResultDto<T>(
        List<T> items,
        String nextCursor,
        boolean hasMore) {}
