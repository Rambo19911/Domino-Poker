---
type: feature
audience: internal
---
The server now has the Daily Pyramid: one deal for everyone each UTC day, made when it is first asked for. An account that opens it has its clock started once, may send one result until an hour after midnight, and gets 1,000 coins for clearing it, once a day. The server plays the moves over itself and keeps the day's list. Guests get the same deal without a clock, a place or coins. It needs neither PostgreSQL nor a switch. The release also adds tables for games that come later; nothing uses them yet.
