---
type: feature
audience: internal
---
While somebody is signed in, the game now keeps its second, small connection to the server open on every screen, so the server has about one more connection for each open page. A page hidden for ten minutes lets it go until it is seen again. It never touches the connection of a table, and nothing is shown from it yet.
