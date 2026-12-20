package app.unknown.config;

import app.unknown.modules.identity.UserEntity;
import app.unknown.modules.identity.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    private final UserRepository userRepository;

    public JwtAuthenticationFilter(JwtService jwtService, UserRepository userRepository) {
        this.jwtService = jwtService;
        this.userRepository = userRepository;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain)
            throws ServletException, IOException {

        String header = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7).trim();
            AuthenticatedPrincipal parsed = jwtService.parseAndVerify(token);
            if (parsed != null) {
                UserEntity user = userRepository.findById(parsed.userId()).orElse(null);
                if (user != null
                        && !"SUSPENDED".equals(user.getStatus())
                        && !"DELETION_REQUESTED".equals(user.getStatus())
                        && user.getSessionEpoch() == parsed.sessionEpoch()) {
                    var authority = new SimpleGrantedAuthority("ROLE_" + user.getRole());
                    var auth = new UsernamePasswordAuthenticationToken(
                            parsed, null, List.of(authority));
                    SecurityContextHolder.getContext().setAuthentication(auth);
                }
            }
        }

        filterChain.doFilter(request, response);
    }
}
