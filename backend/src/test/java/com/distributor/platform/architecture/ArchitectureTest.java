package com.distributor.platform.architecture;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noFields;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.RestController;

/**
 * BE-0.02: layers inside each module and the boundaries between modules (engineering standards 2).
 */
@AnalyzeClasses(
    packages = "com.distributor.platform",
    importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {

  private static final String ROOT = "com.distributor.platform";

  @ArchTest
  static final ArchRule domainIsPure =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".(*).domain..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(
              ROOT + ".(*).application..", ROOT + ".(*).api..", ROOT + ".(*).infrastructure..")
          .because("the domain layer depends on nothing but common");

  @ArchTest
  static final ArchRule applicationDoesNotKnowTheWeb =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".(*).application..")
          .should()
          .dependOnClassesThat()
          .resideInAPackage(ROOT + ".(*).api..");

  @ArchTest
  static final ArchRule infrastructureDoesNotKnowTheWeb =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".(*).infrastructure..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(ROOT + ".(*).api..", ROOT + ".(*).application..");

  @ArchTest
  static final ArchRule commonDependsOnNoModule =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".common..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(ROOT + ".auth..", ROOT + ".console..", ROOT + ".devseed..");

  @ArchTest
  static final ArchRule authDoesNotDependOnTheConsole =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".auth..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(ROOT + ".console..", ROOT + ".devseed..");

  @ArchTest
  static final ArchRule modulesMeetOnlyThroughApplicationServices =
      noClasses()
          .that()
          .resideInAPackage(ROOT + ".console..")
          .should()
          .dependOnClassesThat()
          .resideInAnyPackage(ROOT + ".auth.api..", ROOT + ".auth.infrastructure..");

  @ArchTest
  static final ArchRule controllersLiveInApi =
      classes()
          .that()
          .areAnnotatedWith(RestController.class)
          .should()
          .resideInAnyPackage(
              ROOT + ".(*).api..", ROOT + ".common.web..", ROOT + ".common.security..");

  @ArchTest
  static final ArchRule constructorInjectionOnly =
      noFields()
          .should()
          .beAnnotatedWith(Autowired.class)
          .because("dependencies are constructor parameters");

  @ArchTest
  static final ArchRule noWallClock =
      noClasses()
          .should()
          .callMethod(java.time.Instant.class, "now")
          .orShould()
          .callMethod(java.time.LocalDate.class, "now")
          .orShould()
          .callMethod(java.time.OffsetDateTime.class, "now")
          .because("time comes from the injected Clock so tests control it");
}
