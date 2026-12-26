import net.ltgt.gradle.errorprone.CheckSeverity
import net.ltgt.gradle.errorprone.errorprone

plugins {
    java
    alias(libs.plugins.spring.boot)
    alias(libs.plugins.dependency.management)
    alias(libs.plugins.spotless)
    alias(libs.plugins.errorprone)
    jacoco
}

group = "com.distributor"
version = "0.1.0"

java {
    toolchain { languageVersion = JavaLanguageVersion.of(25) }
}

repositories { mavenCentral() }

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-security")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-mail")
    implementation("org.springframework.boot:spring-boot-starter-restclient")
    implementation(libs.nimbus.jose.jwt)
    implementation(libs.bouncycastle)
    implementation(libs.libphonenumber)
    implementation(libs.bucket4j)
    implementation(libs.uuid.generator)
    implementation(libs.shedlock.spring)
    implementation(libs.shedlock.jdbc)
    implementation(libs.totp)
    implementation(libs.caffeine)
    implementation(libs.jspecify)
    runtimeOnly("org.postgresql:postgresql")
    runtimeOnly("io.micrometer:micrometer-registry-prometheus")

    errorprone(libs.errorprone.core)
    errorprone(libs.nullaway)

    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.springframework.boot:spring-boot-testcontainers")
    testImplementation("org.testcontainers:testcontainers-postgresql")
    testImplementation("org.testcontainers:testcontainers-junit-jupiter")
    testImplementation("org.flywaydb:flyway-core")
    testImplementation("org.flywaydb:flyway-database-postgresql")
    testImplementation(libs.archunit)
    testImplementation(libs.jqwik)
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<JavaCompile>().configureEach {
    options.encoding = "UTF-8"
    options.compilerArgs.addAll(listOf("-parameters", "-Xlint:all,-processing,-serial", "-Werror"))
    options.errorprone {
        disableWarningsInGeneratedCode = true
        check("NullAway", if (name == "compileJava") CheckSeverity.ERROR else CheckSeverity.OFF)
        option("NullAway:AnnotatedPackages", "com.distributor.platform")
        option("NullAway:ExcludedFieldAnnotations", "jakarta.persistence.Id,jakarta.persistence.Version")
        // Spring's own nullness is JSpecify-annotated from Framework 7.
        option("NullAway:JSpecifyMode", "true")
    }
}

tasks.test {
    useJUnitPlatform()
    jvmArgs("-XX:+EnableDynamicAgentLoading")
    systemProperty("user.timezone", "UTC")
    finalizedBy(tasks.jacocoTestReport)
}

tasks.jacocoTestReport { dependsOn(tasks.test) }

spotless {
    java {
        target("src/**/*.java")
        googleJavaFormat()
        removeUnusedImports()
        trimTrailingWhitespace()
        endWithNewline()
    }
}

tasks.named("check") { dependsOn("spotlessCheck") }

springBoot {
    buildInfo()
}

tasks.bootJar {
    archiveFileName.set("distributor-platform.jar")
}

// OpenAPI contract: export for consumers, and the baseline the breaking-change test compares to.
tasks.register<Copy>("exportOpenApi") {
    group = "documentation"
    description = "Copies the published contract to build/openapi/api-v1.yaml."
    from("src/main/resources/openapi/api-v1.yaml")
    into(layout.buildDirectory.dir("openapi"))
}

tasks.register<Copy>("refreshOpenApiBaseline") {
    group = "documentation"
    description = "Accepts the current contract as the new baseline. Do this only after a reviewed breaking change."
    from("src/main/resources/openapi/api-v1.yaml")
    into("src/test/resources/openapi")
    rename { "api-v1.baseline.yaml" }
}

tasks.named("check") { dependsOn("exportOpenApi") }
