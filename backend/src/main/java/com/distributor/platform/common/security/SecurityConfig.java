package com.distributor.platform.common.security;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.ErrorCode;
import com.distributor.platform.common.error.ProblemWriter;
import com.distributor.platform.common.tenant.HostResolver;
import com.distributor.platform.common.tenant.TenantDirectory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;
import org.springframework.security.web.header.writers.CrossOriginOpenerPolicyHeaderWriter.CrossOriginOpenerPolicy;
import org.springframework.security.web.header.writers.CrossOriginResourcePolicyHeaderWriter.CrossOriginResourcePolicy;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;

/**
 * Stateless security: host-resolved tenant, Origin rule, bearer tokens, method-level permission
 * checks on every application service (API design 4.1). CSRF for the two cookie-authenticated
 * endpoints is checked in the auth controller (double submit, API design 3.3).
 */
@Configuration(proxyBeanMethods = false)
@EnableMethodSecurity
public class SecurityConfig {

  /** Anonymous endpoints (API design 6.2); everything else requires a valid token. */
  static final String[] PUBLIC = {
    "/api/v1/meta/version",
    "/api/v1/auth/login",
    "/api/v1/auth/otp/request",
    "/api/v1/auth/otp/verify",
    "/api/v1/auth/refresh",
    "/api/v1/auth/logout",
    "/api/v1/auth/password-reset/request",
    "/api/v1/auth/password-reset/confirm",
    "/api/v1/auth/invitations/preview",
    "/api/v1/auth/invitations/accept",
    "/api/v1/portal/auth/otp/request",
    "/api/v1/portal/auth/otp/verify",
    "/api/v1/platform/auth/login",
    "/.well-known/jwks.json",
    "/actuator/health",
    "/actuator/health/**",
    "/actuator/info",
    "/error"
  };

  @Bean
  SecurityFilterChain api(
      HttpSecurity http,
      HostResolver hosts,
      TenantDirectory directory,
      TokenService tokens,
      SessionValidator sessions,
      RateLimiter rateLimiter,
      ProblemWriter problems)
      throws Exception {
    http.csrf(c -> c.disable())
        .cors(c -> c.disable())
        .httpBasic(c -> c.disable())
        .formLogin(c -> c.disable())
        .logout(c -> c.disable())
        .requestCache(c -> c.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .headers(h ->
            h.contentSecurityPolicy(
                    c -> c.policyDirectives("default-src 'none'; frame-ancestors 'none'"))
                .httpStrictTransportSecurity(
                    hsts -> hsts.includeSubDomains(true).maxAgeInSeconds(31_536_000))
                .referrerPolicy(r -> r.policy(ReferrerPolicy.NO_REFERRER))
                .permissionsPolicyHeader(p -> p.policy("geolocation=(), camera=(), microphone=()"))
                .crossOriginOpenerPolicy(c -> c.policy(CrossOriginOpenerPolicy.SAME_ORIGIN))
                .crossOriginResourcePolicy(c -> c.policy(CrossOriginResourcePolicy.SAME_SITE)))
        .authorizeHttpRequests(a ->
            a.requestMatchers(PUBLIC)
                .permitAll()
                .requestMatchers("/actuator/**")
                .denyAll()
                .anyRequest()
                .authenticated())
        .exceptionHandling(e ->
            e.authenticationEntryPoint((request, response, ex) ->
                    problems.write(new ApiException(ErrorCode.AUTH_REQUIRED), request, response))
                .accessDeniedHandler((request, response, ex) ->
                    problems.write(
                        new ApiException(ErrorCode.PERMISSION_DENIED), request, response)))
        .addFilterBefore(
            new TenantResolutionFilter(hosts, directory, problems),
            AnonymousAuthenticationFilter.class)
        .addFilterBefore(new BodyLimitFilter(problems), AnonymousAuthenticationFilter.class)
        .addFilterBefore(new OriginFilter(problems), AnonymousAuthenticationFilter.class)
        .addFilterBefore(
            new BearerTokenFilter(tokens, sessions, rateLimiter, problems),
            AnonymousAuthenticationFilter.class);
    return http.build();
  }
}
