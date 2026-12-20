package app.unknown.config;

import app.unknown.modules.identity.UserEntity;
import app.unknown.modules.identity.UserRepository;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final SecurityProperties securityProperties;
    private final JwtService jwtService;
    private final UserRepository userRepository;

    public WebSocketConfig(
            SecurityProperties securityProperties,
            JwtService jwtService,
            UserRepository userRepository) {
        this.securityProperties = securityProperties;
        this.jwtService = jwtService;
        this.userRepository = userRepository;
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic", "/queue");
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        String[] allowed = securityProperties.corsAllowedOrigins().toArray(String[]::new);
        registry.addEndpoint("/ws").setAllowedOrigins(allowed);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(new ChannelInterceptor() {
            @Override
            public Message<?> preSend(Message<?> message, MessageChannel channel) {
                StompHeaderAccessor accessor =
                        MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
                if (accessor != null && StompCommand.CONNECT.equals(accessor.getCommand())) {
                    String authHeader = accessor.getFirstNativeHeader(HttpHeaders.AUTHORIZATION);
                    if (authHeader == null || !authHeader.startsWith("Bearer ")) {
                        throw new MessagingException("Unauthorized WebSocket connection");
                    }
                    String token = authHeader.substring(7).trim();
                    AuthenticatedPrincipal parsed = jwtService.parseAndVerify(token);
                    if (parsed == null) {
                        throw new MessagingException("Invalid WebSocket token");
                    }
                    UserEntity user = userRepository.findById(parsed.userId()).orElse(null);
                    if (user == null
                            || !"ACTIVE".equals(user.getStatus())
                            || user.getSessionEpoch() != parsed.sessionEpoch()) {
                        throw new MessagingException("Account session invalid");
                    }
                    Principal principal = new UsernamePasswordAuthenticationToken(
                            parsed.userId().toString(),
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole())));
                    accessor.setUser(principal);
                } else if (accessor != null && (StompCommand.SUBSCRIBE.equals(accessor.getCommand())
                        || StompCommand.SEND.equals(accessor.getCommand()))) {
                    if (accessor.getUser() == null) {
                        throw new MessagingException("Authenticated WebSocket principal required");
                    }
                }
                return message;
            }
        });
    }
}
