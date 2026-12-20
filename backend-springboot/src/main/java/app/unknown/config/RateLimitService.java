package app.unknown.config;

import io.github.bucket4j.Bandwidth;
import io.github.bucket4j.Bucket;
import io.github.bucket4j.BucketConfiguration;
import io.github.bucket4j.ConsumptionProbe;
import io.github.bucket4j.distributed.ExpirationAfterWriteStrategy;
import io.github.bucket4j.distributed.proxy.ProxyManager;
import io.github.bucket4j.redis.lettuce.cas.LettuceBasedProxyManager;
import io.lettuce.core.RedisClient;
import io.lettuce.core.RedisURI;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.codec.ByteArrayCodec;
import io.lettuce.core.codec.RedisCodec;
import io.lettuce.core.codec.StringCodec;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.data.redis.RedisProperties;
import org.springframework.stereotype.Service;

@Service
public class RateLimitService {

    private static final Logger log = LoggerFactory.getLogger(RateLimitService.class);

    private final RateLimitProperties rateLimitProperties;
    private final ProxyManager<String> redisProxyManager;
    private final RedisClient redisClient;
    private final StatefulRedisConnection<String, byte[]> redisConnection;
    private final Map<String, Bucket> localFallbackBuckets = new ConcurrentHashMap<>();

    public RateLimitService(RateLimitProperties rateLimitProperties, RedisProperties redisProperties) {
        this.rateLimitProperties = rateLimitProperties;

        ProxyManager<String> proxy = null;
        RedisClient client = null;
        StatefulRedisConnection<String, byte[]> conn = null;

        if (rateLimitProperties.isEnabled() && rateLimitProperties.isRedisBacked()) {
            try {
                RedisURI.Builder uriBuilder = RedisURI.builder()
                        .withHost(redisProperties.getHost() != null ? redisProperties.getHost() : "localhost")
                        .withPort(redisProperties.getPort() > 0 ? redisProperties.getPort() : 6379)
                        .withTimeout(Duration.ofSeconds(2));
                if (redisProperties.getPassword() != null && !redisProperties.getPassword().isBlank()) {
                    uriBuilder.withPassword(redisProperties.getPassword().toCharArray());
                }
                client = RedisClient.create(uriBuilder.build());
                conn = client.connect(RedisCodec.of(StringCodec.UTF8, ByteArrayCodec.INSTANCE));
                proxy = LettuceBasedProxyManager.builderFor(conn)
                        .withExpirationStrategy(
                                ExpirationAfterWriteStrategy.basedOnTimeForRefillingBucketUpToMax(
                                        Duration.ofMinutes(5)))
                        .build();
            } catch (Exception ex) {
                log.warn("Redis Bucket4j unavailable at startup ({}); using in-memory Bucket4j fallback.",
                        ex.getMessage());
                if (conn != null) conn.close();
                if (client != null) client.shutdown();
                client = null;
                conn = null;
            }
        }

        this.redisClient = client;
        this.redisConnection = conn;
        this.redisProxyManager = proxy;
    }

    public ConsumptionProbe tryConsume(String key, int limitPerMinute) {
        if (!rateLimitProperties.isEnabled()) {
            return ConsumptionProbe.consumed(limitPerMinute, 0);
        }

        Supplier<BucketConfiguration> configSupplier = () -> BucketConfiguration.builder()
                .addLimit(Bandwidth.builder()
                        .capacity(limitPerMinute)
                        .refillGreedy(limitPerMinute, Duration.ofMinutes(1))
                        .build())
                .build();

        if (redisProxyManager != null) {
            try {
                Bucket bucket = redisProxyManager.builder().build(key, configSupplier);
                return bucket.tryConsumeAndReturnRemaining(1);
            } catch (Exception ex) {
                log.debug("Redis rate-limit probe fallback triggered: {}", ex.getMessage());
            }
        }

        Bucket localBucket = localFallbackBuckets.computeIfAbsent(key, ignored ->
                Bucket.builder()
                        .addLimit(Bandwidth.builder()
                                .capacity(limitPerMinute)
                                .refillGreedy(limitPerMinute, Duration.ofMinutes(1))
                                .build())
                        .build());
        return localBucket.tryConsumeAndReturnRemaining(1);
    }

    @PreDestroy
    public void shutdown() {
        if (redisConnection != null) {
            redisConnection.close();
        }
        if (redisClient != null) {
            redisClient.shutdown();
        }
    }
}
