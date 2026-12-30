---
type: fix
audience: internal
---
Rooms and guests no longer use up the 100,000 numbers of the server: a room that ends before its game gives the numbers of its bots back, a guest who has not come back for 30 days gives back theirs (those from before this update count from it on), and a number gets a sixth digit when the short ones are crowded. A deployment that fails or stops no longer undoes what others committed, staged or edited in the same folder while the server was building.
