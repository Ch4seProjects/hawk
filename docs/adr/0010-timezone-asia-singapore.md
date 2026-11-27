# 0010. Timezone Asia/Singapore, explicit in code

- **Status:** Accepted (amends the spec §6 wording "run with `TZ=Asia/Singapore`")
- **Date:** 2026-11-27
- **Spec:** §6 (Timezone), §7, §10, §11

## Context

Check slots are at 09:00, 13:00 and 17:00 Singapore time. If code depends on the machine's timezone, a reviewer in another zone gets wrong slots and the demo breaks. Setting `TZ` portably in npm scripts on Windows would need an extra dependency (`cross-env`).

## Decision

- All stored timestamps are ISO 8601 strings **with an explicit `+08:00` offset**.
- A shared `SgtTimestamp` zod schema in `lib/schemas/common.ts` enforces this: any stored timestamp not ending in `+08:00` (for example `Z`) is rejected. Dates without a time, such as `expires_on`, are `YYYY-MM-DD`. (Amended 2026-11-28.)
- **Code never depends on the process timezone.** Anything that needs a local date, weekday or time (slots, "weekdays", display) uses `Intl.DateTimeFormat` with `timeZone: "Asia/Singapore"`, or does the arithmetic on the fixed +08:00 offset (Singapore has no daylight saving).
- `TZ=Asia/Singapore` is still set in the Docker image, in Compose and in Vitest's env, as a safety net only.

## Alternatives considered

- **Rely on `TZ` everywhere:** breaks on hosts that don't set it, and Windows npm scripts can't set it without a dependency.
- **A date library (date-fns-tz, Luxon):** not needed for one fixed-offset zone; it would be a new dependency.

## Consequences

- Tests in `tests/` for slots and display must pass regardless of the host timezone.
- Verified in Docker: `new Date().toString()` shows `GMT+0800 (Singapore Standard Time)`.
