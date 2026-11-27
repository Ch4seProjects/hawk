# 0018. URL and login detection convention (R25)

- **Status:** Accepted
- **Date:** 2026-11-27
- **Spec:** R25, R26, §12; resolves §16 "Login detection"

## Context

`link_only` needs a URL; `access_ready` needs a URL **and** a login. The brief says the link "must come with a login the manager can use". The seed uses `login: <user> / <password>`. M08 has `login: maya.tester / Demo-Pass-1`, M10 has `login: maya.tester@example.test / Demo-Pass-2`, and M05 has a URL with no login.

## Decision

Detection is a pure code check on the **message text** (never on the AI's quote):
- **URL:** an `http://` or `https://` link (`/https?:\/\/\S+/i`).
- **Login:** the label `login:` followed by `<user> / <password>`, case-insensitive, with flexible spacing (`/login:\s*\S+\s*\/\s*\S+/i`).
- Code does **not** check *whose* login it is. "A login the manager can use" is proven when Maya herself confirms access, and R27 makes only her `confirmed` count.

## Alternatives considered

- **Also check the login user against the manager (a new `test_login` field in `people.json`):** closer to the brief's wording, but adds a seed field and a rule for no change in outcome.
- **Also accept separate `username:` / `password:` labels:** more realistic, but more edge cases to test.

## Consequences

- M05 → `link_only`; M08 and M10 → `access_ready`; M06 ("Both apps are done!") → `claimed`.
- The convention is documented in the README so the coordinator knows the expected format.
