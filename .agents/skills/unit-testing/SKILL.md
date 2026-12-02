---
name: unit-testing
description: >
  How to write developer tests (unit, orchestration, external-orchestration)
  in this repo with Mocha + Chai, following the project's testing philosophy.
  Use whenever writing, adding, reviewing, or fixing tests for application
  code, deciding whether something needs a test, or when the user says
  "add tests", "cover this", "write a test for", or asks what a good test
  looks like — even if they don't say "unit".
---

# Developer testing (Mocha + Chai)

Source: Thomas Kottke, "2026 - A Testing Philosophy" (https://tdkottke.com/blog/002-testing/).
Developer tests must run anywhere (laptop, CI) with **no externally running
dependencies**. For tests that need a live environment, use the `e2e-testing` skill.

## Principles

1. **Value in, value out.** Names say what is tested and why it matters; a failure
   must explain *why* it failed (specific assertions, not just `to.be.ok`).
2. **Cumulative, focused tests.** Many small tests, one scenario/edge case each.
   Never one giant test asserting everything.
3. **Behavior, not implementation.** Ask "how do we expect this to behave?"
   Assert on outputs, state, and thrown errors, not on private internals.
4. **Deterministic.** Same result every run: no real clocks, randomness,
   network, or ordering assumptions unless controlled.

## Decide first: does it need a test? (the blacklist)

Skip a file only if **both** hold: this codebase has no control over the outcome,
or it does no processing. That means: libraries/static setup, config/constants/
interfaces/definitions, and barrel/registration files (`index.ts`). Everything
else gets tests. Say which files you skipped and why.

## Pick the test type

Tag every test by appending the type to its name:

```ts
const TestTypes = {
  UNIT: '[unit]',
  ORCHESTRATION: '[orchestration]',
  EXTERNAL: '[external-orchestration]'
} as const;

it(`should return an error when input is null ${TestTypes.UNIT}`, () => {});
```

### Unit (`[unit]`) — the most common
- Isolated logic using only platform-native dependencies (`Math`, `fs`, ...).
- **Exhaustive**: valid, invalid, boundary, empty/null, odd-type inputs.
- Cover happy *and* negative paths. One scenario per test, no conditionals or
  loops in the test body.
- Name = input + expected output: `should return error when input is null`,
  not `should call validateInput`.

### Orchestration (`[orchestration]`)
For functions that compose units. Test **only the coordination**, not the
units (they have their own tests):
1. the correct unit is called for the given input,
2. it receives the right arguments in the right order,
3. invalid input/branches are handled (e.g. unknown operator throws).

Prefer **spies over mocks**; stub the nested unit's return only as needed.
Do not re-assert what the unit computes.

### External orchestration (`[external-orchestration]`)
For code calling DBs, HTTP APIs, caches, child processes (e.g. ffmpeg), etc.
We verify the **data contract**, not the dependency (it's assumed tested).
- **Always mock the external call.** Never hit the real service.
- Spy to verify the **input is constructed correctly** (args, flags, payload).
- Mock **realistic response shapes** copied from docs; they double as documentation.
- Test every documented **error scenario** and that our code handles it.
- Note the API/SDK/binary version the mocks reflect in a comment.

## Conventions

- Test file sits **next to** the code: `foo.ts` → `foo.test.ts`.
- Mocha + Chai; run with the package's `npm test`. Use the repo's existing spy
  library (sinon is the standard pairing) rather than hand-rolling.
- Tests are the gate for accepting changes: new behavior ships with tests, bug
  fixes ship with a regression test that fails without the fix.
- Prefer extracting pure logic (parsing, argument building) so it is unit-testable
  without spawning processes or servers.

## Anti-patterns

- **Asserting on log messages** (`console.log` spies, logger call args). Logs are
  non-deterministic and change independently of behavior. Assert the returned
  value, persisted state, emitted event, or thrown error instead.
- Testing implementation (`should call validateInput`), private functions, or
  call counts that don't encode behavior.
- One mega-test; conditionals/loops in tests; shared mutable state between tests.
- Re-testing a unit through its orchestrator.
- Vague names (`works`, `test 1`) and bare `expect(x).to.be.ok`.

## Checklist before finishing

- [ ] Each test: one scenario, descriptive name, type tag, specific assertion
- [ ] Positive and negative cases covered (unit tests exhaustive)
- [ ] Externals mocked, inputs spied, error paths covered
- [ ] No log assertions, no real network/clock/randomness
- [ ] Failure messages would tell a reader *why* it failed
