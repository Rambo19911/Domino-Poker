---
type: fix
audience: internal
---
When the admin panel asked for a Weekly Challenge that does not exist, the server left a reading of the database unfinished, and the next write over that connection could fail. It is now finished properly.
