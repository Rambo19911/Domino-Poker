/** English. This file defines the keys: every other language has the same ones, with the same placeholders. */
export const en = {
  crestWaiting: {
    one: "{team}: {count} request",
    other: "{team}: {count} requests"
  },
  crestNew: "{team}: something new",
  newInTeams: {
    one: "{count} new in Teams",
    other: "{count} new in Teams"
  },
  newLetters: {
    one: "{count} new letter",
    other: "{count} new letters"
  },
  newOfAll: {
    one: "{count} new",
    other: "{count} new"
  },
  wrote: "{name} wrote in Teams",
  sentLetter: "{name} sent you a letter",
  asksFor: "{name} asks for {coins}",
  wantsToJoin: "{name} wants to join",
  received: "You received {coins}",
  declined: "Your request was declined",
  expired: "Your request has expired",
  notAccepted: "{team} did not accept you",
  reasonGiven: "Reason: {reason}",
  youAreIn: "You are now in {team}",
  youWereRemoved: "You were removed from {team}",
  youAreLeader: "You are the leader now",
  joined: "{name} joined the team",
  left: "{name} left the team",
  removed: "{name} was removed from the team",
  newLeader: "{name} is the leader now",
  deposited: "{name} put {coins} into the bank",
  gave: "{by} gave {coins} to {name}",
  invested: "{name} invested {coins} in the crystal",
  eventLevel: "The crystal reached level {level}",
  nextPays: "Level {next} pays the bank up to {coins} a day",
  levelPays: "Level {level}: up to {now} a day, before {before}",
  disbanding: {
    one: "{team} closes in {count} day",
    other: "{team} closes in {count} days"
  },
  disbandingOff: "{team} stays",
  noticesSwitch: "Notices about teams and letters",
  noticesSwitchFirst: "Notices about teams",
  eyeButton: "Open a tile",
  eyePick: "Pick a tile of another player",
  eyeBack: "Open tile {nth} of {name}",
  eyeSeen: "{name} has {tile}",
  eyeOpenedOther: "A tile of {name} was opened",
  eyeOpenedYours: "Your tile {tile} was opened",
  eyeUsed: "You have already opened a tile this round.",
  eyeChangedBid: "With the Eye: bid {now} instead of {before}",
  eyeChangedPlay: "With the Eye: {now} instead of {before}",
  eyeNotYourTurn: "You can open a tile only when it is your turn.",
  eyeGone: "This tile can no longer be opened."
} as const;
