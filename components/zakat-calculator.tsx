'use client'

import { useMemo, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { currencies } from '@/lib/tools'
import { calculateZakat, NISAB_GRAMS, type NisabMetal } from '@/lib/zakat'

const currencyOrder = ['PKR', 'USD', 'GBP', 'EUR', 'AED', 'SAR', 'INR', 'BDT']
const currencyOptions = currencyOrder
  .map(code => currencies.find(currency => currency.code === code))
  .filter((currency): currency is (typeof currencies)[number] => Boolean(currency))

const locales: Record<string, string> = {
  PKR: 'en-PK',
  USD: 'en-US',
  GBP: 'en-GB',
  EUR: 'en-IE',
  AED: 'en-AE',
  SAR: 'en-SA',
  INR: 'en-IN',
  BDT: 'en-BD',
}

type FieldKey =
  | 'cash'
  | 'bankBalance'
  | 'goldGrams'
  | 'goldPricePerGram'
  | 'goldDirectValue'
  | 'silverGrams'
  | 'silverPricePerGram'
  | 'businessInventory'
  | 'receivables'
  | 'liabilities'

const emptyValues: Record<FieldKey, string> = {
  cash: '',
  bankBalance: '',
  goldGrams: '',
  goldPricePerGram: '',
  goldDirectValue: '',
  silverGrams: '',
  silverPricePerGram: '',
  businessInventory: '',
  receivables: '',
  liabilities: '',
}

export function ZakatCalculator() {
  const [values, setValues] = useState<Record<FieldKey, string>>(emptyValues)
  const [currency, setCurrency] = useState('PKR')
  const [nisabMetal, setNisabMetal] = useState<NisabMetal>('gold')
  const [copied, setCopied] = useState(false)

  const selected = currencyOptions.find(item => item.code === currency) ?? currencyOptions[0]
  const formatMoney = (value: number) =>
    new Intl.NumberFormat(locales[currency] || 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(Number.isFinite(value) ? value : 0)

  const parsed = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, value.trim() === '' ? 0 : Number(value)]),
      ) as Record<FieldKey, number>,
    [values],
  )
  const hasInvalid = Object.values(parsed).some(value => !Number.isFinite(value) || value < 0)
  const result = useMemo(
    () => calculateZakat({ ...parsed, nisabMetal }),
    [parsed, nisabMetal],
  )

  const nisabPriceMissing = result.nisabValue === null
  const goldPriceMissingForValue =
    parsed.goldGrams > 0 && parsed.goldPricePerGram <= 0 && parsed.goldDirectValue <= 0
  const silverPriceMissingForValue = parsed.silverGrams > 0 && parsed.silverPricePerGram <= 0
  const hasAnyInput = Object.values(values).some(value => value.trim() !== '')

  const setValue = (key: FieldKey) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setValues(previous => ({ ...previous, [key]: event.target.value }))

  const reset = () => {
    setValues(emptyValues)
    setCurrency('PKR')
    setNisabMetal('gold')
    setCopied(false)
  }

  const copyResult = async () => {
    if (result.zakatDue === null) return
    const summary = result.meetsNisab
      ? `Zakat Calculator: net zakatable assets ${formatMoney(result.netAssets)}; nisab (${nisabMetal}) ${formatMoney(result.nisabValue ?? 0)}; zakat due (2.5%) ${formatMoney(result.zakatDue)}.`
      : `Zakat Calculator: net zakatable assets ${formatMoney(result.netAssets)} are below the ${nisabMetal} nisab of ${formatMoney(result.nisabValue ?? 0)}, so no zakat is due on these figures.`
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  const moneyField = (key: FieldKey, label: string, hint?: string) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <div className="input-wrap">
        <span className="input-prefix">{selected.symbol}</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          placeholder="0"
          value={values[key]}
          onChange={setValue(key)}
          aria-label={label}
        />
      </div>
      {hint ? <small className="zakat-field-hint">{hint}</small> : null}
    </label>
  )

  const gramsField = (key: FieldKey, label: string) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <div className="input-wrap">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          placeholder="0"
          value={values[key]}
          onChange={setValue(key)}
          aria-label={label}
        />
        <span className="input-suffix">grams</span>
      </div>
    </label>
  )

  return (
    <div className="calculator-box zakat-calculator">
      <div className="calc-head">
        <div>
          <span className="eyebrow">YOUR CALCULATION</span>
          <h2>Enter your zakatable assets</h2>
          <p>Results update instantly as you type. Leave a field blank if it does not apply.</p>
        </div>
        <label className="currency-picker">
          Currency
          <select value={currency} onChange={event => setCurrency(event.target.value)} aria-label="Choose currency">
            {currencyOptions.map(item => (
              <option key={item.code} value={item.code}>
                {item.code} · {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="calc-body zakat-body">
        <fieldset className="zakat-nisab-options">
          <legend>Nisab basis — choose one</legend>
          <label className={nisabMetal === 'gold' ? 'zakat-nisab-option is-selected' : 'zakat-nisab-option'}>
            <input
              type="radio"
              name="nisabMetal"
              checked={nisabMetal === 'gold'}
              onChange={() => setNisabMetal('gold')}
            />
            <span>
              <strong>Gold nisab</strong>
              <small>{NISAB_GRAMS.gold} grams of gold</small>
            </span>
          </label>
          <label className={nisabMetal === 'silver' ? 'zakat-nisab-option is-selected' : 'zakat-nisab-option'}>
            <input
              type="radio"
              name="nisabMetal"
              checked={nisabMetal === 'silver'}
              onChange={() => setNisabMetal('silver')}
            />
            <span>
              <strong>Silver nisab</strong>
              <small>{NISAB_GRAMS.silver} grams of silver</small>
            </span>
          </label>
          <p className="zakat-field-hint">
            The nisab threshold is the grams above multiplied by the price per gram you enter for that
            metal below. Enter today&apos;s price in your chosen currency.
          </p>
        </fieldset>

        <div className="document-section-title">Cash and bank</div>
        <div className="input-grid">
          {moneyField('cash', 'Cash in hand')}
          {moneyField('bankBalance', 'Bank balance / savings')}
        </div>

        <div className="document-section-title">Gold</div>
        <div className="input-grid">
          {gramsField('goldGrams', 'Gold you own')}
          {moneyField('goldPricePerGram', 'Gold price per gram')}
          {moneyField(
            'goldDirectValue',
            'Gold value directly (optional)',
            'Only if you already know the total value. When entered, it replaces grams × price above.',
          )}
          <div className="field zakat-computed" aria-live="polite">
            <span>Gold value used</span>
            <strong>{formatMoney(result.goldValue)}</strong>
            <small className="zakat-field-hint">
              {parsed.goldDirectValue > 0
                ? 'From the direct value you entered.'
                : 'Grams × price per gram.'}
            </small>
          </div>
        </div>

        <div className="document-section-title">Silver</div>
        <div className="input-grid">
          {gramsField('silverGrams', 'Silver you own')}
          {moneyField('silverPricePerGram', 'Silver price per gram')}
          <div className="field zakat-computed" aria-live="polite">
            <span>Silver value used</span>
            <strong>{formatMoney(result.silverValue)}</strong>
            <small className="zakat-field-hint">Grams × price per gram.</small>
          </div>
        </div>

        <div className="document-section-title">Business and other assets</div>
        <div className="input-grid">
          {moneyField('businessInventory', 'Business inventory (stock for resale)')}
          {moneyField('receivables', 'Money owed to you (receivables)')}
        </div>

        <div className="document-section-title">Deductible liabilities</div>
        <div className="input-grid">
          {moneyField(
            'liabilities',
            'Debts and liabilities to deduct',
            'Amounts you owe that are due, such as loans or unpaid bills you are deducting.',
          )}
        </div>

        {hasInvalid ? (
          <p className="zakat-alert" role="alert">
            Enter non-negative numbers only. Leave a field blank instead of entering a negative amount.
          </p>
        ) : null}
        {!hasInvalid && nisabPriceMissing ? (
          <p className="zakat-alert" role="status">
            Enter the {nisabMetal} price per gram above so the {nisabMetal} nisab (
            {NISAB_GRAMS[nisabMetal]} grams × price per gram) can be worked out. Until then, the
            calculator can total your assets but cannot say whether zakat is due.
          </p>
        ) : null}
        {!hasInvalid && goldPriceMissingForValue ? (
          <p className="zakat-alert" role="status">
            You entered gold grams without a gold price per gram or a direct gold value, so your gold
            is currently counted as {formatMoney(0)}.
          </p>
        ) : null}
        {!hasInvalid && silverPriceMissingForValue ? (
          <p className="zakat-alert" role="status">
            You entered silver grams without a silver price per gram, so your silver is currently
            counted as {formatMoney(0)}.
          </p>
        ) : null}

        <div className="zakat-breakdown" aria-live="polite">
          <div className="zakat-breakdown-row">
            <span>Total zakatable assets</span>
            <strong>{formatMoney(result.assetsTotal)}</strong>
          </div>
          <div className="zakat-breakdown-row">
            <span>Less: deductible liabilities</span>
            <strong>−{formatMoney(result.liabilities)}</strong>
          </div>
          <div className="zakat-breakdown-row zakat-breakdown-net">
            <span>Net zakatable assets</span>
            <strong>{formatMoney(result.netAssets)}</strong>
          </div>
          <div className="zakat-breakdown-row">
            <span>
              Nisab threshold ({nisabMetal}: {result.nisabGrams}g × price per gram)
            </span>
            <strong>
              {result.nisabValue === null ? 'Enter price per gram' : formatMoney(result.nisabValue)}
            </strong>
          </div>
        </div>

        <div className="result-panel zakat-result">
          <div>
            <span className="result-label">Zakat due (2.5% of net assets)</span>
            <strong className="result-value">
              {hasInvalid
                ? 'Check your numbers'
                : result.zakatDue === null
                  ? 'Enter the nisab price'
                  : formatMoney(result.zakatDue)}
            </strong>
            {!hasInvalid && result.meetsNisab === true ? (
              <span className="result-detail">
                Your net assets meet the {nisabMetal} nisab, so zakat is 2.5% of{' '}
                {formatMoney(result.netAssets)}.
              </span>
            ) : null}
            {!hasInvalid && result.meetsNisab === false ? (
              <span className="result-detail">
                No zakat due on these figures: your net assets are {formatMoney(result.shortfall)}{' '}
                below the {nisabMetal} nisab threshold.
              </span>
            ) : null}
            {!hasInvalid && result.meetsNisab === null && hasAnyInput ? (
              <span className="result-detail">
                Add the {nisabMetal} price per gram to complete the nisab check.
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="copy-button"
            onClick={copyResult}
            disabled={hasInvalid || result.zakatDue === null}
          >
            <span>{copied ? <Check size={16} /> : <Copy size={16} />}</span>
            {copied ? 'Copied' : 'Copy result'}
          </button>
        </div>

        <button type="button" className="reset-button" onClick={reset}>
          Reset inputs
        </button>
        <p className="privacy-note">
          Calculated in your browser. Your figures are not sent to a calculator service or stored by
          Digitalivez.
        </p>
        <p className="zakat-disclaimer">
          This calculator is a calculation aid only, not religious advice. Zakat rules and personal
          circumstances vary, so consult a qualified scholar about your own situation before paying.
        </p>
      </div>
    </div>
  )
}
