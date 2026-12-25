---
type: feature
audience: internal
---
All Fives has a switch of its own: CLASSIC_FIVES=on in the server's .env, beside CLASSIC_MODE=on. The web client follows it only when a release is built, so set it before the deployment. Without it nothing of the game is seen, its rooms are refused, and the public pages do not name it.

After a rollback to 9.2 the switch can stay on. The older pages do not show the game, open rooms are closed and their entry fees come back, and matches, points and coins are kept until the newer version runs again.
