---
type: fix
audience: internal
---
A version that is already running no longer waits in the update queue when it is queued again, so the next update keeps its own quiet wait instead of interrupting games in the daytime.
