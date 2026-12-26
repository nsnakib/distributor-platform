package com.distributor.platform.console.api;

import com.distributor.platform.common.error.ApiException;
import com.distributor.platform.common.error.FieldError;
import com.distributor.platform.common.security.CurrentUsers;
import com.distributor.platform.common.web.Limits;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.common.web.RequestIds;
import com.distributor.platform.console.application.PlatformAuthService;
import com.distributor.platform.console.application.TenantService;
import com.distributor.platform.console.application.TenantView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Platform console API on the console host only (API design 6.1, BE-1.06). */
@RestController
@Validated
@RequestMapping("/api/v1/platform")
public class PlatformController {

  record LoginRequest(
      @NotBlank @Email @Size(max = 254) String email,
      @NotBlank @Size(max = 200) String password,
      @NotNull @Pattern(regexp = "^[0-9]{6}$") String totp) {}

  record CreateTenantRequest(
      @NotNull @Pattern(regexp = "^[a-z][a-z0-9-]{2,30}$") String slug,
      @NotBlank @Size(max = 200) String name,
      @NotNull @Pattern(regexp = "^[A-Z]{2}$") String country,
      @NotBlank @Size(max = 64) String timeZone,
      @NotNull @Pattern(regexp = "^[A-Z]{3}$") String currency,
      @Nullable @Pattern(regexp = "^(en|bn)$") String locale,
      @NotNull @Pattern(regexp = "^(TRIAL|STANDARD|ENTERPRISE)$") String plan,
      @NotBlank @Email @Size(max = 254) String ownerEmail,
      @NotBlank @Size(max = 200) String ownerName) {}

  private final PlatformAuthService auth;
  private final TenantService tenants;

  PlatformController(PlatformAuthService auth, TenantService tenants) {
    this.auth = auth;
    this.tenants = tenants;
  }

  @PostMapping("/auth/login")
  PlatformAuthService.PlatformSession login(
      @Valid @RequestBody LoginRequest body, HttpServletRequest request) {
    return auth.login(body.email(), body.password(), body.totp(), request.getRemoteAddr());
  }

  @GetMapping("/tenants")
  Page<TenantView> list(
      @RequestParam(required = false)
          @Nullable
          @Pattern(regexp = "^(PROVISIONING|ACTIVE|SUSPENDED|CLOSED)$")
          String status,
      @RequestParam(required = false) @Nullable @Size(max = 100) String q,
      @RequestParam(required = false) @Nullable Integer limit,
      @RequestParam(required = false) @Nullable String cursor) {
    return tenants.list(status, q, Limits.pageSize(limit), cursor);
  }

  @GetMapping("/tenants/{id}")
  TenantView get(@PathVariable UUID id) {
    return tenants.get(id);
  }

  @PostMapping("/tenants")
  ResponseEntity<TenantView> create(
      @RequestHeader("Idempotency-Key") String idempotencyKey,
      @Valid @RequestBody CreateTenantRequest body,
      HttpServletRequest request) {
    try {
      UUID.fromString(idempotencyKey);
    } catch (IllegalArgumentException e) {
      throw ApiException.validation(
          FieldError.atParameter("Idempotency-Key", "INVALID_VALUE", "Must be a UUID."));
    }
    TenantService.Created created =
        tenants.create(
            new TenantService.NewTenant(
                body.slug(),
                body.name(),
                body.country(),
                body.timeZone(),
                body.currency(),
                body.locale(),
                body.plan(),
                body.ownerEmail(),
                body.ownerName()),
            idempotencyKey,
            CurrentUsers.require(),
            request.getRemoteAddr(),
            RequestIds.current(request));
    TenantView tenant = created.tenant();
    return ResponseEntity.status(HttpStatus.ACCEPTED)
        .location(URI.create("/api/v1/platform/tenants/" + tenant.id()))
        .body(tenant);
  }
}
