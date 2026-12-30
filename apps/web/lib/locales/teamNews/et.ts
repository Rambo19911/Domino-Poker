import type { TeamNewsMessages } from "./types";

export const et = {
  crestWaiting: {
    one: "{team}: {count} taotlus",
    other: "{team}: {count} taotlust"
  },
  crestNew: "{team}: midagi uut",
  newInTeams: {
    one: "{count} uus Teamsis",
    other: "{count} uut Teamsis"
  },
  newLetters: {
    one: "{count} uus sõnum",
    other: "{count} uut sõnumit"
  },
  newOfAll: {
    one: "{count} uus",
    other: "{count} uut"
  },
  wrote: "{name} kirjutas Teamsis",
  sentLetter: "{name} saatis sulle sõnumi",
  asksFor: "{name} küsib {coins}",
  wantsToJoin: "{name} soovib liituda",
  received: "Sa said {coins}",
  declined: "Sinu taotlus lükati tagasi",
  expired: "Sinu taotlus aegus",
  notAccepted: "Tiim {team} ei võtnud sind vastu",
  reasonGiven: "Põhjus: {reason}",
  youAreIn: "Oled nüüd tiimis {team}",
  youWereRemoved: "Sind eemaldati tiimist {team}",
  youAreLeader: "Oled nüüd kapten",
  joined: "{name} liitus tiimiga",
  left: "{name} lahkus tiimist",
  removed: "{name} eemaldati tiimist",
  newLeader: "{name} on nüüd kapten",
  deposited: "{name} pani kassasse {coins}",
  gave: "{by} andis mängijale {name} {coins}",
  invested: "{name} investeeris kristalli {coins}",
  eventLevel: "Kristall jõudis {level}. tasemele",
  nextPays: "{next}. tase toob kassasse kuni {coins} päevas",
  levelPays: "{level}. tase: kuni {now} päevas, varem {before}",
  disbanding: {
    one: "Tiim {team} suletakse {count} päeva pärast",
    other: "Tiim {team} suletakse {count} päeva pärast"
  },
  disbandingOff: "Tiim {team} jääb alles",
  noticesSwitch: "Tiimide ja sõnumite teavitused",
  noticesSwitchFirst: "Tiimide teavitused",
  eyeButton: "Ava kivi",
  eyePick: "Vali teise mängija kivi",
  eyeBack: "Ava mängija {name} {nth}. kivi",
  eyeSeen: "Mängijal {name} on {tile}",
  eyeOpenedOther: "Mängija {name} kivi avati",
  eyeOpenedYours: "Sinu kivi {tile} avati",
  eyeUsed: "Oled selles voorus juba ühe kivi avanud.",
  eyeChangedBid: "Silmaga: pakkumine {now}, mitte {before}",
  eyeChangedPlay: "Silmaga: {now}, mitte {before}",
  eyeNotYourTurn: "Saad kivi avada ainult oma käigu ajal.",
  eyeGone: "Seda kivi ei saa enam avada."
} as const satisfies TeamNewsMessages;
