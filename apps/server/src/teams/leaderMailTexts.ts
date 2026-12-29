import type { GameLanguage } from "@domino-poker/shared";

/**
 * The mail to a leader who is away, in plain text. {team}: the name of the team. {days}: how many are left, always 3; the words
 * around it are right for that number alone. {url}: where Teams opens.
 */
export const LEADER_MAIL: Readonly<Record<GameLanguage, { readonly subject: string; readonly body: string }>> = {
  en: {
    subject: "Your team {team} needs its leader",
    body: "Hello,\n\nYou are the leader of the team {team} in Domino Poker, and you have not opened the game for a while.\n\nIf you do not come back within {days} days, another member becomes the leader. You stay in the team as a member.\n\n{url}\n\nYou get this message once each time you are away for so long."
  },
  lv: {
    subject: "Tavai komandai „{team}” vajadzīgs līderis",
    body: "Sveiki!\n\nTu esi Domino Poker komandas „{team}” līderis un jau kādu laiku neienāc spēlē.\n\nJa {days} dienu laikā neatgriezīsies, par līderi kļūs cits dalībnieks. Tu paliksi komandā kā dalībnieks.\n\n{url}\n\nIkreiz, kad tik ilgi neesi spēlē, tu saņem šo ziņu tikai vienu reizi."
  },
  et: {
    subject: "Sinu tiim „{team}“ vajab oma kaptenit",
    body: "Tere!\n\nOled mängus Domino Poker tiimi „{team}“ kapten ja pole mängu mõnda aega avanud.\n\nKui sa {days} päeva jooksul tagasi ei tule, saab kapteniks teine liige. Sina jääd tiimi liikmeks.\n\n{url}\n\nIga kord, kui oled nii kaua eemal, saad selle kirja ainult korra."
  },
  lt: {
    subject: "Jūsų komandai „{team}“ reikia kapitono",
    body: "Sveiki,\n\nesate „Domino Poker“ komandos „{team}“ kapitonas ir jau kurį laiką neatidarėte žaidimo.\n\nJei per {days} dienas negrįšite, kitas narys taps kapitonu. Jūs liksite komandos nariu.\n\n{url}\n\nKaskart, kai taip ilgai nesilankote žaidime, gaunate tik vieną tokį laišką."
  },
  pl: {
    subject: "Twoja drużyna {team} potrzebuje kapitana",
    body: "Cześć,\n\njesteś kapitanem drużyny „{team}” w Domino Poker i od jakiegoś czasu nie zaglądasz do gry.\n\nJeśli nie wrócisz w ciągu {days} dni, rolę kapitana przejmie inny członek drużyny. Ty zostaniesz w drużynie jako jej członek.\n\n{url}\n\nTę wiadomość dostajesz tylko raz przy każdej tak długiej przerwie w grze."
  },
  de: {
    subject: "Dein Team „{team}“ braucht seinen Kapitän",
    body: "Hallo,\n\ndu bist Kapitän des Teams „{team}“ bei Domino Poker und hast das Spiel schon eine Weile nicht mehr geöffnet.\n\nWenn du innerhalb von {days} Tagen nicht zurückkommst, wird ein anderes Mitglied Kapitän. Du bleibst als Mitglied im Team.\n\n{url}\n\nDu bekommst diese Nachricht immer nur einmal, wenn du so lange nicht da bist."
  },
  fr: {
    subject: "Votre équipe « {team} » a besoin de son capitaine",
    body: "Bonjour,\n\nVous êtes capitaine de l'équipe « {team} » sur Domino Poker et vous n'avez pas ouvert le jeu depuis un moment.\n\nSi vous ne revenez pas d'ici {days} jours, un autre membre deviendra capitaine. Vous resterez membre de l'équipe.\n\n{url}\n\nVous ne recevez ce message qu'une seule fois quand vous vous absentez aussi longtemps."
  },
  es: {
    subject: "Tu equipo {team} necesita a su líder",
    body: "Hola:\n\nEres líder del equipo {team} en Domino Poker y llevas un tiempo sin abrir el juego.\n\nSi no vuelves a entrar en los próximos {days} días, otro miembro pasará a ser líder. Seguirás en el equipo como miembro.\n\n{url}\n\nSolo recibes este mensaje una vez cuando pasas tanto tiempo sin entrar."
  },
  sv: {
    subject: "Ditt lag {team} behöver sin lagledare",
    body: "Hej,\n\nDu är lagledare för laget {team} i Domino Poker och har inte öppnat spelet på ett tag.\n\nOm du inte kommer tillbaka inom {days} dagar blir en annan medlem lagledare. Du stannar kvar i laget som medlem.\n\n{url}\n\nDu får bara ett sådant här meddelande varje gång du är borta så länge."
  },
  no: {
    subject: "Laget ditt «{team}» trenger kapteinen sin",
    body: "Hei!\n\nDu er kaptein for laget «{team}» i Domino Poker, og du har ikke åpnet spillet på en stund.\n\nHvis du ikke kommer tilbake innen {days} dager, blir et annet medlem kaptein. Du blir værende i laget som medlem.\n\n{url}\n\nDu får bare én slik melding hver gang du er borte så lenge."
  },
  fi: {
    subject: "Joukkueesi \"{team}\" tarvitsee kapteeniaan",
    body: "Hei,\n\nolet joukkueen \"{team}\" kapteeni Domino Pokerissa etkä ole avannut peliä vähään aikaan.\n\nJos et palaa peliin {days} päivän kuluessa, toinen jäsen nousee kapteeniksi. Pysyt joukkueessa jäsenenä.\n\n{url}\n\nAina kun olet näin kauan poissa, saat tämän viestin vain kerran."
  },
  da: {
    subject: "Dit hold {team} har brug for sin kaptajn",
    body: "Hej,\n\nDu er kaptajn for holdet {team} i Domino Poker, og du har ikke åbnet spillet i et stykke tid.\n\nHvis du ikke vender tilbage inden for {days} dage, bliver et andet medlem kaptajn. Du bliver på holdet som medlem.\n\n{url}\n\nDu får kun denne besked én gang, hver gang du er væk så længe."
  },
  it: {
    subject: "La tua squadra \"{team}\" ha bisogno del suo capitano",
    body: "Ciao,\n\nSei il capitano della squadra \"{team}\" su Domino Poker e non apri il gioco da un po'.\n\nSe non torni entro {days} giorni, un altro membro diventerà capitano. Tu resterai nella squadra come membro.\n\n{url}\n\nRicevi questo messaggio una sola volta quando resti assente così a lungo."
  },
  nl: {
    subject: "Je team {team} heeft zijn aanvoerder nodig",
    body: "Hallo,\n\nJe bent de aanvoerder van team {team} in Domino Poker en je hebt het spel al een tijdje niet geopend.\n\nAls je niet binnen {days} dagen terugkomt, wordt een ander lid de aanvoerder. Je blijft wel lid van het team.\n\n{url}\n\nTelkens als je zo lang afwezig bent, krijg je dit bericht maar één keer."
  },
  cs: {
    subject: "Váš tým {team} potřebuje svého kapitána",
    body: "Dobrý den,\n\njste kapitánem týmu {team} v Domino Pokeru a už nějakou dobu nejste ve hře.\n\nPokud hru do {days} dnů neotevřete, stane se kapitánem jiný člen. V týmu zůstanete jako člen.\n\n{url}\n\nTuto zprávu dostanete vždy jen jednou, když jste tak dlouho pryč."
  },
  uk: {
    subject: "Вашій команді «{team}» потрібен капітан",
    body: "Вітаємо!\n\nВи капітан команди «{team}» у Domino Poker і давно не заходите в гру.\n\nЯкщо ви не повернетеся протягом {days} днів, інший учасник стане капітаном. Ви залишитеся в команді як учасник.\n\n{url}\n\nВи отримуєте цей лист лише раз за кожну таку довгу перерву."
  },
  ro: {
    subject: "Echipa ta „{team}” are nevoie de căpitanul ei",
    body: "Salut,\n\nEști căpitanul echipei „{team}” din Domino Poker și nu ai mai deschis jocul de ceva timp.\n\nDacă nu revii în următoarele {days} zile, un alt membru devine căpitan. Tu rămâi în echipă ca membru.\n\n{url}\n\nPrimești acest mesaj o singură dată ori de câte ori lipsești atât de mult."
  },
  pt: {
    subject: "A tua equipa {team} precisa do seu capitão",
    body: "Olá,\n\nÉs capitão da equipa {team} no Domino Poker e não abres o jogo há algum tempo.\n\nSe não voltares nos próximos {days} dias, outro membro passa a ser capitão. Continuas na equipa como membro.\n\n{url}\n\nRecebes esta mensagem apenas uma vez sempre que ficas tanto tempo ausente."
  },
  sk: {
    subject: "Váš tím {team} potrebuje svojho kapitána",
    body: "Dobrý deň,\n\nste kapitánom tímu {team} v hre Domino Poker a už nejaký čas ste ju neotvorili.\n\nAk sa do {days} dní nevrátite, kapitánom sa stane iný člen. V tíme zostanete ako člen.\n\n{url}\n\nTúto správu dostanete len raz, vždy keď v hre tak dlho nie ste."
  },
  hu: {
    subject: "A csapatodnak ({team}) szüksége van a kapitányára",
    body: "Szia!\n\nA Domino Pokerben a(z) {team} csapat kapitánya vagy, és egy ideje nem nyitottad meg a játékot.\n\nHa {days} napon belül nem térsz vissza, egy másik tag lesz a kapitány. Te tagként a csapatban maradsz.\n\n{url}\n\nEzt az üzenetet minden alkalommal csak egyszer kapod meg, amikor ennyi ideig távol vagy."
  },
  be: {
    subject: "Вашай камандзе «{team}» патрэбен капітан",
    body: "Вітаем!\n\nВы капітан каманды «{team}» у Domino Poker і даўно не адкрывалі гульню.\n\nКалі вы не вернецеся ў найбліжэйшыя {days} дні, іншы ўдзельнік стане капітанам. Вы застанецеся ў камандзе як удзельнік.\n\n{url}\n\nГэты ліст прыходзіць толькі адзін раз за кожны такі доўгі перапынак у гульні."
  }
};
