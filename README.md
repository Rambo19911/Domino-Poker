# Domino Poker

**Play Domino Poker free in your browser — no download, no sign-up required.** A trick-taking
domino game with a strong offline AI, real-time four-seat tables and a weekly live tournament,
with **Classic Domino**, the traditional block game, and **All Fives** in the same lobby.

[![CI](https://github.com/Rambo19911/Domino-Poker/actions/workflows/ci.yml/badge.svg)](https://github.com/Rambo19911/Domino-Poker/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)

## Overview

Take on a strong AI offline, jump into real-time tables with up to four players, or enter the
**Weekly Challenge**, a live knockout tournament every Saturday. Play a short game a day in the **Weekly League**, with
the same tiles as everyone in your group. Clear the **Daily Pyramid**, a
puzzle that is the same for everyone and new every day, find the best tile in the three **puzzles of the day**, turn the **Daily Wheel** for free
after a finished game, and grow a **Domino Tree** that gives coins on the days you play. Earn gold coins, share a bank,
a crest and a growing crystal with a **team** of up to ten, climb a global leaderboard, unlock animated themes, and play in your own language — all in a fast,
installable web app that works on desktop and mobile. One tap on the lobby wheel switches the
whole lobby to **Classic Domino** or **All Fives**, against bots or in open rooms.

**Status.** This is the codebase behind [domino-poker.com](https://domino-poker.com/) — a
complete, playable game that is actively maintained and refined. `main` holds all of it, up to
the newest release, which is what the live site runs. It is built and maintained by a **single developer, in their spare
time**. Contributions are welcome (see [Contributing](#contributing)).

**An original game.** Domino Poker's ruleset is **original** — designed from scratch by the
project's author and not copied from any published game, so you won't find these exact rules
anywhere online. If you have played **Texas 42**, you'll spot the family resemblance: the two
games overlap by roughly **60%** (trick-taking on a double-six set with bidding and trumps),
but the bidding, scoring, and special-tile rules here are their own thing.

## Features

- 🀰 **A real card-game brain, in dominoes.** Domino Poker is a trick-taking game: bid how many
  of the seven tricks you'll win, then fight for them using trump, ace, and follow-number
  rules. Easy to learn, deep to master.
- 🤖 **A genuinely strong opponent.** Single-player runs an ISMCTS search bot, tuned by
  tournament play, with three difficulty levels — **Medium / Hard / Epic**. Even Epic players
  get a real challenge. It runs entirely in your browser, fully offline.
- 🌐 **Real-time multiplayer.** Create or join a room, fill empty seats with bots, and play live
  against an authoritative server with per-turn timers, auto-reconnect, and lobby chat.
- 👥 **Friends.** See which friends are online and in which game, sit down at their table with one
  press, and invite others with a link that leads straight to a seat, no account needed.
- ✉️ **Letters.** Write to a friend, to a member of your team or to a player you have just met at a table,
  and read the answer in your own language with one press.
- 🛡️ **Teams.** Up to ten players with a crest, a bank of coins and a chat of their own. The crystal they grow together
  pays coins into the bank for every day they play, and each of its last ten levels opens a bonus that the store does not
  sell. Create a team, or join one from the list or by its leader's link.
- 🪙 **A gold-coin economy.** Register to claim a welcome bonus, earn coins by winning
  single-player games, and ante up in paid multiplayer rooms where the prize pot goes to the
  top finishers. Anonymous play always stays free and unaffected.
- ✅ **Daily & weekly tasks.** Four daily single-player goals and bigger weekly ones pay out
  coins. What you have earned waits in the lobby, each reward as a wrapped gift of its own: press one, and its
  coins fly into your purse. A title, frame, emblem or trophy that coins can't buy comes in an egg, and you can
  put it on as soon as it opens.
- 🎡 **The Daily Wheel.** Every finished game, won or lost, gives your account a free spin, up to
  three a day. Every prize is gold coins, up to 50,000 on the inner ring, and the chances are shown
  beside the wheel. A spin can never be bought.
- 🌳 **The Domino Tree.** Plant it once for coins, and every day you finish a game it grows a fruit
  with coins, from 1,000 up to 15,000 as the tree grows. A day without a game takes nothing away,
  and everyone sees the tree on your player card.
- 👹 **The Boss Arena.** A branch of its own on the lobby wheel. Meet the Architect, the Warden
  and the Raider, three bots with their own way of playing, in two weekly challenges for coins,
  or buy a ticket for one game against all three. Winning it brings boss points, a ladder of three
  titles and a trophy, never coins. Their faces react to your bids and the tricks you take. The arena is open whichever game the lobby shows.
- 🏆 **The Weekly Challenge.** A live knockout tournament every Saturday: register for
  coins, check in, and play your way from the heats to a four-player final for a guaranteed
  prize pool. Watch any live table while you wait, or become a **Patron** and add to the prizes.
- 🏅 **The Weekly League.** Seven rounds a day against bots, with the same tiles for everyone in your group. The points of a
  week take you up or down ten levels, from 2-2 to 0-0, and every week pays a prize in coins, up to 50,000.
- 🁣 **Classic Domino.** The traditional four-player block game, each player for themselves:
  match the open ends, go out first, play to 50–300 points. Practise against three bots
  (**Easy / Normal / Hard**) in your browser, or sit down in an open room with other people.
  A few short hints guide you through your first match, and only that one.
- 🖐️ **All Fives.** The third game: match the open ends, and whenever they add up to a multiple of
  five, whoever just played scores that many points. The first double opens four ways to build.
  Against the same three bots or in open rooms, with a leaderboard and statistics of its own.
- 🔺 **The Daily Pyramid.** A puzzle for one player: take away pairs of free tiles that make 12
  until all 28 are gone. Everyone gets the same deal each day, every deal can be cleared, and the
  best of the day are on one list. Practise on as many new pyramids as you like, also as a guest.
- 🧩 **Three puzzles a day.** A position from a game: choose the tile to play, and see what each tile would have brought, and why. They are
  the same for everyone, and all three pay 1,000 coins, right or wrong. Then practise on others for as long as you like.
- 💡 **An advisor that grows with you.** The Sage, the store's move advisor, comes in five levels.
  The first three give one, two or three hints per round, in single-player and multiplayer; in a
  multiplayer room a small light bulb by your avatar shows the whole table how many you have used.
  The Sage advises what brings the most points, not only what lands your bid. **Match Analyst** judges every bid and every tile of a
  finished game: how many points you lost and where, what was better and why, and which mistakes
  repeat over your last games. In the last two rounds of a game it judges by the final place, not by the points. A multiplayer game that the server has already looked at opens at once,
  and so does one of the Weekly League once its day is over. **Grandmaster Lab** shows your bids, your win rate week by week and your results
  against every bot.
- 🎰 **Domino Slots.** A 5×3 slot machine with 11 paylines and domino symbols, played with
  the same gold coins. Every spin is decided on the server.
- 🎨 **A store for your look.** Spend your coins on what your tiles are made of (six materials,
  from walnut to forged gold) and on 12 tile backs; on 13 avatar frames, 10 titles, 5 nameplates
  and 5 banners; on 10 emblems for the middle of the tables you host; on six animated background
  themes — *Twilight, Rain Drops, Pop Out, Confetti, Bubbles, Luminous*; and on four sound packs,
  which only you hear. Everyone at the table sees your look. You see or hear an item before you
  buy it, and your look follows your account to every device. The bots wear things from the store
  too, dearer the stronger they are. **No real money.** Prefer plain tiles? One switch in the
  settings shows them all the same.
- 🍂 **Four seasons.** The store's Club tab sells the collection of the season, each with a back, a
  frame, an emblem and a banner. A collection is on sale for three months and returns every year;
  what you bought is yours to wear all year. Own all four and you can wear the season itself: its
  scenery behind every screen and table, its snow, petals, seeds or leaves in the air and on the
  windows. Try it on before you buy. A little of it falls in the lobby for everybody while the
  season lasts; a switch in the settings turns that off.
- ⚡ **Slams and victories.** Big tiles can land with a slam of your choice, and the winner of a
  match gets a scene of their own before the results. One slam is more than looks: **Lightning**
  turns a random tile of an opponent face up, once per game. Table effects can be turned off.
- 💎 **The Vault.** Forge each of your 28 tiles in Silver, then Gold, then as a Royal Relic: 84
  steps to collect. Everyone sees the engraving when you play the tile. A finished set gives
  what coins can't buy: a title, sparkling trumps, a tile back and a trophy.
- 💬 **Reactions and gifts.** At every online table you can send an emoji or a sticker, or give a
  player one of sixteen gifts, from an espresso to a crown. Hide them all, or mute one player.
- 🏆 **Profiles, leaderboard & stats.** Pick an avatar, earn a title, and track your lifetime
  record. A tap on any player's picture opens their card with their team, their level in the Weekly League, their rating and up to twelve trophies. The [leaderboard](#the-leaderboard) ranks players by their wins, players by how few points they lose through mistakes, and teams. A personal statistics panel breaks
  down your bidding accuracy and finishing positions. Of multiplayer, the statistics and the table of wins count only games of four registered players.
- 🗣️ **Play in 21 languages.** A new player is met in the browser's language; the full UI is localized, and every chat, in the lobby, at
  the tables and in a team, and every letter can be **translated live** so players understand each other.
- 📰 **What's new.** The scroll in the lobby's top bar lists the versions with their dates;
  open one to read what it brought, in your language. A dot on the scroll marks something unread, on every device of an account.
- ⏳ **Updates that wait for you.** A new version goes live when nobody is playing. If games
  never stop, everyone sees a countdown first; a multiplayer game still running at its end is
  cancelled and its entry fees are returned. Single player is never interrupted.
- 📱 **Installable & responsive.** Add it to your home screen as a PWA; it adapts cleanly from
  phones to widescreen desktops. The moving backgrounds run at 60 frames a second on a 4K
  screen, measured on an integrated graphics card.

### Two ways to play

Both Domino Poker modes share **one rules engine**, so the game plays identically everywhere.

- **Single-player** (offline, in the browser): one human vs. three CPU players driven by an
  **ISMCTS search bot** (`packages/ai_bot`, also published standalone as
  [Domino_Poker_MAX_BOT](https://github.com/Rambo19911/Domino_Poker_MAX_BOT)). Switch
  difficulty — **Medium / Hard / Epic** — in **Settings**. No server needed; the bot runs
  off-thread in a Web Worker so the UI stays smooth.
- **Multiplayer** (Node server): up to four humans in a room (the host fills any empty seats
  with bots; a game needs at least one human), playing in real time against an authoritative
  server. Optional **accounts** add a persistent profile, win/loss stats, the gold-coin wallet,
  and a global leaderboard.

### Friends

**Friends and letters** in the lobby opens the list: up to 100 friends for each registered player.

- **Make friends.** Ask a player by the exact name, or with **Add friend** on their card. A guest who
  presses it in the lobby creates the account there. You can remove or block somebody; nobody is told of a block.
- **Join.** Friends who are online are shown with the game they are in. One press leads to a table with
  a free seat; an entry fee is shown before you pay it.
- **Call.** While your Domino Poker room waits, **Invite** calls a friend with one press or gives you
  the room's link, for private rooms too. The link leads to an empty seat, or to a bot's if there is
  none; a free room needs no account.
- **Your own link** is remembered for 30 days: a friend plays first, and is on your list as soon as
  they create an account.
- **Gifts for inviting**, to be opened in the lobby: 5,000 coins for the friend's new account, and after
  5 finished games on 3 different days, one of them online or in the [Weekly League](#the-weekly-league), 10,000 more for the friend and 25,000 for you
  (for up to 10 friends in 30 days). 3, 10 and 25 invited friends who play bring a title, a frame and
  a trophy that coins can't buy.

### Letters

**Friends and letters** has a second tab, **Letters**, for registered players: your talks, and the players you sat with at a
table today.

- **Write** from that tab, from a friend's row, or with **Message** on a player's card, at a table too. A letter has up to
  500 characters. What you have begun to write is kept when the card closes because it is your turn.
- **To whom.** Friends, members of your team, and players you sat with at a table in the last 24 hours. The first letter to
  a player you only met at a table is a request: you can write to each other once it is accepted. You can send up to
  10 requests a day.
- **Who may write to you** is your choice: all of these players, friends only, or nobody.
- **News.** A short notice over any screen says who has written, and a dot in the lobby stays until the letter is read. A
  switch in the settings turns the notices off.
- **Translation.** One press shows a letter in your language; its words are sent to Google for that.
- **Block or report.** The menu of a talk does both. The administrator reads letters only when a talk is reported, and then
  only its last 20.
- **Letters are cleared** after 90 days.

### Teams

The crest on the rim of your picture in the lobby opens **Teams**. It is for registered accounts; a guest is
shown what a team is, or the one a leader's link leads to.

- **Join one.** Apply to as many teams as you like, or come by the link of a leader. The leader decides, and the
  first team that accepts you is yours; you can be in one at a time. An application nobody answers ends after 7 days.
- **Or create one**, for 10,000,000 coins. Its crest is put together from 8 shields, 12 patterns, 24 figures, 12
  colours and 6 frames, and on a computer you see it struck out of the gold it cost. Name, tag and crest are chosen
  once. The founder keeps the trophy Team Founder.
- **The bank.** Members put coins in, once their account is 5 days old and has finished 20 games in online
  rooms, the Weekly League or the Weekly Challenge. Only the
  leader gives coins out: to one member, to each, or to their own purse. The whole team sees every movement.
- **The crystal** stands in the hall of the team. Members invest coins in it, under the same conditions, and it grows
  through 30 levels. At 00:00 UTC it pays coins into the bank if anybody finished a game that day, more with every member
  who did: at most 10,000 on level 1, and at most 1,000,000 from level 20 on. What is invested stays in the crystal, and
  the list of members shows how much that is from each. A new level is a scene of its own.
- **Gifts on the way.** At levels 5, 10, 15 and 20 each member gets back a tenth of what they have invested since the last
  of these levels, as a gift to open in the lobby. At levels 10 and 20 whoever has invested enough gets a trophy to
  keep: Emerald Keeper and Sapphire Keeper.
- **The crest at every table.** Everybody sees it on the rim of a member's picture. When the crystal reaches level 5 it
  gets a setting, and a richer one at levels 10, 15 and 20.
- **Ten bonuses.** Each level from 21 to 30 opens one for every member, for as long as they are in the team. The store does not
  sell them. They stand round the crystal from its first level on: press one to see what it does, and try it on, also before your
  team has it.

  | Level | Bonus | What it does |
  | --- | --- | --- |
  | 21 | Frozen Crest | The backs of your tiles are cut from one crystal, with the crest of your team in each |
  | 22 | Crystal Nameplate | A plate of crystal and gold behind your name, which glows in your turn |
  | 23 | Living Frame | Crystals that move round your avatar |
  | 24 | Crest Hologram | The crest of your team in light over the middle of the table |
  | 25 | Crystal Slam | Your big tiles come down in a burst of crystals |
  | 26 | Grand Entrance | A gate of crystal and gold through which you come to the table |
  | 27 | Living Crystal | Tiles of black crystal with light moving inside |
  | 28 | Crystal Victory | You win a match, the table freezes and shatters, and the crest of your team rises |
  | 29 | Crystal Cave | A look for the whole game, from the lobby to the tables |
  | 30 | Crystal Eye | Opens one hidden tile of another player each round |

- **Crystal Eye** is the only bonus that acts in the game, and only in Domino Poker: in online rooms, in the Weekly League, in the Weekly Challenge,
  against bots and in the Boss Arena. Once each round, in your own turn, you open one hidden tile of any other player. You and
  the members of your team at the table see it until it is played. Its owner sees which tile was opened, and everybody
  else only that one was.
- **The ranking.** The [leaderboard](#the-leaderboard) has a tab for teams. The first three of Monday wear a laurel on their crest for that week.
- **Requests.** Ask for coins and say what for. The leader gives them, gives less or declines; a request without
  an answer ends after 7 days.
- **The chat** also tells what has happened in the team. A short notice over any screen brings the news;
  a switch in the settings turns the notices off.
- **Who leads.** The leader can hand the team over. One who has been away for 7 days gets an e-mail, and after 10 days
  a member who has been here since then becomes the leader.
- **Leaving.** What you put into the bank and the crystal stays with the team, and so do its bonuses. After 7 days you can join
  another one.
  Whoever is removed gets a share of the bank, never more than they put into both. A team that its leader disbands closes
  after 7 days: the bank is shared equally, and the crystal is gone. Until then any other member can save the team.
- **On your player card** everyone sees the team's crest, name and tag. The list of its members only the team
  itself sees.

### The Weekly Challenge

A live knockout tournament for registered players, held **every Saturday at 10:00 Riga time**
(08:00 UTC in winter, 07:00 UTC in summer). It runs on the same server-authoritative rules
engine as multiplayer, so every table plays exactly like a normal game.

- **Register and check in.** The entry fee is 20,000 coins. Registration stays open until the
  start, and you can withdraw for a full refund until check-in opens 15 minutes before it.
  Only players who check in get a seat. With fewer than 9 checked in, the challenge is
  cancelled and every fee is returned.
- **A bracket that fits the field.** Everyone who checked in is drawn at random into tables of
  four. In the heats every table winner advances, and the best runners-up from all tables fill
  the next stage. Later stages keep the table winners (the top two at some sizes) until four
  players meet in the final.
  Heats and middle stages are 7 rounds, the semifinals 20 and the final 40.
- **The whole challenge at a glance.** The Tables tab draws every table of every stage. It grows
  as players register, shows the four faces at each table once they are drawn, and links the
  tables players went through. Search for a player to light up their way to the final.
- **Prizes.** The pool is a guaranteed 200,000 coins, every entry fee and half of what the patrons
  gave. The four finalists share it **50 / 25 / 15 / 10%**, paid within seconds of the final.
- **Patrons.** Until the start anyone registered in the game can give 50,000, 250,000 or
  1,000,000 coins. Half goes to the prizes and half leaves the game; if the challenge is
  cancelled, all of it comes back. Patrons are listed in the lobby and wear a badge until the
  final ends, and once the challenge is played they keep an emblem and a trophy.
- **Your seat is safe.** If you lose connection or leave the table, the autopilot plays your
  turns until you come back. Nobody is removed for dropping out.
- **Bots only fill gaps.** In the heats, bots fill the empty seats. They are marked, can't
  advance and can't win a prize.
- **What goes on around the table.** On a computer a panel under the points shows the round, how many tables of the stage are playing,
  done or waiting, and the three who play best so far in the whole challenge, judged by the rounds that are over.
- **Watch and chat.** While your next table waits, open any live table as a spectator. Every
  table has its own chat.
- **Fair by design.** The draw, the deals and every tie-break come from one secret seed. Its
  hash is published at check-in, so the results can be checked afterwards.
- **Champions.** Every past challenge, its champion and its prize stay on the Champions tab.

### The Weekly League

The medal in the lobby's top row opens it, and shows your level, your place and the time left. It is for registered accounts; a
guest is asked to register.

- **One game a day.** Seven rounds of Domino Poker against three bots, at any time and with no time limit for a move. You can leave and
  go on until 00:00 UTC; a game that is not finished by then gives no points. The Sage, Lightning and Crystal Eye work as in other games.
- **The points of a day** start from 135. Yours in the game are added, and those of a bot that played the same tiles in your place
  are taken off, never below zero. That bot is Medium on the first five levels and Epic from 1-4 on.
- **The group** is drawn with your first game of the week and has up to 25 players. What the others scored today stays hidden until your own
  game is over. Medium, Hard and Epic play the same tiles and stand in the list as bots; they take no place.
- **Ten levels**, each with a tile as its sign. A week runs from Monday 00:00 UTC to the next Monday, and its points decide.

  | Level | Points to go up | Points to stay | Whole prize |
  | --- | --- | --- | --- |
  | 2-2 | 150 | – | 5,000 |
  | 6-6 | 300 | – | 10,000 |
  | 1-0 | 450 | 150 | 15,000 |
  | 1-2 | 600 | 300 | 20,000 |
  | 1-3 | 700 | 450 | 25,000 |
  | 1-4 | 800 | 550 | 30,000 |
  | 1-5 | 900 | 650 | 35,000 |
  | 1-6 | 1,000 | 750 | 40,000 |
  | 1-1 | 1,050 | 800 | 45,000 |
  | 0-0 | – | 850 | 50,000 |

  In a group of 20 or more only the best five of those with enough points go up. A week without a game counts as zero points, but one
  absence costs at most two levels.
- **The prize** waits in the lobby as a gift: a fifth of it for each day's game you finished, and all of it for five.
- **The top.** Your first time on 0-0 is a scene of its own. You keep the trophy League Champion, the title Grand Champion and the
  table emblem Domino League, whatever later weeks bring.
- **Your rating** starts at 1,000. It moves with each week of the league and with online games of Domino Poker between four registered
  players, by at most 40 a week. The result of such a game says how it has moved. Your player card shows your level, the highest
  one you have reached, and the rating with a line of its last twelve weeks; who keeps their statistics private keeps the rating private too.
- **At the table**, on a computer, a panel under the points shows the round, how many of your group have played today and the first three of
  the week.

### Classic Domino

A second game with its own rules, tables, rooms and leaderboard. The plates on the right of the
lobby wheel switch the coin in the centre to another game: the wheel, the rules and the leaderboard
are then Classic Domino's, and the choice is remembered on your device. A narrow window and a phone
have one plate, for the next game.

- **The rules in short.** Each of the four players is dealt seven tiles, so there is nothing to
  draw. Whoever holds the double six starts the first round. Play a tile that matches an open
  end of the line; if none fits, the game passes for you. Whoever goes out first scores the
  pips left in the other three hands. If nobody can play, the lowest hand wins the round, and
  a tie for the lowest scores nothing.
- **Length.** You choose the points to play to: from 50 to 300, in steps of 50.
- **Against bots.** Three levels, no server and no coins; the bots run in a Web Worker.
- **Open rooms.** Any registered player can open a room; anyone can take a free seat or watch.
  The owner can give empty seats to bots, and the match starts by itself 10 seconds after the
  fourth seat is taken. Guests play in free rooms.
- **20 seconds a turn.** If the time runs out or your connection drops, a bot plays for you and the seat
  stays yours. Every table has its own chat, and the owner can start a rematch.
- **Entry fee.** A room can cost coins. The fee is returned if you leave before the start, and
  the two best people still at the table at the end share the pot **70 / 30**. Bots win no
  coins: a share no person earned is paid to no one.
- **Its own leaderboard.** Ranked by the share of rated games won, from 10 rated games up. A
  game is rated when all four players are registered people.

### All Fives

The third game on the lobby's coin. Tiles are matched as in Classic Domino, but most points are made
during the round.

- **The rules in short.** Each of the four players is dealt seven tiles. The first player is drawn
  and may lead any tile; after that the winner of a round leads. After each tile the open ends are
  added up: 5, 10, 15 and so on score exactly that many points for whoever played it. A double at
  an end counts both halves.
- **The spinner.** The first double of a round is the only one with four sides to build on: when
  both its long sides have a tile, two more arms open.
- **The end of a round.** Whoever goes out scores the pips left in the other three hands, to the
  nearest five. If nobody can play, the lowest hand scores them; a tie for the lowest scores nothing.
- **The end of the match.** You choose the points to play to, from 50 to 300 in steps of 50; it
  starts at 150. The match stops the moment someone reaches them, also in the middle of a round.
- **At the table.** Each open end shows what it counts, the sum is always in sight, and a tile that
  can score says how many points it brings.
- **Bots and rooms.** The three bot levels, the open rooms, the 20 seconds a turn and the entry fees
  are those of [Classic Domino](#classic-domino). The leaderboard and the statistics are All Fives' own.

### The Daily Pyramid

A puzzle for one player, opened from its own circle on the lobby wheel, whichever game the coin
shows.

- **The rules in short.** All 28 tiles lie face up in seven rows. A tile is free when no other
  lies on it. Take away two free tiles whose points make 12 together; 6-6 and 0-0 go alone. A free
  tile without a partner can wait in one of the pockets.
- **The day's pyramid.** It has two pockets, and a new one comes at 00:00 UTC. The game says the
  fewest tiles that must be put in a pocket to clear it. Undo is free. Each player has one result
  a day; fewer tiles put away come first, then the shorter time. The clock starts with
  **Play** and does not stop while you are away.
- **Coins.** Clearing it with an account pays 1,000 coins, once a day, whatever the place. The
  server plays the moves over itself before it pays.
- **Practice.** Easy, Normal and Hard, with three, two and one pocket. No account, no coins, no list.

### The Daily Wheel

The calendar button in the lobby opens **Daily Rewards**: the wheel, the [Domino Tree](#the-domino-tree),
the [puzzles of the day](#the-puzzles-of-the-day) and the daily and weekly tasks.
It is for registered accounts.

- **A spin for a game.** Finish a game of Domino Poker, Classic Domino or All Fives, the day's
  pyramid, the day's game of the Weekly League or a Weekly Challenge table, and you get a free spin, win or lose. The first three games of a day count.
  Slots, puzzles and practice pyramids do not, nor does an online room you left before its end.
- **The prizes.** All 12 fields have the same chance. Ten pay from 1,000 to 6,000 coins, the arrows pay
  500 and spin again, and 0-0 opens the inner ring, where eight equal fields pay 5,000 to 50,000.
  On average a spin pays 3,325 coins.
- **The golden spin.** Every seventh day on which you spin gives one more spin, straight on the ring. The
  days need not follow one another, and a golden spin waits until you use it.
- **New spins at 00:00 UTC.** Spins left over from the day before can be used for one more hour.
- **Drawn on the server.** It draws each spin and pays it once, also if you play on two devices.
  There is no way to pay for a spin.

### The Domino Tree

The tree has its own tab in **Daily Rewards**, also for registered accounts only.

- **A fruit for a day you play.** Once planted, it gives one fruit with coins for any day (UTC) with a finished game. The games
  are those that give a spin. The fruit of your last three played days waits for you; an older one falls.
- **Five steps.** Each is bought once, for coins, after enough played days. They count from the
  release that brought the tree, also before you plant it.

  | Step | Price | Played days needed | Fruit |
  |------|-------|--------------------|-------|
  | Seedling | 100,000 | 0 | 1,000 |
  | Sapling | 300,000 | 7 | 3,000 |
  | Coin Tree | 700,000 | 21 | 6,000 |
  | Crown Tree | 1,400,000 | 45 | 10,000 |
  | Star Tree | 2,500,000 | 90 | 15,000 |

- **It never withers.** A day without a game gives no fruit and takes nothing away. A step cannot be
  sold back or undone, and the game says so before you pay.
- **On your player card.** The tree stands beside your name, for everyone who opens the card.

### The puzzles of the day

They have their own tab in **Daily Rewards**, also for registered accounts only.

- **Three a day**, new at 00:00 UTC and the same for everyone. Each is a position from a game with one best tile, by the points that it brings on average.
- **The answer** comes at once: what each tile would have brought, why yours was worse, and how many players found the best one. The first answer
  counts.
- **1,000 coins** once all three are answered, right or wrong. A day that has passed cannot be answered any more.
- **The Solver** is a title that coins can't buy: it comes with 100 right answers. The tab counts them, and your best run of days with all
  three right.
- **Practice** opens after the third: one puzzle after another, without coins, and it does not count.

### The leaderboard

It has three tabs, for guests too.

- **Players** are ranked by the share of multiplayer games they have won, from 10 games up.
- **Analyst** ranks players by how few points they lose in a round, this week and last week. Match Analyst reviews every game of Domino Poker in
  the online rooms and in the Weekly League, whether you own it or not.
  - A place needs 35 rounds in the week. A round counts if you played it from the bid to the last tile; what you lost in one that you left counts all the same.
  - What the clock played for you counts too. In the last two rounds of a game the final place counts before the points, but not in the league.
  - With few rounds your number stands closer to the average of all players.
  - The week begins on Monday at 00:00 UTC, and its table is final on the Tuesday after. The first three have gold, silver and bronze.
  - Games against bots alone, the Weekly Challenge, Classic Domino and All Fives do not count.
- **Teams** with at least 3 members are ranked by the average [rating](#the-weekly-league) of those who were in the team on Monday. Of two equal
  teams the one with the higher crystal stands first. A team in which nobody has been for 10 days is left out.

### Gold coins, paid rooms & the store

Play is anonymous and free by default. Registered accounts get an **optional gold-coin
economy** on top, kept fully **server-authoritative** so it can't be cheated:

- **Welcome bonus** on registration, plus coins awarded for winning **single-player** games
  (more for higher difficulty).
- **Paid multiplayer rooms**: a host can set an entry fee; each seated player pays it, and the
  prize pot is split **70/30** between the top two registered human finishers (bots and
  players who forfeit are excluded; a lone human takes the whole pot).
- **[The Daily Pyramid](#the-daily-pyramid), [the Daily Wheel](#the-daily-wheel),
  [the Domino Tree](#the-domino-tree), [the puzzles of the day](#the-puzzles-of-the-day), [the Weekly League](#the-weekly-league) and [inviting friends](#friends)**: as told above.
- **[Teams](#teams)**: 10,000,000 coins to create one. What a member puts into its bank or its crystal belongs to the
  team; the crystal pays coins into the bank, and at four of its levels gives each member back a tenth of their own.
- **Daily and weekly tasks**: win single-player games at a set difficulty and length, or
  finish multiplayer games, then open its gift in the lobby or claim the reward in **Daily Rewards**.
  Daily tasks reset at 00:00 UTC, weekly ones, with the two boss challenges, every Monday; a reward
  that was not taken by then is gone.
- **Boss tickets**: 25,000 or 100,000 coins for one game of 20 rounds against the three bosses.
  Only first place counts, and it pays in boss points, never in coins.
- **Domino Slots**: bet coins per line on a 5×3 slot machine. Registered accounts only; the
  server draws every result and settles the wallet.
- **In-game store** (a coin *sink*, never real money). What you own and what you wear are tied to
  your account.

  | Tab | What it sells | Price in coins |
  | --- | --- | --- |
  | Tiles | 6 materials | 50,000 – 1,500,000 |
  | | 12 backs | 8,000 – 450,000 |
  | | the Vault's 84 tile engravings | 14,000 – 380,000 each |
  | Identity | 13 avatar frames | 15,000 – 1,000,000 |
  | | 10 titles | 10,000 – 300,000 |
  | | 5 nameplates | 50,000 – 800,000 |
  | | 5 banners for the player card | 40,000 – 300,000 |
  | Table | 6 animated themes | 200,000 each |
  | | 10 emblems | 75,000 – 650,000 |
  | | 6 slams, Lightning among them | 150,000 – 800,000 |
  | | 2 victory animations | 300,000 and 500,000 |
  | | 4 sound packs | 75,000 – 400,000 |
  | | 4 sticker packs | 40,000 – 200,000 |
  | Advisor | the five levels of The Sage, bought in order | 400,000 – 3,500,000 |
  | Club | the 4 items of the season | 150,000 – 300,000 |
  | | all 4 at once, a tenth off, for who has none of them | 855,000 |

- **Gifts** for a player at an online table: 500 to 15,000 coins. The coins leave the game.

Anonymous users have no wallet, can't join paid rooms, and earn nothing — the free game is
never gated behind coins. **Coins can't be bought with money.** Everything in the store
but The Sage and Lightning only changes looks and sounds. Lightning shows the whole table one
tile of an opponent, once per game, in every kind of game. [Crystal Eye](#teams), which is not for sale, shows a team one
tile of another player each round, in Domino Poker alone. The Sage does help: it suggests a move from what you can already see, also in
multiplayer, so the table is shown each hint you use. It plays no part in the Weekly Challenge,
Classic Domino or All Fives.

## Demo

**▶ Play it live: [domino-poker.com](https://domino-poker.com/)**
&nbsp;·&nbsp; **▶ Watch the promo video: [youtu.be/Qiqj2t-PROk](https://youtu.be/Qiqj2t-PROk)**

| Main menu | Promo video |
| --- | --- |
| <a href="https://domino-poker.com/"><img src="Screenshots/main-menu.png" alt="Domino Poker main menu — play it live at domino-poker.com" width="240"></a> | <a href="https://youtu.be/Qiqj2t-PROk"><img src="https://img.youtube.com/vi/Qiqj2t-PROk/mqdefault.jpg" alt="Watch the Domino Poker promo video on YouTube" width="240"></a> |

Click a picture to see it in full size.

| | Screenshots |
| --- | --- |
| **Domino Poker** | <a href="Screenshots/gameplay-bidding.png"><img src="Screenshots/gameplay-bidding.png" alt="Single-player table: choosing how many tricks to bid" title="Single-player table: choosing how many tricks to bid" width="150"></a> <a href="Screenshots/gameplay-trick.png"><img src="Screenshots/gameplay-trick.png" alt="Single-player table mid-trick: the number to follow, and the tiles that may be played lit" title="Single-player table mid-trick: the number to follow, and the tiles that may be played lit" width="150"></a> <a href="Screenshots/multiplayer-lobby.png"><img src="Screenshots/multiplayer-lobby.png" alt="Multiplayer lobby with public/private rooms and online chat" title="Multiplayer lobby with public/private rooms and online chat" width="150"></a> <a href="Screenshots/boss-arena.png"><img src="Screenshots/boss-arena.png" alt="Boss Arena: the Architect, the Warden and the Raider, and the two weekly challenges" title="Boss Arena: the Architect, the Warden and the Raider, and the two weekly challenges" width="150"></a> <a href="Screenshots/table-gifts.png"><img src="Screenshots/table-gifts.png" alt="Online table with gifts beside the players, and the window for choosing one" title="Online table with gifts beside the players, and the window for choosing one" width="150"></a> |
| **Friends and letters** | <a href="Screenshots/friends.png"><img src="Screenshots/friends.png" alt="Friends: who is online and at which table, the player's own link, and the coins and rewards for inviting" title="Friends: who is online and at which table, the player's own link, and the coins and rewards for inviting" width="150"></a> <a href="Screenshots/letters.png"><img src="Screenshots/letters.png" alt="Letters: the talks and who was met at a table today on the left, a talk with one letter translated on the right" title="Letters: the talks and who was met at a table today on the left, a talk with one letter translated on the right" width="150"></a> |
| **Teams** | <a href="Screenshots/teams.png"><img src="Screenshots/teams.png" alt="The hall of a team: the bank, a request and ten members with what each has invested on the left, the crystal on black marble with its ten bonuses round it, seven of them open, and the team chat on the right" title="The hall of a team: the bank, a request and ten members with what each has invested on the left, the crystal on black marble with its ten bonuses round it, seven of them open, and the team chat on the right" width="150"></a> <a href="Screenshots/teams-founding.png"><img src="Screenshots/teams-founding.png" alt="A team has just been created: its crest stands on the marble in its own light, with the name of the team under it" title="A team has just been created: its crest stands on the marble in its own light, with the name of the team under it" width="150"></a> <a href="Screenshots/crystal-cave-table.png"><img src="Screenshots/crystal-cave-table.png" alt="A table in Crystal Cave with other bonuses of a team: the crest in light over the middle, tiles of black crystal, two living frames and nameplates, and a tile opened with Crystal Eye" title="A table in Crystal Cave with other bonuses of a team: the crest in light over the middle, tiles of black crystal, two living frames and nameplates, and a tile opened with Crystal Eye" width="150"></a> <a href="Screenshots/crystal-cave-lobby.png"><img src="Screenshots/crystal-cave-lobby.png" alt="Main menu in the look Crystal Cave, the bonus of level 29" title="Main menu in the look Crystal Cave, the bonus of level 29" width="150"></a> |
| **Weekly Challenge** | <a href="Screenshots/weekly-challenge-lobby.png"><img src="Screenshots/weekly-challenge-lobby.png" alt="Main menu wheel with the Daily Pyramid, the Weekly Challenge, Boss Arena, Classic Domino and All Fives around it, and the countdown to the next Challenge" title="Main menu wheel with the Daily Pyramid, the Weekly Challenge, Boss Arena, Classic Domino and All Fives around it, and the countdown to the next Challenge" width="150"></a> <a href="Screenshots/weekly-challenge-arena.png"><img src="Screenshots/weekly-challenge-arena.png" alt="Weekly Challenge lobby: next start, prize pool, patrons, path to the final and last week's finalists" title="Weekly Challenge lobby: next start, prize pool, patrons, path to the final and last week's finalists" width="150"></a> <a href="Screenshots/weekly-challenge-bracket.png"><img src="Screenshots/weekly-challenge-bracket.png" alt="Weekly Challenge bracket: every table with its players, and the threads to the tables they went on to" title="Weekly Challenge bracket: every table with its players, and the threads to the tables they went on to" width="150"></a> <a href="Screenshots/weekly-challenge-table.png"><img src="Screenshots/weekly-challenge-table.png" alt="Weekly Challenge table mid-trick: under the points the round, the tables of the stage and the three who play best, then the table chat, and the autopilot mark on an absent player" title="Weekly Challenge table mid-trick: under the points the round, the tables of the stage and the three who play best, then the table chat, and the autopilot mark on an absent player" width="150"></a> <a href="Screenshots/weekly-challenge-final.png"><img src="Screenshots/weekly-challenge-final.png" alt="Final table result with the four prizes and the countdown back to the Challenge Lobby" title="Final table result with the four prizes and the countdown back to the Challenge Lobby" width="150"></a> |
| **Weekly League** | <a href="Screenshots/league.png"><img src="Screenshots/league.png" alt="The window of the Weekly League: the ten levels as stairs, the player's week with its points and prize, and the table of the group" title="The window of the Weekly League: the ten levels as stairs, the player's week with its points and prize, and the table of the group" width="150"></a> <a href="Screenshots/league-table.png"><img src="Screenshots/league-table.png" alt="A table of the Weekly League against three bots: under the points a panel with the round, how many of the group have played today and the first three of the week" title="A table of the Weekly League against three bots: under the points a panel with the round, how many of the group have played today and the first three of the week" width="150"></a> |
| **Classic Domino** | <a href="Screenshots/classic-lobby.png"><img src="Screenshots/classic-lobby.png" alt="Main menu wheel showing Classic Domino, with the Daily Pyramid, the Weekly Challenge and Boss Arena on the left, and All Fives and Domino Poker to switch to on the right" title="Main menu wheel showing Classic Domino, with the Daily Pyramid, the Weekly Challenge and Boss Arena on the left, and All Fives and Domino Poker to switch to on the right" width="150"></a> <a href="Screenshots/classic-table.png"><img src="Screenshots/classic-table.png" alt="Classic Domino table against bots: the line of tiles, the player's hand with the playable tiles lit, and the score panel with the open ends" title="Classic Domino table against bots: the line of tiles, the player's hand with the playable tiles lit, and the score panel with the open ends" width="150"></a> <a href="Screenshots/classic-rooms.png"><img src="Screenshots/classic-rooms.png" alt="Classic Domino's open rooms: free rooms and rooms for coins, with people, bots and free seats" title="Classic Domino's open rooms: free rooms and rooms for coins, with people, bots and free seats" width="150"></a> |
| **All Fives** | <a href="Screenshots/all-fives-table.png"><img src="Screenshots/all-fives-table.png" alt="All Fives table against bots: tiles on four arms, a number at each open end and their sum, and the points of all four players" title="All Fives table against bots: tiles on four arms, a number at each open end and their sum, and the points of all four players" width="150"></a> |
| **Daily Pyramid** | <a href="Screenshots/daily-pyramid.png"><img src="Screenshots/daily-pyramid.png" alt="Daily Pyramid table: 28 tiles in seven rows, two empty pockets, and the best of the day" title="Daily Pyramid table: 28 tiles in seven rows, two empty pockets, and the best of the day" width="150"></a> |
| **Daily Wheel** | <a href="Screenshots/daily-wheel.png"><img src="Screenshots/daily-wheel.png" alt="Daily Wheel in the Daily Rewards window: two spins ready, the prizes and the chances of each" title="Daily Wheel in the Daily Rewards window: two spins ready, the prizes and the chances of each" width="150"></a> |
| **Domino Tree** | <a href="Screenshots/domino-tree.png"><img src="Screenshots/domino-tree.png" alt="Domino Tree in the Daily Rewards window: a Coin Tree with three fruits to collect, and the five steps with their prices" title="Domino Tree in the Daily Rewards window: a Coin Tree with three fruits to collect, and the five steps with their prices" width="150"></a> |
| **Puzzles of the day** | <a href="Screenshots/daily-puzzles.png"><img src="Screenshots/daily-puzzles.png" alt="A puzzle of the day, answered: a column over each tile as high as the points it brings, the best tile lit, and why the chosen one was worse" title="A puzzle of the day, answered: a column over each tile as high as the points it brings, the best tile lit, and why the chosen one was worse" width="150"></a> |
| **The four seasons** | <a href="Screenshots/season-winter-lobby.png"><img src="Screenshots/season-winter-lobby.png" alt="Main menu in the winter look: a frozen lake at night, snowy pines and falling snow" title="Main menu in the winter look: a frozen lake at night, snowy pines and falling snow" width="150"></a> <a href="Screenshots/season-spring-table.png"><img src="Screenshots/season-spring-table.png" alt="Single-player table in the spring look: cherry blossom and petals on dark wood" title="Single-player table in the spring look: cherry blossom and petals on dark wood" width="150"></a> <a href="Screenshots/season-summer-table.png"><img src="Screenshots/season-summer-table.png" alt="Single-player table in the summer look: ferns, daisies and ears of wheat on green planks" title="Single-player table in the summer look: ferns, daisies and ears of wheat on green planks" width="150"></a> <a href="Screenshots/season-autumn-table.png"><img src="Screenshots/season-autumn-table.png" alt="Single-player table in the autumn look: red leaves, acorns and berries on brown wood" title="Single-player table in the autumn look: red leaves, acorns and berries on brown wood" width="150"></a> |
| **Profile, store and rules** | <a href="Screenshots/profile-avatars.png"><img src="Screenshots/profile-avatars.png" alt="Player profile with avatar picker" title="Player profile with avatar picker" width="84"></a> <a href="Screenshots/player-card.png"><img src="Screenshots/player-card.png" alt="Player card: banner, frame, title, team, twelve trophies, results, level in the league and rating, and the button that shares the player's link" title="Player card: banner, frame, title, team, twelve trophies, results, level in the league and rating, and the button that shares the player's link" width="84"></a> <a href="Screenshots/match-analyst.png"><img src="Screenshots/match-analyst.png" alt="Match Analyst: points lost in a finished game, round by round, with the costliest moment" title="Match Analyst" width="84"></a> <a href="Screenshots/leaderboard.png"><img src="Screenshots/leaderboard.png" alt="Global leaderboard ranked by win rate" title="Global leaderboard ranked by win rate" width="84"></a> <a href="Screenshots/leaderboard-analyst.png"><img src="Screenshots/leaderboard-analyst.png" alt="Leaderboard, tab Analyst: the week's players by the points they lose in a round, with the three winners of last week" title="Leaderboard, tab Analyst: the week's players by the points they lose in a round, with the three winners of last week" width="84"></a> <a href="Screenshots/leaderboard-teams.png"><img src="Screenshots/leaderboard-teams.png" alt="Leaderboard, tab Teams: teams by rating, with a laurel on the crests of the first three of Monday" title="Leaderboard, tab Teams: teams by rating, with a laurel on the crests of the first three of Monday" width="84"></a> <a href="Screenshots/statistics.png"><img src="Screenshots/statistics.png" alt="Personal statistics: bid accuracy and placement" title="Personal statistics: bid accuracy and placement" width="84"></a> <a href="Screenshots/store-themes.png"><img src="Screenshots/store-themes.png" alt="In-game store, Table tab: animated themes to unlock for coins, and the chosen one previewed" title="In-game store, Table tab: animated themes to unlock for coins, and the chosen one previewed" width="150"></a> <a href="Screenshots/store-tiles.png"><img src="Screenshots/store-tiles.png" alt="In-game store, Tiles tab: the Vault, materials from walnut to forged gold, and tile backs" title="In-game store, Tiles tab: the Vault, materials from walnut to forged gold, and tile backs" width="150"></a> <a href="Screenshots/store-frames.png"><img src="Screenshots/store-frames.png" alt="In-game store, Identity tab: avatar frames, with the chosen one shown on the player's own picture" title="In-game store, Identity tab: avatar frames, with the chosen one shown on the player's own picture" width="150"></a> <a href="Screenshots/store-club.png"><img src="Screenshots/store-club.png" alt="In-game store, Club tab: the winter collection" title="In-game store, Club tab: the winter collection" width="150"></a> <a href="Screenshots/settings.png"><img src="Screenshots/settings.png" alt="Settings: difficulty, audio, what is shown at the table, and the notices about teams and letters" title="Settings: difficulty, audio, what is shown at the table, and the notices about teams and letters" width="84"></a> <a href="Screenshots/rules-multiplayer.png"><img src="Screenshots/rules-multiplayer.png" alt="Multiplayer game rules dialog" title="Multiplayer game rules dialog" width="84"></a> <a href="Screenshots/rules-singleplayer.png"><img src="Screenshots/rules-singleplayer.png" alt="Single-player quick rules reference" title="Single-player quick rules reference" width="84"></a> |

## Requirements

- **Node.js 24+** (pinned in `.nvmrc`/`.node-version`, `engines` in `package.json`; the
  default SQLite storage uses the built-in `node:sqlite`)
- **npm** (the repo is an npm-workspaces monorepo with `package-lock.json`)
- Optional: **PostgreSQL** if `DATABASE_URL` is a `postgres://` or `postgresql://` URL. The Weekly League,
  the Weekly Challenge (`CUP_MODE=on`) and the rooms of Classic Domino and All Fives
  (`CLASSIC_MODE=on`) need PostgreSQL.
- Optional: **Docker** for the disposable PostgreSQL tests and the full test stack.

## Installation

```bash
git clone https://github.com/Rambo19911/Domino-Poker.git
cd Domino-Poker
npm install
```

For the multiplayer server, copy the sample config and adjust it (see
[Configuration](#configuration)):

```bash
cp .env.example .env
```

```powershell
Copy-Item .env.example .env
```

## Configuration

The server reads environment variables, or a `.env` file in the repo root
([`.env.example`](.env.example) documents every key). Everything has a working default for
local play; the rest switches on optional features.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `SERVER_PORT` (alias `HTTP_PORT`) | no | `4000` | HTTP + WebSocket port |
| `SERVER_HOST` | no | `0.0.0.0` | Bind address; use `127.0.0.1` behind a reverse proxy |
| `DATABASE_URL` | no | `./data/dev.sqlite` | SQLite file path, `:memory:`, or a `postgres://` URL |
| `NODE_ENV` | no | `development` | `production` enables strict CORS and production email rules |
| `WEB_ORIGIN` | no | `http://localhost:3000` | Allowed web origins (comma-separated), for the HTTP API and the game WebSocket; the socket always accepts `https://domino-poker.com` and its `www` address |
| `TRUST_PROXY` | no | `false` | Trust `X-Forwarded-For`; turn on only behind a proxy |
| `TURN_DURATION_MS` | no | `10000` | Multiplayer turn timer |
| `PRE_GAME_DELAY_MS`, `BOT_PACE_MS`, `TRICK_PAUSE_MS`, `ABANDON_GRACE_MS` | no | `10000`, `800`, `1700`, `60000` | Table pacing |
| `NEW_GUESTS_PER_HOUR` | no | `600` | New guests one address may bring to multiplayer in an hour (IPv6: one /64), and new sessions one account may have there; whoever has a session is always let in |
| `TEST_CLOCK_OFFSET_MS` | no | `0` | Moves the server's clock by so many milliseconds, for trying what depends on the day; ignored in production |
| `LEADERBOARD_SIZE`, `LEADERBOARD_MIN_GAMES`, `LEADERBOARD_REFRESH_MS` | no | `100`, `10`, `30000` | Leaderboard size, entry threshold, refresh |
| `PG_POOL_MAX`, `PG_POOL_IDLE_TIMEOUT_MS`, `PG_POOL_CONNECTION_TIMEOUT_MS`, `ROOM_LEASE_TTL_MS` | PostgreSQL only | `10`, `10000`, `0`, `30000` | Pool limits and room ownership leases |
| `CUP_MODE` | no | `off` | Weekly Challenge on the server (`on` needs PostgreSQL) |
| `CLASSIC_MODE` | no | `off` | Classic Domino's rooms and leaderboard on the server (`on` needs PostgreSQL) |
| `CLASSIC_FIVES` | no | `off` | All Fives on the server; does nothing without `CLASSIC_MODE=on` |
| `RESEND_API_KEY`, `EMAIL_FROM` | for email | – | Password reset, contact form, admin sign-in codes, the notice of a ban, and the mail to a team's leader who is away |
| `APP_BASE_URL` | no | `http://localhost:3000` | Base URL of the links in mails (password reset, the way to one's team) |
| `CONTACT_EMAIL` | no | `ADMIN_EMAIL` | Contact form recipient |
| `ADMIN_PASSWORD_HASH`, `ADMIN_EMAIL` | for admin | – | Enable the admin portal (together with email) |
| `ADMIN_WEB_ORIGIN` | no | `http://localhost:3001` | Allowed admin origin |
| `TRANSLATE_ENABLED`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_APPLICATION_CREDENTIALS` | for translation | `off` | Live translation of chats and letters (Google Cloud Translation) |
| `TRANSLATE_LOCATION`, `TRANSLATE_DAILY_CHAR_LIMIT`, `TRANSLATE_MONTHLY_CHAR_LIMIT`, `TRANSLATE_RATE_LIMIT_PER_MINUTE`, `TRANSLATE_CACHE_MAX_ENTRIES` | no | `global`, `16000`, `500000`, `30`, `1000` | Translation limits |
| `MP_ACTION_LOG`, `MP_ACTION_LOG_DIR` | no | `off`, `logs` | Debug log of multiplayer actions |
| `UPDATE_DIR` | no | – | Folder shared with the updater; without it the update service sleeps (set by `deploy/release/setup.sh`) |
| `UPDATE_COUNTDOWN_MS`, `UPDATE_EMERGENCY_MS`, `UPDATE_NIGHT_HOUR`, `UPDATE_TIME_ZONE` | no | `600000`, `120000`, `4`, `Europe/Riga` | Countdown before a restart, the emergency one, and the hour at which it starts if games never stop |

Web and admin build-time variables:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_MP_WS_URL` | no | `ws(s)://<host>:4000/ws` | WebSocket URL override for the web app |
| `NEXT_PUBLIC_CUP_MODE` | no | `off` | Show the Weekly Challenge in the web app (must match `CUP_MODE`) |
| `NEXT_PUBLIC_CLASSIC_MODE` | no | `off` | Show Classic Domino in the web app (must match `CLASSIC_MODE`) |
| `NEXT_PUBLIC_CLASSIC_FIVES` | no | `off` | Show All Fives in the web app, together with `NEXT_PUBLIC_CLASSIC_MODE` (must match `CLASSIC_FIVES`) |
| `NEXT_PUBLIC_ADMIN_API_BASE` | no | `localhost:4000` in dev, same origin in production | Admin portal API base |

## Usage

### Quick start on Windows (one click)

On Windows you can launch the whole game with the bundled batch script instead of running npm
commands by hand — just double-click it (or run it from the repo root):

```bat
start-domino-poker.bat
```

It will:

- check that **Node.js** and **npm** are installed,
- run `npm install` automatically on the first run,
- free ports `3000` (web) and `4000` (server) if they are busy,
- start the **multiplayer server** and the **web client** in separate windows (plus the
  **admin portal** on port `3001` when the server has admin enabled), and
- open the game at `http://127.0.0.1:3000` once both are ready (so single-player **and**
  multiplayer work).

Optional environment overrides: `DOMINO_PORT` (web, default `3000`), `DOMINO_SERVER_PORT`
(server, default `4000`), `DOMINO_HOST`, `DOMINO_SERVER_HOST`, `DOMINO_ADMIN_PORT` (default
`3001`), `DOMINO_ADMIN_HOST`, `DOMINO_WAIT_SECONDS` (startup timeout, default `90`), and
`DOMINO_NO_OPEN=1` to skip auto-opening the browser. Close the spawned windows to stop the
game.

On macOS/Linux (or if you prefer running things manually), use the steps below.

### Run single-player (browser only)

```bash
npm run dev
```

Open the local URL printed by Next.js. Choose **Single Player** for the offline table.

Classic Domino is behind a switch. Its matches against bots need nothing else:

```bash
NEXT_PUBLIC_CLASSIC_MODE=on npm run dev
```

```powershell
$env:NEXT_PUBLIC_CLASSIC_MODE = "on"; npm run dev
```

All Fives has a switch of its own beside it: add `NEXT_PUBLIC_CLASSIC_FIVES=on` in the same way.

### Run multiplayer locally (server + web)

Open two terminals from the repo root:

```bash
# Terminal 1 — authoritative server (builds core → shared → server, then runs on port 4000)
npm run dev:server

# Terminal 2 — web client
npm run dev
```

Then, to play with four humans on one machine, open **four separate browser sessions** (e.g.
one normal window + one incognito per browser, so each gets its own identity), go to
**Multiplayer → Lobby** in each, and:

1. One player creates a room (optionally fill empty seats with bots).
2. Others join the room from the list, or with its code or link (a private room needs one of the two).
3. The host starts the game (from the room screen, or the **Start** button in the lobby list).
4. Bid and play; the server runs the per-turn countdown and auto-plays on timeout.

### Game rules

The full Domino Poker rules are available in the [`docs`](docs) folder:

- [`docs/Domino pokera Noteikumi.md`](docs/Domino%20pokera%20Noteikumi.md) — complete Latvian game rules.
- [`docs/domino_poker_rules_summary.md`](docs/domino_poker_rules_summary.md) — compact rules summary.
- [`docs/PUNKTU_SISTEMA_PIEMERI.md`](docs/PUNKTU_SISTEMA_PIEMERI.md) — scoring examples.
- [`docs/game_strategy.md`](docs/game_strategy.md) — a few notes on influencing the game (Latvian).

The game shows Classic Domino's and All Fives' rules in their lobbies (**Game rules**) and, on a computer, at their
tables, and the Daily Pyramid's in its window and at its table. The rules of Teams, with a table
of what each level of the crystal costs and pays and with what each bonus does, stand behind the question mark in Teams,
and those of the Weekly League behind the one in its window.
Public pages in 21 languages: `/en/teams`, `/en/league` and `/en/daily-pyramid` in every build,
`/en/classic-domino-rules`, `/en/all-fives-rules` and `/en/weekly-cup` in builds with that game's
switches on.

A deeper **tactical guide** — describing ways to influence the flow of a game — also exists,
but it is kept private and is not published in this repository.

## Development

```bash
npm run dev            # Web app (single-player + multiplayer UI) in dev mode
npm run dev:server     # Build core → shared → server and run the authoritative MP server
npm run build          # Build all workspaces
npm run typecheck      # TypeScript checks for all workspaces
npm run lint           # ESLint
npm run test           # Vitest unit tests across workspaces (core, shared, analyst, server, web, admin, tools)
npm run test:all       # Every test, those the other commands skip included (needs Docker)
npm run test:coverage  # The same with coverage
npm run test:web       # Playwright web e2e tests
npm run test:postgres:docker # Start disposable Docker PostgreSQL, run Postgres integration tests, clean up
npm run test:way-back  # The live release and this one take turns on one database (needs Docker)
npm run check:seo-build      # Check the built web app's SEO output (run after building apps/web)
npm run simulate       # Headless full-game simulations (determinism + invariants)
npm run simulate:league # Weeks of the league played by bots: levels, prizes and the personal rating
npm run load:local     # Local load test against a running server (e.g. -- 100)
npm run bench:bot      # Benchmark the single-player bot
npm run classic:bots   # Classic Domino bot strength table (-- --games N --hard-games M, or -- --bench)
npm run test:slow --workspace packages/core # Slow seeded samples kept out of `npm run test` (Classic hard bot)
npm run update:vps     # Prove releases and the updater on a fake VPS in Docker (-- full or -- players for the real game)
node scripts/release-notes.ts check # Every waiting release note is readable, and none is missing
node scripts/postgres-log.mjs <container> # What PostgreSQL complained of while tests ran on it, without what they provoke on purpose
node scripts/puzzles.mjs --count=10 --out=.cache/puzzles.jsonl # Make puzzles from rounds that bots play (after building the packages)
node scripts/public-images.mjs take # Take the pictures of README and the public pages anew (needs Docker and a built server)
```

`npm run test` skips the tests that need PostgreSQL, and `npm run test:web` those of the Weekly
Challenge, Classic Domino and All Fives. `npm run test:all` skips none: it starts a throwaway PostgreSQL,
runs the browser tests on the site with all of them, and names every test that no run has executed.
It takes about 50 minutes; the output of each step is in `.cache/test-all`. It and `test:way-back` build the
live release once, from the last `chore: release` commit; after a rollback name the one that runs with `LIVE_RELEASE=<tag or commit>`.

One of them alone, or all against a PostgreSQL of your own:

```bash
CUP_E2E=1 npx playwright test tests/e2e/weekly-cup    # Weekly Challenge; the specs play the server's answers
CLASSIC_E2E=1 npx playwright test tests/e2e/classic- decor.spec # Classic Domino; add E2E_DATABASE_URL for its rooms
CLASSIC_E2E=1 FIVES_E2E=1 npx playwright test tests/e2e/fives- # All Fives; add E2E_DATABASE_URL for its rooms
CUP_E2E=1 CLASSIC_E2E=1 FIVES_E2E=1 E2E_DATABASE_URL=postgres://user:password@localhost:5432/domino_e2e \
  npm run test:web                                    # the whole suite, with everything on
```

```powershell
$env:CUP_E2E = "1"; $env:CLASSIC_E2E = "1"; $env:FIVES_E2E = "1"
$env:E2E_DATABASE_URL = "postgres://user:password@localhost:5432/domino_e2e"
npm run test:web
```

`E2E_WEB_PORT` and `E2E_SERVER_PORT` move the two servers off ports 3000 and 4000.

The browser tests run on still backgrounds: moving ones are too slow without a graphics card.
`playwright.config.ts` turns that on by itself. `STILL_BACKGROUNDS=on npm run dev --workspace apps/web`
shows the same by hand; a production build ignores it.

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs build, typecheck, lint, unit
tests, the PostgreSQL tests, the web and admin builds, the SEO check and the Playwright suites
on every push to `main` and on every pull request to `main`. The Playwright suites are split into parts that run side by side.

A change that players would notice comes with a release note in `changes/unreleased/`; the format
is in [`changes/README.md`](changes/README.md).

Optional PostgreSQL storage integration check, against an already running database:

```bash
TEST_POSTGRES_DATABASE_URL=postgres://user:password@localhost:5432/domino_test \
  npm run test:postgres --workspace apps/server
```

```powershell
$env:TEST_POSTGRES_DATABASE_URL = "postgres://user:password@localhost:5432/domino_test"
npm run test:postgres --workspace apps/server
```

The tests create and drop their own schemas inside that database and verify PostgreSQL storage
round-trips, atomic coin/player-stat increments, durable reconnect sessions, room ownership
leases, and the PostgreSQL LISTEN/NOTIFY-backed fanout bus used between server instances. They also cover
the parts with tables of their own: friends, letters, teams, gifts, daily rewards, puzzles, the store, profiles, game reviews, visits, moderation,
the Weekly League, the Weekly Challenge and the rooms of Classic Domino.
Without `TEST_POSTGRES_DATABASE_URL`, the integration specs are skipped by the normal suite.

### Troubleshooting workspace links

This repo uses npm workspaces. On Windows, if a previous install was interrupted, the
workspace entries under `node_modules/@domino-poker/*` can occasionally end up as empty
regular folders instead of workspace junctions. Builds then fail with misleading errors such
as `Cannot find module '@domino-poker/shared'` or `Cannot find module
'@domino-poker/core/multiplayer'`.

First repair the install from the repo root, then verify the workspace packages resolve again:

```bash
npm install
npm ls --depth=0 --workspaces
```

CI or other clean environments should prefer `npm ci` so dependency installation starts from
a fresh lockfile-based state.

## Project Structure

```text
apps/web         Next.js web app: single-player game, multiplayer lobby/table UI, auth/profile,
                 coins, store, friends, letters, teams, Weekly League, Weekly Challenge, Classic Domino, All Fives, Daily Pyramid,
                 Daily Wheel, Domino Tree, puzzles of the day, 21-language UI, PWA
apps/server      Authoritative server (gateway, rooms, timers, storage, chat, auth, wallet,
                 stats, friends, letters, teams, daily/weekly tasks, store, boss tickets, slots, Weekly League, Weekly Challenge,
                 Classic Domino, All Fives, Daily Pyramid, Daily Wheel, Domino Tree, puzzles of the day)
apps/admin       Separate internal "Game Manager" portal (players, moderation, analytics, updates)
packages/core    Pure TypeScript rules, scoring, state, AI — incl. the `multiplayer/` zone,
                 the `slots/` math, Classic Domino's and All Fives' rules and bots (`classic/`) and the
                 Daily Pyramid's deals and solver (`pyramid/`)
packages/shared  Protocol contracts + single-source economy constants — one source of truth
packages/ai_bot  Single-player ISMCTS search bot; `engine` + `ai` consumed by apps/web
                 (standalone repo: github.com/Rambo19911/Domino_Poker_MAX_BOT)
packages/analyst The Match Analyst's engine, the maker of puzzles and the levels of the bots; runs in the browser and in Node
tools/simulators Headless full-game simulator (determinism + invariant stress tests) and the weeks of the league
tools/load-test  Local WebSocket load generator (npm run load:local)
tools/updater    Puts a waiting release on, checks it and takes it back if it does not start
changes          Release notes that wait for the next version, and how to write one
scripts          Helper scripts (Docker test stack, fake VPS, release notes, PostgreSQL tests, SEO check, public pictures, puzzles)
tests/e2e        Playwright end-to-end tests (npm run test:web)
deploy           Release scripts and deployment examples (systemd, Caddy or nginx, Docker, backups)
docs             Rules, scoring examples and strategy notes
Screenshots      Public README screenshots and the architecture diagram
```

### Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="Screenshots/architecture-dark.svg">
  <img src="Screenshots/architecture.svg" alt="Domino Poker architecture: Caddy (HTTPS) serves the Next.js web app, with bots in Web Workers for single player, and the admin panel, and passes /ws, /ws/social and the HTTP API to the Node server on :4000. Inside the server, the WebSocket gateway routes to the Domino Poker rooms, the Classic rooms (Classic Domino and All Fives) and the Weekly Challenge and League; they use the shared game rules in packages/core and settle coins through the wallet. Friends and Teams keep their bank, crystal and chat; the HTTP API serves accounts, the store and the daily rewards; a separate compute process does the slow bot search. Everything persists in PostgreSQL (SQLite in local dev). Resend sends email and Google Translation translates text. The separate updater asks the server whether anybody plays before it switches the release." width="100%">
</picture>

### How multiplayer works

```
   Browser (apps/web)                 Node server (apps/server)
 ┌────────────────────┐   WebSocket   ┌──────────────────────────────┐
 │ React UI           │  /ws (JSON)   │ Gateway (validate + route)   │
 │ MultiplayerClient  │ ────────────▶ │ RoomManager / LobbyManager   │
 │  - sends intent    │ ◀──────────── │ RoomEngine (single-writer)   │
 │  - renders snapshot│   snapshots   │   → core rules (packages/core)│
 └────────────────────┘   + events    │ StoragePort → SQLite/Postgres │
                                       └──────────────────────────────┘
```

The multiplayer work lives in a **separate zone** so it never mixes with the proven
single-player rules. Highlights:

- **Authoritative server** (`apps/server`): the server owns all game state and is the single
  source of truth. Clients send only *intent* (bid/move) and render server snapshots — they
  can't decide whether an action is accepted, so they can't cheat or desync the table.
- **Lobby + rooms**: create public/private rooms, join by list, code or link, choose seats, fill
  empty seats with bots, and start. Rooms have a 1-hour TTL.
- **Real-time WebSocket protocol**: a small typed protocol (`packages/shared`) with a strict
  validate-then-route pipeline, HELLO handshake, protocol-version check, and heartbeat. Signed-in
  pages keep a second, small connection (`/ws/social`) for news of friends, of their team and of letters.
- **Server-driven turn timers**: each turn has a countdown (default 10s, configurable). If a
  player doesn't act in time, the server auto-plays a legal move so the game never stalls.
- **Reconnect & resilience**: the client auto-reconnects with backoff; the server keeps a
  reconnect token and restores the player's room/seat and a fresh snapshot. Before the game starts,
  the seat of somebody who is gone is kept for 10 minutes in a private room or when nobody else is
  there, else for `ABANDON_GRACE_MS`; then it is free and the entry fee goes back.
- **Lobby chat with live translation**: rate-limited (token bucket) chat, broadcast to
  everyone online, with optional server-side translation (Google Cloud Translation).
- **Persistence (SQLite or PostgreSQL)**: match start (with seed), an append-only event log,
  match results, coins, player stats, and lobby chat are stored through `StoragePort`.
- **Determinism**: the multiplayer deck is shuffled from a seed, so a match is fully
  reproducible from its seed + event log (replay, recovery, fairness auditing).
- **Load-tested**: a local load-test tool drives hundreds–thousands of virtual clients; the
  server is hardened against broadcast-fanout overload (debounce + backpressure + single-pass
  serialization).

### Shuffle and deal method

Domino Poker intentionally uses a human-style domino shuffle instead of a Fisher-Yates
shuffle. For this game the current method is preferred because it better resembles how
physical domino tiles are mixed and cut before play.

The round deck is prepared as follows:

1. A full double-six set of 28 unique tiles is created.
2. The set is randomly cut.
3. The tiles are mixed with an overhand-style shuffle using small packets of 2–6 tiles.
4. The mixed set is randomly cut again.
5. The final deck is dealt sequentially: 7 tiles to each of the 4 players.

This is intentional game design and **must not be changed**. Multiplayer uses the **same
algorithm** but driven by a **seeded** random generator (instead of `Math.random`) so the deal
is deterministic and reproducible from the match seed — the shuffle "feel" is identical.

### Tech stack

- **Next.js App Router 16** + **React 19** for the web client, served as an installable **PWA**.
- **Node.js** authoritative server using the **`ws`** library, built-in **`node:sqlite`**,
  optional **PostgreSQL** via `pg`, and optional **Google Cloud Translation** for chats and letters.
- **TypeScript** across the web app, server, rules engine, AI bot, and tools.
- **Web Worker** to run the single-player ISMCTS bot off the main thread.
- **npm workspaces** for the monorepo.
- **Vitest** for unit tests in every workspace; **Playwright** for web e2e.
- **Zod** for protocol message validation.

## Deployment

The [`deploy`](deploy) folder holds examples for a single server: systemd units for the server,
web app and admin portal (`domino-*.service`), a Caddy or nginx reverse proxy
(`Caddyfile.example`, `nginx.conf.example`), Dockerfiles and backups
([`deploy/BACKUP.md`](deploy/BACKUP.md)). Production runs on PostgreSQL behind the proxy, with
`SERVER_HOST=127.0.0.1` and `TRUST_PROXY` on.

[`deploy/release`](deploy/release/README.md) puts new versions on such a server without taking the
site down: each version is built in its own folder beside the running one, waits until nobody
plays, and is taken back by itself if it does not start.

```bash
bash deploy/release/deploy.sh              # build the next version on the server and queue it
bash deploy/release/deploy.sh --now        # an emergency: players get two minutes
bash deploy/release/deploy.sh --rollback   # back to the version before
```

A full local test stack (PostgreSQL, server, web, admin, Caddy) runs in Docker; see
[`deploy/DOCKER.md`](deploy/DOCKER.md):

```bash
npm run cup:up       # build and start the stack
npm run cup:smoke    # end-to-end checks; the full run resets the test database (-- --quick keeps it)
npm run cup:down     # stop it
```

The Weekly Challenge is always on there; `CLASSIC_MODE=on npm run cup:up` turns Classic Domino
on as well, and `CLASSIC_FIVES=on npm run cup:up` both Classic Domino and All Fives.

`cup:reset`, `cup:near`, `cup:fill` and `cup:short` set the Weekly Challenge into specific
states for testing. Database migrations run with `npm run migrate --workspace apps/server`.

Several files that affect how the game runs on the server are intentionally gitignored (see
[Contributing](#contributing)).

## Roadmap

**Working:** single-player vs. the ISMCTS bot (3 difficulties); multiplayer lobby, rooms,
bot-fill, real-time play, server turn timers + timeout auto-play, reconnect; lobby and table chat with
live translation; SQLite/PostgreSQL persistence; a local load test; optional accounts with
profiles, avatars, stats, and a global leaderboard with tabs for Match Analyst and for teams; the gold-coin economy (welcome bonus,
single-player rewards, paid multiplayer rooms with 70/30 pot split); an in-game store with
tile materials, engravings and backs, avatar frames, titles, nameplates, banners, emblems, slams,
victory animations, sound packs, stickers, six animated themes and the advisor in five levels; daily and weekly tasks; in-game hints; Domino Slots; deep
per-player statistics; the Boss Arena; player cards with trophies; reactions, stickers and gifts;
friends, calls to a table and invitations by link; letters between players; teams with a crest, a bank, a crystal with ten bonuses, and a chat; seasonal collections, each with a look of its own; an analysis of every bid and tile of finished games; a 21-language UI; email-based password reset; an internal
admin/moderation portal; an installable PWA with a responsive desktop/mobile UI.

**Weekly Challenge**: a weekly live knockout tournament with
registration, check-in, patrons, an adaptive bracket, autopilot, spectators, table chat, a champions
history and an admin page for emergency control.

**Weekly League**: a game a day with the same tiles for the whole group, ten levels, weekly prizes, a personal
rating and a public page in 21 languages.

**Classic Domino**: matches against three bots at three levels, open
rooms with entry fees, spectators, table chat and rematches, its own leaderboard and
statistics, first-match hints and a public rules page in 21 languages.

**Daily Pyramid**: one deal a day for everyone, the list of the day, coins
for clearing it, practice at three levels and a public rules page in 21 languages.

**Daily Wheel**: a free spin for a finished game, up to three a day, a golden
spin for every seventh day with one, and the daily and weekly tasks in the same window.

**Domino Tree**: planted and grown in five steps for coins, a fruit with coins
for every day with a finished game, and its place on the player card.

**Puzzles of the day**: three a day, the same for everyone, coins for answering them, practice
without coins, and the title The Solver for 100 right answers.

**All Fives**: matches against the three bots, open rooms with entry fees, its
own leaderboard and statistics, first-match hints and a public rules page in 21 languages.

**Update service**: releases that wait for a quiet moment, the countdown
and refunds, What's new in 21 languages and the admin page for updates. Tested on a fake
VPS; the live site runs on it since version 8.4, and 8.5 was the first release it switched by itself.

**Not done yet / intentionally deferred (post-MVP):** ranked matchmaking; full horizontal
scaling with active room failover; table chat in Domino Poker's multiplayer rooms.

**By design:** multiplayer seats are filled with a lightweight heuristic bot, not the
single-player search bot. A bot that wins most games would take the point out of playing
against other people.

## Contributing

Contributions are welcome. A few ground rules that keep the codebase healthy:

- **Do not mix multiplayer and single-player logic.** Multiplayer code lives in `apps/server`
  and `packages/core/multiplayer`; keep determinism and server logic there.
- **Do not change the shuffle/deal algorithm** (it is intentional game design).
- **Rules live only in `packages/core`** — don't reimplement them in the client or server.
  Client-side rule helper use is allowed only for non-authoritative UI hints; the server still
  validates and rejects illegal actions.
- **The economy is server-authoritative.** All coin changes flow through the wallet's atomic,
  idempotent ledger; `packages/shared/src/economy.ts` is the single source for amounts/splits.
  The web only displays balances.
- Add tests for changes (every workspace uses Vitest). Run
  `npm run typecheck && npm run test` before opening a PR.

Key design rules (please preserve these when contributing):

- **One source of rules.** All game logic lives in `packages/core`. The server and clients
  must not reimplement rules locally. The multiplayer engine reuses core rules through a
  dedicated `core/multiplayer` zone; the web client may call shared core helpers only for
  non-authoritative display hints, never to accept or reject a move.
- **Single-writer per room.** Every state change for a room goes through `RoomEngine.dispatch`
  (serialized). This is the only place room state mutates.
- **Server is the time, state & money authority.** The server overrides client timestamps,
  assigns event sequence numbers, decides acceptance, and owns every coin balance change
  (atomic, idempotent ledger). Clients render snapshots and display balances; they never
  decide them.
- **Multiplayer determinism stays in the multiplayer zone.** Single-player uses `Math.random`;
  multiplayer uses a seeded RNG so games are reproducible. These are intentionally separate.
- **Persistence is DB-agnostic and async.** `StoragePort` is a `Promise`-based interface.
  `DATABASE_URL` selects SQLite file paths/`:memory:` or PostgreSQL URLs (`postgres://` /
  `postgresql://`) without changing server call sites.
- **PostgreSQL multi-instance mode is a foundation, not full failover.** It provides shared
  storage, durable reconnect sessions, room ownership leases, and cross-instance fanout.
  Active room state still lives in the owning Node process, so production multi-instance
  deploys need room-affinity/owner routing before claiming per-game crash failover.

> **Note for would-be contributors.** Several files that affect how the game runs on the
> **server** are intentionally **gitignored** (deployment, scaling, environment, and internal
> design notes), so a clean clone does not contain everything needed for a full production
> deploy. If you're serious about helping with development, get in touch first — including
> through the in-game **Settings → About** contact form — and the relevant pieces can be
> shared.

## License

This project is licensed under the [Apache License 2.0](LICENSE).

<!-- readme-sync: 09136dbd -->
