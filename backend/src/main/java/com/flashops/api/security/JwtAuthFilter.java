package com.flashops.api.security;

import com.flashops.api.auth.AccessTokenService;
import com.flashops.api.auth.JwtService;
import com.flashops.api.repository.UtilisateurRepository;
import io.jsonwebtoken.Claims;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

  private final JwtService jwtService;
  private final UtilisateurRepository utilisateurs;
  private final AccessTokenService accessTokens;

  public JwtAuthFilter(
      JwtService jwtService, UtilisateurRepository utilisateurs, AccessTokenService accessTokens) {
    this.jwtService = jwtService;
    this.utilisateurs = utilisateurs;
    this.accessTokens = accessTokens;
  }

  @Override
  protected void doFilterInternal(
      HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
      throws ServletException, IOException {
    String header = request.getHeader(HttpHeaders.AUTHORIZATION);
    if (header != null && header.startsWith("Bearer ")) {
      String token = header.substring(7).trim();
      if (token.startsWith(AccessTokenService.TOKEN_PREFIX)) {
        authenticateApiToken(token);
      } else {
        authenticateJwt(token);
      }
    }
    filterChain.doFilter(request, response);
  }

  private void authenticateApiToken(String token) {
    try {
      Integer userId = accessTokens.authenticateOpaque(token);
      if (userId == null) {
        SecurityContextHolder.clearContext();
        return;
      }
      var auth = new UsernamePasswordAuthenticationToken(userId, null, java.util.List.of());
      SecurityContextHolder.getContext().setAuthentication(auth);
      // Scope check is done per-endpoint; stash raw token for controllers that need it.
    } catch (Exception ignored) {
      SecurityContextHolder.clearContext();
    }
  }

  private void authenticateJwt(String token) {
    try {
      Claims claims = jwtService.parse(token);
      int userId = jwtService.userIdFromClaims(claims);
      long tokenSessionVersion = jwtService.sessionVersionFromClaims(claims);
      var userOpt = utilisateurs.findById(userId);
      if (userOpt.isEmpty() || !userOpt.get().isActif()) {
        SecurityContextHolder.clearContext();
      } else if (userOpt.get().getVersionSession() != tokenSessionVersion) {
        SecurityContextHolder.clearContext();
      } else {
        var auth = new UsernamePasswordAuthenticationToken(userId, null, java.util.List.of());
        SecurityContextHolder.getContext().setAuthentication(auth);
      }
    } catch (Exception ignored) {
      SecurityContextHolder.clearContext();
    }
  }
}
