import { expect, type Page, type Route } from "@playwright/test";
import { DESIGN_SIZE, getAssetDefinition, type AssetId, type Rect } from "../../apps/web/components/slots/config/assetManifest";
import { HUD_HIT_AREAS, HUD_TEXTS, JACKPOT_VALUE_TEXT } from "../../apps/web/components/slots/config/layout";
import { newcomer } from "./newcomer";
import { serverOrigin } from "./ports";
import { samePicture } from "./same-picture";
import { test } from "./strong-computer";

/**
 * T7.3 — Domino Slots pilnais pārlūka ceļš.
 *
 * Šis ir VIENĪGAIS tests, kas reāli montē PixiJS spēli: līdz Fāzei 6 neviens neimportēja
 * `SlotsGameLoader`, tāpēc renderētājam nebija izpildlaika seguma (sk. plāna §5).
 *
 * Kontu izveido pret servera `/auth/register` (playwright.config.ts serveris iet ar
 * `DATABASE_URL=":memory:"`, tāpēc konts ir īslaicīgs un pazūd līdz ar procesu).
 * Tokens tiek ielikts `localStorage` pirms lapas skripta, jo tieši tā app hidratē sesiju.
 */

const AUTH_TOKEN_STORAGE_KEY = "domino-poker-auth-token";
/** Katram laidienam savs konts. */
const suffix = `${Date.now()}`.slice(-6);
const account = {
  username: `slots${suffix}`,
  password: "Slots-e2e-1234",
  email: `slots${suffix}@example.com`
};

let token = "";

test.beforeAll(async ({ request }) => {
  const response = await request.post(`${serverOrigin}/auth/register`, { headers: newcomer(), data: account });
  expect(response.ok(), `register failed: ${response.status()} ${await response.text()}`).toBe(true);
  token = ((await response.json()) as { token: string }).token;
  expect(token).toBeTruthy();
});

async function signIn(page: Page): Promise<void> {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key as string, value as string),
    [AUTH_TOKEN_STORAGE_KEY, token]
  );
}

/** Konsoles kļūdas + neveiksmīgi tīkla pieprasījumi, ko katrs tests apgalvo kā tukšus. */
function collectFailures(page: Page): { errors: string[]; notFound: string[] } {
  const errors: string[] = [];
  const notFound: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() === 404) notFound.push(response.url());
  });
  return { errors, notFound };
}

/** Where on the page a part of the game's drawing is. */
async function onPage(page: Page, { x, y, width, height }: Rect): Promise<Rect> {
  const box = (await page.locator(".slotsGameRoot canvas").boundingBox())!;
  const scale = Math.min(box.width / DESIGN_SIZE.width, box.height / DESIGN_SIZE.height);
  const left = box.x + (box.width - DESIGN_SIZE.width * scale) / 2, top = box.y + (box.height - DESIGN_SIZE.height * scale) / 2;
  return { x: left + x * scale, y: top + y * scale, width: width * scale, height: height * scale };
}

test("anonīms lietotājs slotu ikonu neredz", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Store" })).toBeVisible();

  expect(await page.locator(".lobbySlotsButton").count()).toBe(0);
});

test("autentificēts darbvirsmas lietotājs redz ikonu, un Pixi ielādējas TIKAI pēc klikšķa", async ({
  page
}) => {
  test.setTimeout(120_000);
  const failures = collectFailures(page);
  const slotAssets: string[] = [];
  const pixiChunks: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (/\/assets\/slots\//u.test(url)) slotAssets.push(url);
    // T5.2 dinamiskā robeža attiecas gan uz visu spēles grafiku, GAN uz pašu PixiJS (~376 KiB).
    if (/pixi/iu.test(url) && /\.js(\?|$)/u.test(url)) pixiChunks.push(url);
  });

  await signIn(page);
  await page.goto("/");

  const icon = page.locator(".lobbySlotsButton");
  await expect(icon).toBeVisible();

  // T7.6 bundle budžets: pirms klikšķa lobijs NEDRĪKST būt vilcis ne slotu aktīvus,
  // ne PixiJS chunk.
  expect(slotAssets).toEqual([]);
  expect(pixiChunks).toEqual([]);

  await icon.click();

  const dialog = page.getByRole("dialog", { name: "Domino Slots" });
  await expect(dialog).toBeVisible();
  // Spēle ir ielādējusies, kad pieejamības proxy pogas eksistē (tās veido `GameApp`).
  await expect(page.getByRole("button", { name: "Spin", exact: true })).toBeEnabled({ timeout: 90_000 });
  expect(slotAssets.length).toBeGreaterThan(0);
  expect(pixiChunks.length).toBeGreaterThan(0);

  expect(failures.errors).toEqual([]);
  expect(failures.notFound).toEqual([]);
});

test("grieziens sinhronizē lobija bilanci ar servera autoritatīvo atbildi", async ({ page }) => {
  test.setTimeout(120_000);
  const failures = collectFailures(page);

  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();

  const spin = page.getByRole("button", { name: "Spin", exact: true });
  await expect(spin).toBeEnabled({ timeout: 90_000 });

  // Iznākums ir nejaušs, tāpēc NEapgalvojam "bilance mainījās" (laimests var būt tieši
  // likmes lielumā). Apgalvojam SINHRONIZĀCIJU: lobijs rāda tieši to summu, ko atdeva
  // serveris — tas ir īstais invariants un tas nav flaky.
  const settled = page.waitForResponse(
    (response) => response.url().includes("/slots/spin") && response.request().method() === "POST"
  );
  // Proxy pogas ir `pointer-events: none` platā panelī (kanva pati apstrādā klikšķi),
  // tāpēc aktivizējam ar tastatūru — tas ir arī dokumentētais pieejamības ceļš.
  await spin.press("Enter");
  const response = await settled;
  expect(response.status()).toBe(200);
  const authoritative = ((await response.json()) as { balance: number }).balance;

  // Aizver dialogu; `dispose` izskalo neizpausto bilanci arī tad, ja ruļļi vēl griežas.
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog", { name: "Domino Slots" })).toBeHidden();

  await expect(page.locator(".lobbyProfileBalance")).toHaveAttribute(
    "aria-label",
    new RegExp(`:\\s*${authoritative}$`, "u"),
    { timeout: 15_000 }
  );

  expect(failures.errors).toEqual([]);
  expect(failures.notFound).toEqual([]);
});

test("aizvēršana AKTĪVAS Auto Spin sērijas vidū aptur turpmākās likmes", async ({ page }) => {
  test.setTimeout(120_000);
  // Fāzes 5 Codex atrada naudas kļūdu tieši šajā ķēdē, un Fāze 6 pret to uzbūvēja
  // vārtus. Šis tests iet cauri ĪSTAJAI ķēdei (`AutoSpinDialog` → `GameController` →
  // HTTP) un apgalvo GALA invariantu: pēc aizvēršanas likmes vairs nenotiek.
  //
  // ⚠️ Ko šis tests NEPIERĀDA: sinhrono `canWager()` vārtu atsevišķi. Mutācijas
  // pārbaudē (`canWager` → `true`) tests joprojām izturēja, jo atmontēšana pie
  // `"closing"` paspēj nostrādāt. Zem-kadra sacīkstes logu no Playwright nevar droši
  // trāpīt; to determinēti sedz `apps/web/test/slots/SlotsDialog.test.tsx`.
  //
  // `reducedMotion` globāli ir "reduce", un `usePresence` tad atmontē UZREIZ, apejot
  // 200 ms izejas logu. Šeit to izslēdzam, lai testētu īsto dzīves ciklu.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/slots/spin") && request.method() === "POST") {
      posts.push(request.url());
    }
  });

  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();
  await page.getByRole("button", { name: "Spin", exact: true }).waitFor({ timeout: 90_000 });

  await page.getByRole("button", { name: "Auto spin" }).press("Enter");
  const firstSpin = page.waitForResponse(
    (response) => response.url().includes("/slots/spin") && response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "10 auto spins" }).press("Enter");
  await firstSpin;

  // Auto Spin sērija ir sākusies (10 griezieni). Aizveram tās vidū.
  await page.getByRole("button", { name: "Close" }).click();
  const afterClose = posts.length;

  // Logam jābūt garākam par GARĀKO laimesta prezentāciju (HUGE/MEGA/JACKPOT paneļi),
  // citādi liels laimests to izstieptu un tests izturētu tikai tāpēc, ka nākamais
  // grieziens vēl nebūtu paguvis sākties.
  await page.waitForTimeout(8_000);
  expect(posts.length).toBe(afterClose);
});

test("atkārtota atvēršana IZEJAS LOGA laikā atjauno spēles darbību", async ({ page }) => {
  test.setTimeout(120_000);
  // `Presence` reopen 200 ms izejas logā patur TO PAŠU `SlotsDialog` instanci (remontē
  // tikai bērnu), tāpēc `closeRequestedRef` jānoņem — citādi no jauna atvērtā spēle
  // nekad vairs nevarētu griezt un rādītu maldinošu "session expired".
  //
  // Divi nosacījumi, lai tests tiešām trāpītu tajā logā:
  //  1. jāizslēdz globālais `reducedMotion: "reduce"` — citādi `usePresence` atmontē
  //     uzreiz, tiek uzbūvēta JAUNA instance, un retained-instance ceļš netiek segts;
  //  2. atvēršanai jānotiek < 200 ms pēc aizvēršanas, tāpēc abi klikšķi iet caur
  //     `evaluate` ar fiksētu aizturi, nevis caur Playwright actionability gaidīšanu.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await signIn(page);
  // PixiJS's list of pictures is one for the page: the second opening does not start it again.
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning" && message.text().includes("PixiJS")) warnings.push(message.text());
  });
  await page.goto("/");

  await page.locator(".lobbySlotsButton").click();
  await page.getByRole("button", { name: "Spin", exact: true }).waitFor({ timeout: 90_000 });

  await page.evaluate(async () => {
    document.querySelector<HTMLButtonElement>(".slotsCloseButton")?.click();
    await new Promise((resolve) => setTimeout(resolve, 60));
    document.querySelector<HTMLButtonElement>(".lobbySlotsButton")?.click();
  });

  const spin = page.getByRole("button", { name: "Spin", exact: true });
  await expect(spin).toBeEnabled({ timeout: 90_000 });

  const settled = page.waitForResponse(
    (response) => response.url().includes("/slots/spin") && response.request().method() === "POST"
  );
  await spin.press("Enter");
  expect((await settled).status()).toBe(200);
  expect(warnings).toEqual([]);
});

test("kompaktā izmērā ikona ir paslēpta un atvērts dialogs aizveras pats", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/");

  // Vispirms atver darbvirsmas izmērā...
  await page.locator(".lobbySlotsButton").click();
  await expect(page.getByRole("dialog", { name: "Domino Slots" })).toBeVisible();

  // ...tad sarauj logu zem kompaktā sliekšņa (`max-width: 820px`, `max-height: 680px`).
  await page.setViewportSize({ width: 900, height: 650 });

  // Divi slāņi: JS aizver dialogu, CSS paslēpj ikonu.
  await expect(page.getByRole("dialog", { name: "Domino Slots" })).toBeHidden();
  await expect(page.locator(".lobbySlotsButton")).toBeHidden();
});

test("each drawn button does its work when the mouse presses its picture", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();
  await expect(page.getByRole("button", { name: "Spin", exact: true })).toBeEnabled({ timeout: 90_000 });

  // The other tests press the hidden buttons with the keyboard: a picture that has moved away from its
  // place would not trouble them. Here the mouse goes where the manifest draws the picture.
  const press = async (id: AssetId) => {
    const { placement } = getAssetDefinition(id);
    if (placement.kind !== "static") throw new Error(`${id} has no place of its own`);
    const { x, y, width, height } = await onPage(page, placement.bounds);
    await page.mouse.click(x + width / 2, y + height / 2);
  };
  const totalBet = page.getByText(/^Total bet:/u);

  await press("A009");
  await expect(totalBet).toHaveText("Total bet: 440 coins");
  await press("A007");
  await expect(totalBet).toHaveText("Total bet: 220 coins");
  await press("A024");
  await expect(totalBet).toHaveText("Total bet: 2,200 coins");

  // The next button is pressed only when the window is gone and the game listens again.
  const opens = async (id: AssetId, name: RegExp) => {
    const opened = page.getByRole("dialog", { name });
    await press(id);
    await expect(opened).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opened).toBeHidden();
    await expect(page.getByRole("button", { name: "Spin", exact: true })).toBeEnabled();
  };
  await opens("A011", /^Game rules & paytable$/iu);
  await opens("A002", /^Auto spins$/iu);

  const asked = page.waitForRequest((request) => request.url().includes("/slots/spin") && request.method() === "POST", { timeout: 10_000 });
  await press("A006");
  expect((await asked).postDataJSON()).toMatchObject({ lineBet: 200 });
});

test("auto spins cannot be picked while a spin waits for its answer, and a refused spin is asked for again with Enter", async ({ page }) => {
  test.setTimeout(120_000);
  const asked: Route[] = [];
  await page.route("**/slots/spin", (route) => void asked.push(route));
  /** The nth spin that was asked for gets its answer, or loses it. */
  const answer = async (nth: number, how: "abort" | "continue") => {
    await expect.poll(() => asked.length, { timeout: 30_000 }).toBe(nth);
    await asked[nth - 1]![how]();
  };
  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();
  const spin = page.getByRole("button", { name: "Spin", exact: true });
  await expect(spin).toBeEnabled({ timeout: 90_000 });
  const auto = page.getByRole("button", { name: "Auto spin", exact: true });
  const numbers = page.getByRole("dialog", { name: /^Auto spins$/iu });
  const pressDrawnAuto = async () => {
    const { x, y, width, height } = await onPage(page, HUD_HIT_AREAS.auto);
    await page.mouse.click(x + width / 2, y + height / 2);
  };

  await spin.press("Enter");
  await expect.poll(() => asked.length).toBe(1);
  for (const name of ["Auto spin", "Game rules and paytable", "Maximum bet"]) await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();

  // The line is lost, for the game's own second try as well. Enter still belongs to Spin: nothing is focused anew here.
  await answer(1, "abort");
  await answer(2, "abort");
  await expect(auto).toBeEnabled();
  await expect(spin).toBeFocused();
  // The game takes no second press within 250 ms of the first.
  const askAgain = async () => {
    await page.keyboard.press("Enter");
    return asked.length;
  };
  await expect.poll(askAgain).toBe(3);

  await pressDrawnAuto();
  await expect(numbers).toBeHidden();
  await answer(3, "continue");
  await expect(auto).toBeEnabled({ timeout: 30_000 });
  await pressDrawnAuto();
  await expect(numbers).toBeVisible();
  await page.getByRole("button", { name: "25 auto spins" }).click();
  await answer(4, "continue");
  await answer(5, "continue");
});

test("a spin whose answer is lost keeps its bet on the screen, and the next press shows that spin", async ({ page }) => {
  test.setTimeout(120_000);
  const asked: { readonly spinId: string; readonly lineBet: number }[] = [];
  const taken: { readonly applied: boolean; readonly balance: number }[] = [];
  await page.route("**/slots/spin", async (route) => {
    asked.push(route.request().postDataJSON());
    // The server takes the bet, its answer is lost, and the line stays down for the game's own second try.
    if (asked.length === 2) return route.abort();
    const response = await route.fetch();
    taken.push(await response.json());
    return asked.length === 1 ? route.abort() : route.fulfill({ response });
  });
  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();
  const spin = page.getByRole("button", { name: "Spin", exact: true });
  await expect(spin).toBeEnabled({ timeout: 90_000 });
  const pressDrawnMaxBet = async () => {
    const { x, y, width, height } = await onPage(page, HUD_HIT_AREAS.maxBet);
    await page.mouse.click(x + width / 2, y + height / 2);
  };
  const totalBet = page.getByText(/^Total bet:/u);

  await spin.press("Enter");
  await expect(page.getByText("CONNECTION LOST — SPIN NOT CONFIRMED")).toBeVisible();
  await pressDrawnMaxBet();
  await expect(totalBet).toHaveText("Total bet: 220 coins");
  const canvas = page.locator(".slotsGameRoot canvas");
  expect(await canvas.evaluate((drawing) => getComputedStyle(drawing).cursor), "over the drawn button").not.toBe("pointer");

  // The game takes no second press within 250 ms of the first.
  await expect.poll(async () => {
    await spin.press("Enter");
    return asked.length;
  }).toBe(3);
  await expect(page.getByRole("button", { name: "Maximum bet" })).toBeEnabled({ timeout: 30_000 });
  expect(asked).toEqual([asked[0], asked[0], asked[0]]);
  expect(taken.map(({ applied }) => applied), "bets taken").toEqual([true, false]);
  await expect(page.getByText(/^Balance:/u)).toHaveText(`Balance: ${taken[1]!.balance.toLocaleString("en-US")} coins`);
  await pressDrawnMaxBet();
  await expect(totalBet).toHaveText("Total bet: 2,200 coins");
});

test("the numbers are still there after the graphics card was gone for a moment", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/");
  await page.locator(".lobbySlotsButton").click();
  await expect(page.getByRole("button", { name: "Spin", exact: true })).toBeEnabled({ timeout: 90_000 });

  // The bet lines and the win are too small for `samePicture` to miss.
  const numbers = { balance: HUD_TEXTS.balance, totalBet: HUD_TEXTS.totalBet, jackpot: JACKPOT_VALUE_TEXT };
  const look = async (): Promise<Record<string, Buffer>> => {
    const seen: Record<string, Buffer> = {};
    for (const [name, { bounds }] of Object.entries(numbers)) seen[name] = await page.screenshot({ clip: await onPage(page, bounds) });
    return seen;
  };
  const before = await look();

  // As after sleep, or when the driver starts anew.
  await page.locator(".slotsGameRoot canvas").evaluate(async (canvas) => {
    const lost = (canvas as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const back = new Promise((resolve) => canvas.addEventListener("webglcontextrestored", resolve, { once: true }));
    lost.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 300));
    lost.restoreContext();
    await back;
  });

  await expect
    .poll(async () => {
      const after = await look();
      const same = await Promise.all(Object.keys(numbers).map((name) => samePicture(before[name]!, after[name]!)));
      return Object.keys(numbers).filter((_name, nth) => !same[nth]);
    }, { message: "numbers that look different", timeout: 10_000 })
    .toEqual([]);
});
