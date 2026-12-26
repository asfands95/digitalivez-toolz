export type NisabMetal = 'gold' | 'silver'

export const NISAB_GRAMS: Record<NisabMetal, number> = {
  gold: 87.48,
  silver: 612.36,
}

export const ZAKAT_RATE = 0.025

export type ZakatInput = {
  cash: number
  bankBalance: number
  goldGrams: number
  goldPricePerGram: number
  /** Optional direct gold value; when greater than 0 it replaces grams × price. */
  goldDirectValue: number
  silverGrams: number
  silverPricePerGram: number
  businessInventory: number
  receivables: number
  liabilities: number
  nisabMetal: NisabMetal
}

export type ZakatResult = {
  goldValue: number
  silverValue: number
  assetsTotal: number
  liabilities: number
  netAssets: number
  nisabGrams: number
  /** Null when the price per gram for the chosen nisab metal was not entered. */
  nisabValue: number | null
  /** Null when the nisab value cannot be worked out yet. */
  meetsNisab: boolean | null
  /** Null when the nisab value cannot be worked out yet. */
  zakatDue: number | null
  /** Amount below the nisab threshold; 0 when the nisab is met or unknown. */
  shortfall: number
}

const clean = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0)

export function calculateZakat(input: ZakatInput): ZakatResult {
  const goldValue =
    clean(input.goldDirectValue) > 0
      ? clean(input.goldDirectValue)
      : clean(input.goldGrams) * clean(input.goldPricePerGram)
  const silverValue = clean(input.silverGrams) * clean(input.silverPricePerGram)
  const assetsTotal =
    clean(input.cash) +
    clean(input.bankBalance) +
    goldValue +
    silverValue +
    clean(input.businessInventory) +
    clean(input.receivables)
  const liabilities = clean(input.liabilities)
  const netAssets = assetsTotal - liabilities
  const nisabGrams = NISAB_GRAMS[input.nisabMetal]
  // If the user entered gold grams + a direct total value but no price per
  // gram, the price is still known (value / grams), so the gold nisab can
  // be completed instead of asking for a number they already implied.
  const derivedGoldPricePerGram =
    clean(input.goldDirectValue) > 0 && clean(input.goldGrams) > 0
      ? clean(input.goldDirectValue) / clean(input.goldGrams)
      : 0
  const nisabPricePerGram =
    input.nisabMetal === 'gold'
      ? clean(input.goldPricePerGram) || derivedGoldPricePerGram
      : clean(input.silverPricePerGram)
  const nisabValue = nisabPricePerGram > 0 ? nisabGrams * nisabPricePerGram : null
  const meetsNisab = nisabValue === null ? null : netAssets >= nisabValue
  const zakatDue = meetsNisab === null ? null : meetsNisab ? netAssets * ZAKAT_RATE : 0
  const shortfall = nisabValue === null || meetsNisab ? 0 : nisabValue - netAssets

  return {
    goldValue,
    silverValue,
    assetsTotal,
    liabilities,
    netAssets,
    nisabGrams,
    nisabValue,
    meetsNisab,
    zakatDue,
    shortfall,
  }
}
