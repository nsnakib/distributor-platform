package com.distributor.platform.portal.application;

import com.distributor.platform.common.web.Page;
import com.distributor.platform.reporting.application.NotificationService;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Service;
import tools.jackson.databind.node.ObjectNode;

/** The retailer's own in-app notifications (any signed-in portal user). */
@Service
public class PortalInboxService {

  private final NotificationService notifications;

  public PortalInboxService(NotificationService notifications) {
    this.notifications = notifications;
  }

  public Page<ObjectNode> list(Map<String, String> params, Locale locale) {
    Portal.retailerId();
    return notifications.list(params, locale);
  }
}
