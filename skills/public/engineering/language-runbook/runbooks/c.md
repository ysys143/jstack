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

## Moved to lint setup

These rule IDs moved to the C section of the lint setup reference on
2026-12-15, because a compiler flag, sanitizer or clang-tidy check enforces each
of them: `c.warnings-as-errors`, `c.signed-overflow-precheck`,
`c.literal-format`, `c.realloc-temporary`, `c.check-library-errors`.

## Links

- [C test procedure (test-driven-development)](../../tdd/langs/c.md)
- [Lint rule setup (repository-setup)](../../setup/references/lint-setup.md)
- [C lints and flags (repository-setup lint setup)](../../setup/references/lint-setup.md#c)
