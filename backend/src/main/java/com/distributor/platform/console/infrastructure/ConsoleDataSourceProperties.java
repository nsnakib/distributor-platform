package com.distributor.platform.console.infrastructure;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Connection to this cell's database as the platform_console role (database design 3.2). */
@ConfigurationProperties("app.console-datasource")
public record ConsoleDataSourceProperties(String url, String username, String password) {}
