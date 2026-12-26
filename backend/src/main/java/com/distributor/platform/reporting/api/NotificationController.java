package com.distributor.platform.reporting.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.reporting.application.NotificationService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;
import java.util.UUID;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/** The caller's own notifications (API design 6.16). */
@RestController
@RequestMapping("/api/v1/notifications")
class NotificationController {

  private final NotificationService notifications;
  private final JsonMapper json;

  NotificationController(NotificationService notifications, JsonMapper json) {
    this.notifications = notifications;
    this.json = json;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    Locale locale = LocaleContextHolder.getLocale();
    return notifications.list(Http.params(request), locale);
  }

  @GetMapping("/unread-count")
  ObjectNode unreadCount() {
    return json.createObjectNode().put("count", notifications.unreadCount());
  }

  @PostMapping("/{id}/read")
  ResponseEntity<Void> read(@PathVariable UUID id) {
    notifications.markRead(id);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/read-all")
  ObjectNode readAll() {
    return json.createObjectNode().put("marked", notifications.markAllRead());
  }
}
