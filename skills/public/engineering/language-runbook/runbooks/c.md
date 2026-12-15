# C runbook

Language layer for C projects built with CMake, Meson, Autotools, or a
`Makefile` beside `*.c` sources. A mixed C/C++ tree is a question for the user.

## Project commands

Use the project's build system and its own targets:

- CMake: `cmake -S . -B build && cmake --build build && ctest --test-dir build`.
- Meson: `meson setup build && meson compile -C build && meson test -C build`.
- Autotools: `./configure && make && make check`.
- Plain `Makefile`: read it for `all`, `test` or `check` targets and the `CFLAGS` it sets.

Read the CI workflow for the flags and sanitizer builds it uses. Run the build
and tests before claiming done.

## Rules

### c.warnings-as-errors

- **Rule:** Build with `-Wall -Wextra -Werror` set in the project's build files, not only on a local command line.
- **Why:** Warnings for implicit declarations, sign comparisons and format mismatches point at real bugs, and they never stop a build by default.
- **Check:** flag: `-Wall -Wextra -Werror`.
- **Source:** https://gcc.gnu.org/onlinedocs/gcc/Warning-Options.html

### c.sanitized-tests

- **Rule:** Run the test suite in a build compiled with `-fsanitize=address,undefined -fno-omit-frame-pointer -g`.
- **Why:** Out-of-bounds writes, use-after-free and signed overflow usually corrupt memory silently; the sanitizers turn them into failing tests.
- **Check:** test: the test target built and run with `-fsanitize=address,undefined`.
- **Source:** https://gcc.gnu.org/onlinedocs/gcc/Instrumentation-Options.html · https://clang.llvm.org/docs/AddressSanitizer.html · https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html

### c.bounded-strings

- **Rule:** Do not use `strcpy`, `strcat`, `sprintf` or `gets`; write strings with `snprintf` and treat a return value at or above the buffer size as truncation.
- **Why:** The unbounded functions write past the destination whenever the source is longer than the space left.
- **Check:** search: `rg -n '\b(strcpy|strcat|sprintf|gets)\s*\(' -g '*.c' -g '*.h'`.
- **Source:** https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/characters-and-strings-str/str31-c/

### c.checked-size-arithmetic

- **Rule:** Check size arithmetic such as `count * size` for overflow before allocating or indexing, with `ckd_mul` and `ckd_add` (C23) or `__builtin_mul_overflow` and `__builtin_add_overflow`.
- **Why:** Unsigned arithmetic wraps to a small value, so the allocation succeeds and later writes run past it.
- **Check:** test: tests that pass counts near `SIZE_MAX`; flag: Clang `-fsanitize=unsigned-integer-overflow`, which `-fsanitize=undefined` does not include.
- **Source:** https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/integers-int/int30-c/ · https://gcc.gnu.org/onlinedocs/gcc/Integer-Overflow-Builtins.html

### c.signed-overflow-precheck

- **Rule:** Test for signed overflow before the operation (`a > INT_MAX - b`) or with a checked builtin; never by inspecting the result (`a + b < a`).
- **Why:** Signed overflow is undefined behavior, so the compiler may delete a check that runs after it.
- **Check:** flag: `-fsanitize=signed-integer-overflow`, included in `-fsanitize=undefined`.
- **Source:** https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/integers-int/int32-c/ · https://clang.llvm.org/docs/UndefinedBehaviorSanitizer.html

### c.literal-format

- **Rule:** Pass a string literal as the format argument of `printf`-family calls, and print external text through `"%s"`.
- **Why:** A format string from input can read or write memory through conversions such as `%x` and `%n`.
- **Check:** flag: `-Wformat -Wformat-security`, or `-Wformat=2`.
- **Source:** https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/input-output-fio/fio30-c/ · https://gcc.gnu.org/onlinedocs/gcc/Warning-Options.html

### c.realloc-temporary

- **Rule:** Assign the result of `realloc` to a temporary and replace the original pointer only after checking it for `NULL`.
- **Why:** When `realloc` fails it returns a null pointer and keeps the old block, so `p = realloc(p, n)` loses the only pointer to it.
- **Check:** lint: clang-tidy `bugprone-suspicious-realloc-usage`.
- **Source:** https://clang.llvm.org/extra/clang-tidy/checks/bugprone/suspicious-realloc-usage.html

### c.check-library-errors

- **Rule:** Check the return value of every standard library call that reports failure, including `malloc`, `fopen`, `fread`, `fwrite` and `fclose`.
- **Why:** An unchecked failure turns into a null dereference or silently lost data far from its cause.
- **Check:** lint: clang-tidy `cert-err33-c`.
- **Source:** https://cmu-sei.github.io/secure-coding-standards/sei-cert-c-coding-standard/rules/error-handling-err/err33-c/

## Links

- [C test procedure (test-driven-development)](../../tdd/langs/c.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
