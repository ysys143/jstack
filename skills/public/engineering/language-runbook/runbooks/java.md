# Java runbook

Language layer for Maven and Gradle projects. Load `runbooks/spring.md` with it
when `org.springframework.boot` is a dependency.

## Project commands

Use the wrapper the project ships: `./mvnw` when `mvnw` exists, `./gradlew` when
`gradlew` exists, otherwise `mvn` or `gradle`. Read the build file for the checks
it binds: `maven-compiler-plugin` `<compilerArgs>`, Error Prone, SpotBugs,
Checkstyle or Spotless plugins in `pom.xml`, and `plugins {}` and
`tasks.withType<JavaCompile>` in `build.gradle(.kts)`.

Maven: `./mvnw verify` compiles, tests and runs every check bound to the
lifecycle. Gradle: `./gradlew check` runs tests and the checks wired into it.
Run them before claiming done.

## Rules

### java.bigdecimal-compare

- **Rule:** Compare `BigDecimal` values with `compareTo(other) == 0`, not `equals`.
- **Why:** `equals` also compares scale, so `2.0` and `2.00` are not equal under it.
- **Check:** lint: Error Prone `BigDecimalEquals` (warning, on by default).
- **Source:** https://errorprone.info/bugpattern/BigDecimalEquals

### java.bigdecimal-from-string

- **Rule:** Build a `BigDecimal` from a `String` or with `BigDecimal.valueOf(double)`, never with `new BigDecimal(double)`.
- **Why:** The `double` constructor captures the binary approximation, so `new BigDecimal(0.1)` is not 0.1.
- **Check:** lint: Error Prone `BigDecimalLiteralDouble`; SpotBugs `DMI_BIGDECIMAL_CONSTRUCTED_FROM_DOUBLE`.
- **Source:** https://errorprone.info/bugpattern/BigDecimalLiteralDouble · https://spotbugs.readthedocs.io/en/latest/bugDescriptions.html

### java.explicit-charset

- **Rule:** Pass an explicit `Charset` such as `StandardCharsets.UTF_8` to `String.getBytes`, `new String(byte[])`, `InputStreamReader`, `OutputStreamWriter`, `FileReader` and `FileWriter`.
- **Why:** The overloads without a charset use the platform default, which can differ between JVM executions.
- **Check:** lint: Error Prone `DefaultCharset` (warning, on by default).
- **Source:** https://errorprone.info/bugpattern/DefaultCharset

### java.restore-interrupt

- **Rule:** When you catch `InterruptedException` and do not rethrow it, call `Thread.currentThread().interrupt()` before leaving the handler.
- **Why:** A method that throws `InterruptedException` clears the interrupt status, so swallowing it loses the request to stop.
- **Check:** search: `rg -n -A4 'catch \(InterruptedException' -g '*.java'` and confirm each handler rethrows or re-interrupts.
- **Source:** https://docs.oracle.com/javase/tutorial/essential/concurrency/interrupt.html

### java.lint-werror

- **Rule:** Compile with `-Xlint:all -Werror` set in the build file, excluding only the lint keys the project documents.
- **Why:** javac warnings such as unchecked conversions and deprecated calls never fail a build by default, so they pile up unread.
- **Check:** flag: `-Xlint:all -Werror` in `maven-compiler-plugin` `<compilerArgs>` or Gradle `options.compilerArgs`.
- **Source:** https://docs.oracle.com/en/java/javase/21/docs/specs/man/javac.html

## Links

- [Java test procedure (test-driven-development)](../../tdd/langs/java.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
