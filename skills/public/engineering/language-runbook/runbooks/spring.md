# Spring runbook

Framework layer, loaded with `runbooks/java.md` when `org.springframework.boot`
is a dependency.

## Project commands

Use the commands `runbooks/java.md` finds. Spring Boot projects usually add
`spring-boot:run` (Maven) or `bootRun` (Gradle) to start the app, and
`@SpringBootTest` or slice tests (`@DataJpaTest`, `@WebMvcTest`) that need the
test profile in `src/test/resources`. Read `application.properties` or
`application.yml` before changing configuration.

## Rules

### spring.transactional-self-invocation

- **Rule:** Put `@Transactional` on a method that another bean calls; do not rely on it for a call from the same class (`this.save()`).
- **Why:** In the default proxy mode only calls that come through the proxy are intercepted, so a self-invoked `@Transactional` method runs without a transaction.
- **Check:** test: an integration test that fails after a write and asserts the write was rolled back.
- **Source:** https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html

### spring.rollback-checked

- **Rule:** When a transactional method can throw a checked exception that must undo its writes, declare it with `@Transactional(rollbackFor = ...)`.
- **Why:** By default only `RuntimeException` and `Error` roll back, so a checked exception commits the partial work.
- **Check:** test: a test that throws the checked exception after a write and asserts the write is gone.
- **Source:** https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/rolling-back.html

### spring.constructor-injection

- **Rule:** Inject required dependencies through the constructor into `final` fields; do not put `@Autowired` on fields.
- **Why:** Field injection hides required dependencies, permits half-built objects, and needs reflection or a Spring context in unit tests.
- **Check:** search: `rg -n -A1 '@Autowired' -g '*.java'` and flag each one followed by a field declaration.
- **Source:** https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html

### spring.fetch-associations

- **Rule:** When the caller of a query reads a lazy association of each result, fetch it in that query with `JOIN FETCH` or `@EntityGraph(attributePaths = ...)`.
- **Why:** Otherwise every result triggers one more select (N+1), which tests on two-row fixtures do not show.
- **Check:** test: set `spring.jpa.properties.hibernate.generate_statistics=true` in the test profile and assert the statement count from `SessionFactory.getStatistics()` for the call.
- **Source:** https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html · https://docs.jboss.org/hibernate/orm/6.6/userguide/html_single/Hibernate_User_Guide.html#statistics

### spring.open-in-view-off

- **Rule:** Set `spring.jpa.open-in-view=false` and load what a response needs inside the service's transaction.
- **Why:** It is on by default, so lazy loading still succeeds while the response is written and hides N+1 queries and transaction-boundary mistakes.
- **Check:** search: `rg -n 'open-in-view' src/main/resources`; Spring Boot logs `spring.jpa.open-in-view is enabled by default` at startup until it is set.
- **Source:** https://docs.spring.io/spring-boot/appendix/application-properties/index.html · https://docs.spring.io/spring-boot/reference/data/sql.html

### spring.jakarta-namespace

- **Rule:** On Spring Boot 3 or later, import `jakarta.persistence`, `jakarta.validation` and `jakarta.servlet`, not their `javax` counterparts.
- **Why:** Boot 3 moved to Jakarta EE, which uses `jakarta` packages, and code written from older examples still imports `javax`.
- **Check:** search: `rg -n 'import javax\.(persistence|validation|servlet)' -g '*.java'`.
- **Source:** https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-3.0-Migration-Guide

### spring.security-filter-chain

- **Rule:** Configure Spring Security by declaring a `SecurityFilterChain` bean that uses `authorizeHttpRequests`; do not extend `WebSecurityConfigurerAdapter` or call `authorizeRequests`.
- **Why:** The adapter was deprecated in Spring Security 5.7 and is absent from 6.0, and the reference replaces `authorizeRequests` with `authorizeHttpRequests`.
- **Check:** search: `rg -n 'WebSecurityConfigurerAdapter|authorizeRequests\(' -g '*.java' -g '*.kt'`.
- **Source:** https://docs.spring.io/spring-security/reference/servlet/authorization/authorize-http-requests.html · https://spring.io/blog/2022/02/21/spring-security-without-the-websecurityconfigureradapter

## Links

- [Java test procedure (test-driven-development)](../../tdd/langs/java.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
