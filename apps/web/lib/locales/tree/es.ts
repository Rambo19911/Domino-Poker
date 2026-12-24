import type { TreeMessages } from "./types";

export const es = {
  treeStep1: "Brote",
  treeStep2: "Arbolito",
  treeStep3: "Árbol de monedas",
  treeStep4: "Árbol de coronas",
  treeStep5: "Árbol de estrellas",
  treePlantTitle: "Planta tu árbol",
  treePlantText: "Plántalo una vez con monedas. Después, cada día que terminas una partida da un fruto con monedas. Con más días jugados y más monedas puedes hacerlo crecer. Un día sin jugar no cuesta nada.",
  treeText: {
    one: "{count} día jugado hasta ahora. Cada día que terminas una partida crece un fruto; los últimos {keep} te esperan.",
    other: "{count} días jugados hasta ahora. Cada día que terminas una partida crece un fruto; los últimos {keep} te esperan."
  },
  treeCollect: "Recoger {coins}",
  treeNoFruit: "Sin frutos ahora. Termina una partida hoy y crecerá uno.",
  treeCollected: "Recogido hoy. El siguiente fruto crecerá en tu próximo día jugado.",
  treePerDay: "{coins} por día jugado",
  treePayback: {
    one: "se amortiza en {count} día jugado",
    other: "se amortiza en {count} días jugados"
  },
  treeNeedsDays: {
    one: "necesita {count} día",
    other: "necesita {count} días"
  },
  treeNow: "Actual",
  treeGrown: "Superado",
  treePlant: "Plantarlo por {coins}",
  treeGrow: "Hacerlo crecer por {coins}",
  treeCoinsShort: "{have} de {price} monedas",
  treeDaysShort: {
    one: "{count} día jugado más para crecer",
    other: "{count} días jugados más para crecer"
  },
  treeAskPlant: {
    one: "¿Plantar un {name} por {price} monedas? Suma {coins} monedas a cada día jugado, así que se amortiza en {count} día jugado. Esto no se puede deshacer.",
    other: "¿Plantar un {name} por {price} monedas? Suma {coins} monedas a cada día jugado, así que se amortiza en {count} días jugados. Esto no se puede deshacer."
  },
  treeAskGrow: {
    one: "¿Convertirlo en un {name} por {price} monedas? Suma {coins} monedas a cada día jugado, así que se amortiza en {count} día jugado. Esto no se puede deshacer.",
    other: "¿Convertirlo en un {name} por {price} monedas? Suma {coins} monedas a cada día jugado, así que se amortiza en {count} días jugados. Esto no se puede deshacer."
  },
  treeAskNo: "Ahora no",
  treeAskYes: "Hacerlo crecer",
  treeFull: "Tu árbol ya creció por completo.",
  treeReset: "Nuevo día en {time}",
  treeOnCard: "Árbol de dominó: {name}",
  treeError: "No se pudo hacer ahora mismo. Inténtalo de nuevo."
} as const satisfies TreeMessages;
