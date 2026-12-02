---
name: e2e-testing
description: >
  How to write end-to-end tests with Playwright (browser flows and REST APIs)
  following the project's testing philosophy: functional tests, user-workflow
  tests, smoke/comprehensive tagging, and annotated test suites. Use whenever
  writing, reviewing, or planning E2E, integration-against-a-live-environment,
  smoke, or Playwright tests, or when the user asks to "test the whole flow",
  "add an e2e test", or verify a deployed environment.
---

# End-to-end testing (Playwright)

Source: Thomas Kottke, "2026 - A Testing Philosophy" (https://tdkottke.com/blog/002-testing/).
E2E tests exercise the **real, running application** with its real
dependencies. They cover **expected paths, not exhaustive input matrices**
(that is the job of the `unit-testing` skill). Don't duplicate unit coverage here.

## Principles

1. **Value in, value out**: clear descriptions; failures explain *why*.
2. **Cumulative**: many focused tests, each with one action and one expected outcome.
3. **Behavior over implementation**: assert what the user/consumer observes.
4. **Deterministic**: same data, same result, every run.

## Two kinds of test

### Functional (`@functional`)
Non-user-facing processes: background jobs, webhooks, integrations, REST API
behavior (e.g. upload files to `/api/v1/concat`, check the returned audio).
- **Verify actual state changes** beyond the response: DB rows, queues, files,
  decoded output (probe the produced media), not just a 200.
- Use **realistic data** resembling production; **the same fixtures every run**.
- **Always clean up** created/modified data, pass or fail (`afterEach`/fixtures).

### User workflow (`@user-workflow`)
One user *task* per test: an **action** with an **expected outcome**
(e.g. "uploads a file → app confirms it was accepted").
- **Semantic selectors**: `getByRole`, `getByLabel`, `getByText`, or discrete
  test IDs. Never CSS classes or DOM hierarchy.
- **User's perspective**: "user can submit a form", not "submit handler called".
- **Plain-language actions** ("Click the Submit button"), as if instructing a
  human tester.
- **Meaningful waits**: wait on visible element/text/response; **never**
  arbitrary `waitForTimeout`. Fails faster and says why.
- **Clean up** created data whether the test passes or fails.

## Tags (Playwright `tag`)

| Tag | Use |
| --- | --- |
| `@functional`, `@user-workflow` | the test type above (always one) |
| `@smoke` | fast; core functionality; safe to run constantly (mocking third-party APIs is acceptable) |
| `@comprehensive` | detailed, runs to completion; verifies complete feature behavior, e.g. after a deploy |

```ts
test('user can upload a file and sees it accepted', {
  tag: ['@user-workflow', '@smoke']
}, async ({ page }) => { /* ... */ });
```

Tags are for collecting/filtering runs (`--grep @smoke`), not decoration.

## Capture intent with annotations

Describe *why* a suite exists so reports explain the value, not just pass/fail.
Model each suite as:

```ts
interface TestSuite {
  id: number;
  name: string;
  notes: string;
  tags: string[];
  description: string;   // what the suite tests
  purpose: string;       // the value the feature adds
  users?: string[];      // personas used
  steps: Array<{
    tags: string[];
    action: string;           // plain-language action
    expectedOutcome: string;  // what should happen
    test: () => Promise<void>;
  }>;
}
```

Emit `description`, `purpose`, and each step's `action`/`expectedOutcome` via
Playwright `test.info().annotations` (and `test.step(action, ...)`) so the report
reads like a human test plan.

## Anti-patterns

- Exhaustive input permutations in E2E (belongs in unit tests).
- Asserting on log output, or only on "no error / 200".
- CSS/XPath selectors, `waitForTimeout`, shared state or ordering between tests.
- Leaving test data behind; random or time-dependent test data.
- A single long test chaining many unrelated actions.

## When automation isn't worth it (manual tests — discouraged)

Only when an automated test has no value or needs a fundamentally different
process. A manual test **must be recorded** (date, result, tester, versions
under test, environment/feature flags, test data, steps, expected-results
checkboxes, notes) in the Manual Testing Report format so it keeps traceability
and determinism. Flag it as tech debt to automate later.

## Checklist before finishing

- [ ] One action → one expected outcome per test; descriptive name
- [ ] Type tag + `@smoke`/`@comprehensive` tag
- [ ] Semantic selectors; condition-based waits
- [ ] Real state change verified; fixtures fixed; data cleaned up on pass and fail
- [ ] Intent captured (description, purpose, action/expectedOutcome)
- [ ] No exhaustive matrices duplicating unit tests
