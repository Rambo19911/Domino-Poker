---
type: fix
audience: internal
---
The server's connection library (ws 8.23.4) and message checks (zod 4.6.7) are up to date with their security fixes: a client that asks for answers and never reads them is now disconnected, instead of filling the server's memory.
