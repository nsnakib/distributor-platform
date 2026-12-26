package com.distributor.platform.portal.api;

import com.distributor.platform.common.crud.Http;
import com.distributor.platform.common.web.Page;
import com.distributor.platform.portal.application.PortalInboxService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.node.ObjectNode;

/** The retailer's own notifications, rendered in their language. */
@RestController
@RequestMapping("/api/v1/portal/notifications")
class PortalNotificationController {

  private final PortalInboxService inbox;

  PortalNotificationController(PortalInboxService inbox) {
    this.inbox = inbox;
  }

  @GetMapping
  Page<ObjectNode> list(HttpServletRequest request) {
    return inbox.list(Http.params(request), LocaleContextHolder.getLocale());
  }
}
