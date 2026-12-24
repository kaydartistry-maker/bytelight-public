# Gemini in the Studio: Antigravity terms, as read 2026-12-23

The Studio's Gemini engine runs the unmodified Antigravity CLI (`agy`) headless:
it starts `agy --print` as its own program, under the house's own sign-in, and
picks up the picture it saves. The house never reads or reuses Antigravity's
sign-in tokens itself.

Source: https://antigravity.google/terms (the page shows no "last updated"
date). Section 6, short quotes:

Permitted, for "running the unmodified Antigravity harness through its supported interfaces":
- "calling it as a tool or subagent from another harness"
- "using the Antigravity CLI in headless mode"

Still prohibited:
- "using entitlements or credentials (such as OAuth tokens) provided by the Antigravity service"
  ... "directly within third-party software, tools, or services outside the official Antigravity runtime."
- "modifying or bypassing the Antigravity runtime, or repurposing the Antigravity harness to act as a raw model proxy"

Enforcement: "Violations may result in suspension of your Antigravity access with an appeal path for re-enablement."

The engine was pulled for a while under the earlier wording, and runs under
this wording now, which allows headless use. The FAQ page
(antigravity.google/faq) answered 404 on 2026-12-23, so it was not read.
