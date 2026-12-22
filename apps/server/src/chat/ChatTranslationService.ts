export interface TranslateTextInput {
  readonly text: string;
  readonly targetLanguage: string;
  /** Left out, the translator finds out the language by itself. */
  readonly sourceLanguage?: string;
  /** `text/html` keeps tags, and what stands in `translate="no"`; `text/plain` if left out. */
  readonly mimeType?: "text/plain" | "text/html";
}

export interface TranslateTextOutput {
  readonly translatedText: string;
  readonly detectedSourceLanguage?: string;
}

export interface TextTranslator {
  translateText(input: TranslateTextInput): Promise<TranslateTextOutput>;
}

export type ChatTranslationResult =
  | { readonly ok: true; readonly translation: TranslateTextOutput }
  | { readonly ok: false; readonly error: "quota_exceeded" };

interface UsageWindow {
  used: number;
  resetKey: string;
}

export interface ChatTranslationServiceOptions {
  readonly translator: TextTranslator;
  readonly clock: () => number;
  readonly dailyCharLimit: number;
  readonly monthlyCharLimit: number;
  readonly cacheMaxEntries: number;
  /**
   * Viena klienta (adreses) dienas daļa no kopējās kvotas. Noklusējums: astotdaļa no
   * `dailyCharLimit` — viens klients nevar iztērēt tulkošanu visiem pārējiem.
   */
  readonly perClientDailyCharLimit?: number;
}

export class ChatTranslationService {
  private readonly translator: TextTranslator;
  private readonly clock: () => number;
  private readonly dailyCharLimit: number;
  private readonly monthlyCharLimit: number;
  private readonly cacheMaxEntries: number;
  private readonly cache = new Map<string, TranslateTextOutput>();
  private readonly perClientDailyCharLimit: number;
  private readonly perClientDaily = new Map<string, number>();
  private daily: UsageWindow;
  private monthly: UsageWindow;

  constructor(options: ChatTranslationServiceOptions) {
    this.translator = options.translator;
    this.clock = options.clock;
    this.dailyCharLimit = options.dailyCharLimit;
    this.monthlyCharLimit = options.monthlyCharLimit;
    this.cacheMaxEntries = options.cacheMaxEntries;
    this.perClientDailyCharLimit =
      options.perClientDailyCharLimit ?? Math.ceil(options.dailyCharLimit / 8);
    this.daily = { used: 0, resetKey: dayKey(options.clock()) };
    this.monthly = { used: 0, resetKey: monthKey(options.clock()) };
  }

  /**
   * `clientKey` (adrese) piesaista tēriņu konkrētam klientam; bez tā tiek piemērota
   * tikai kopējā kvota. Kešotas atbildes nemaksā neko nevienam.
   */
  async translate(input: TranslateTextInput, clientKey?: string): Promise<ChatTranslationResult> {
    const cacheKey = `${input.targetLanguage}\n${input.text}`;
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return { ok: true, translation: cached };
    }

    const charCount = Array.from(input.text).length;
    this.refreshWindows();
    const clientUsed = clientKey === undefined ? 0 : (this.perClientDaily.get(clientKey) ?? 0);
    const overClientShare =
      clientKey !== undefined && clientUsed + charCount > this.perClientDailyCharLimit;
    if (!this.canSpend(charCount) || overClientShare) {
      return { ok: false, error: "quota_exceeded" };
    }
    // Rezervē klienta daļu PIRMS gaidīšanas, lai paralēli pieprasījumi nepārsniegtu limitu.
    if (clientKey !== undefined) {
      this.perClientDaily.set(clientKey, clientUsed + charCount);
    }

    let translation: TranslateTextOutput;
    try {
      translation = await this.translator.translateText(input);
    } catch (error) {
      if (clientKey !== undefined) {
        this.perClientDaily.set(clientKey, (this.perClientDaily.get(clientKey) ?? charCount) - charCount);
      }
      throw error;
    }
    this.daily.used += charCount;
    this.monthly.used += charCount;
    this.cache.set(cacheKey, translation);
    this.trimCache();
    return { ok: true, translation };
  }

  private refreshWindows(): void {
    const now = this.clock();
    const nextDay = dayKey(now);
    if (this.daily.resetKey !== nextDay) {
      this.daily = { used: 0, resetKey: nextDay };
      this.perClientDaily.clear();
    }
    const nextMonth = monthKey(now);
    if (this.monthly.resetKey !== nextMonth) {
      this.monthly = { used: 0, resetKey: nextMonth };
    }
  }

  private canSpend(charCount: number): boolean {
    return (
      this.daily.used + charCount <= this.dailyCharLimit &&
      this.monthly.used + charCount <= this.monthlyCharLimit
    );
  }

  private trimCache(): void {
    while (this.cache.size > this.cacheMaxEntries) {
      const firstKey = this.cache.keys().next().value as string | undefined;
      if (firstKey === undefined) return;
      this.cache.delete(firstKey);
    }
  }
}

function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function monthKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}
