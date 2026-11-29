# Hawk: write-up

Hawk watches one promise in team chat, Maya's *"Tell me when I can test both of our mobile apps"*, and tells her, with a quote and a link, when something has really changed.

## What the AI does

One job: read one message and report `{ item, value, quote }` for the block's items. It sees the message text, the goal, the items and the lookalikes; no author, no tools, no other messages. Its answer is data, never a decision. With Claude Sonnet 5.5 the week's replay matches 16 of 17 slots; the one difference leaves states, alerts and the done stop unchanged.

## What the code does

Everything else, in tested code (1713 tests, each named by rule or area):
- **Lint** rejects a vague block before it can run, with every reason at once.
- **Approval:** only Maya approves; an edit waits for her while the old version keeps running.
- **Reading:** only the listed threads, up to the simulated `now`; a forbidden thread is reported, never read.
- **Checks on every reading:** the quote must be in the message; a link and a login are detected by code; only Maya can confirm; a claim without proof stays `claimed`; a repeat is not news.
- **Alerts and "done":** fixed templates, once each; done comes from a structured rule; a missed check turns "last checked" red.

So a fooled AI still can't invent a quote, grant access without a link and login, or confirm for Maya.

## What I'd build next

1. **Evals:** the answer key as a regression suite on every prompt change. Prompt v1 scored 14/17; the key caught it.
2. **Real Slack, read-only,** through a bot token scoped to the listed channels.
3. **Real alert delivery** (Slack DM or email) with the same once-only rules.

Other candidates and known limits: spec §16.

## One question for the manager

Who besides you may confirm access, for example a QA lead, or is it only you? Today only Maya's own message can mark an app confirmed, and that rule is what makes "done" trustworthy.
