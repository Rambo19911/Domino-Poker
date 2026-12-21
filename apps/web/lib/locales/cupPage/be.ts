import type { CupPageMessages } from "./types";

/** The public Weekly Cup page's own texts, Belarusian. Machine-translated from English, to be proofread; the keys are English's (`en.ts`). */
export const be = {
  title: "{cup} — штотыднёвы турнір {site}",
  description: "Штотыднёвы турнір {site}: як праходзіць турнір на выбыванне ўжывую, рэгістрацыя і пацвярджэнне ўдзелу, кантроль часу і падзел прызавога фонду.",
  lead: "{cup} — гэта штотыднёвы турнір {site}: турнір на выбыванне ўжывую, у якім можа ўзяць удзел кожны гулец з уліковым запісам. Уступны ўзнос і прызы — гэта залатыя манеты, віртуальная валюта гульні без рэальнай вартасці.",
  contents: "Змест",
  starts: "Пачатак штотыдзень",
  play: "Адкрыць турнір у гульні",
  footer: "{cup} — частка {site}, бясплатнай браўзернай гульні з адкрытым кодам.",
  shareImageAlt: "{cup}: агляд турніру з адкрытай рэгістрацыяй, на якім бачны адлік да наступнага старту, прызавы фонд і яго падзел паміж фіналістамі, шлях ад адбору да фіналу і эмблема Weekly Cup."
} as const satisfies CupPageMessages;
