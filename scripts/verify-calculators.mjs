// Precise test vectors for the 12 calculator/freelancer tools (Batch D audit
// 2026-12-27). Zakat imports the real lib/zakat.ts; the other formulas live
// inline in components/calculator-studio.tsx, so their vectors mirror that
// arithmetic exactly and pin the expected values a reviewer can check in UI.
// Run: node scripts/verify-calculators.mjs
import { calculateZakat } from '../lib/zakat.ts'

let failures = 0
const eq = (name, got, want, tol = 0.005) => {
  const ok = Math.abs(got - want) <= tol
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: got ${got} want ${want}`)
}
const round2 = v => Math.round(v * 100) / 100

// 1 Profit margin: 100/60 -> 40, 40%; loss 50/60 -> -10, -20%
eq('margin profit', 100 - 60, 40); eq('margin %', (100 - 60) / 100 * 100, 40)
eq('margin loss %', (50 - 60) / 50 * 100, -20); eq('margin units total', (49.99 - 28) * 120, 2638.8)
// 2 Markup: 60->100 -> 66.67%, margin 40%; double 25->50 -> 100%
eq('markup %', (100 - 60) / 60 * 100, 66.67, 0.01); eq('markup double', (50 - 25) / 25 * 100, 100)
// 3 Break-even: 5000/(50-20)=166.67 -> 167 whole, exact rev 8333.33, whole rev 8350
eq('break-even exact', 5000 / 30, 166.67, 0.01); eq('break-even whole', Math.ceil(5000 / 30), 167)
eq('break-even exact revenue', 5000 / (30 / 50), 8333.33, 0.01); eq('break-even whole revenue', 167 * 50, 8350)
eq('break-even target whole', Math.ceil(7000 / 30), 234); eq('break-even default 5000/50/30', 5000 / 20, 250)
// 4 Selling price: 60 @40% -> 100; 45 @50% -> 90; 200 @20% -> 250
eq('selling price 60@40', 60 / 0.6, 100); eq('selling price 45@50', 45 / 0.5, 90); eq('selling price 200@20', 200 / 0.8, 250)
// 5 Discount: 120 @25% save 30 final 90; +8% tax = 97.20 each; qty2 save 60 total 194.40
eq('discount saved', 120 * 0.25, 30); eq('discount final+tax', 90 * 1.08, 97.2); eq('discount qty2 total', 97.2 * 2, 194.4)
// 6 Late payment: 1000 @8% 30d = 6.58; 2000 @10% 60d = 32.88; fixed fee passthrough
eq('late fee 1000/8/30', round2(1000 * 0.08 * 30 / 365), 6.58); eq('late fee 2000/10/60', round2(2000 * 0.10 * 60 / 365), 32.88)
// 7 Zakat (real lib): net 1,000,000, gold nisab 87.48x10,000=874,800 -> 25,000
const z = (over) => calculateZakat({ cash:0,bankBalance:0,goldGrams:0,goldPricePerGram:0,goldDirectValue:0,silverGrams:0,silverPricePerGram:0,businessInventory:0,receivables:0,liabilities:0,nisabMetal:'gold',...over })
eq('zakat nisab gold', z({cash:1000000,goldPricePerGram:10000}).nisabValue, 874800)
eq('zakat due 1m', z({cash:1000000,goldPricePerGram:10000}).zakatDue, 25000)
eq('zakat below nisab', z({cash:500000,goldPricePerGram:10000}).zakatDue, 0)
eq('zakat shortfall', z({cash:500000,goldPricePerGram:10000}).shortfall, 374800)
eq('zakat silver nisab', z({cash:200000,silverPricePerGram:300,nisabMetal:'silver'}).nisabValue, 183708)
eq('zakat silver due', z({cash:200000,silverPricePerGram:300,nisabMetal:'silver'}).zakatDue, 5000)
// cash+gold preset: 250k+750k+50g*10k-100k liab = 1,400,000 -> 35,000
eq('zakat cash+gold net', z({cash:250000,bankBalance:750000,goldGrams:50,goldPricePerGram:10000,liabilities:100000}).netAssets, 1400000)
eq('zakat cash+gold due', z({cash:250000,bankBalance:750000,goldGrams:50,goldPricePerGram:10000,liabilities:100000}).zakatDue, 35000)
// direct gold value replaces grams x price; nisab price derived value/grams
eq('zakat direct gold', z({goldGrams:10,goldDirectValue:320000}).goldValue, 320000)
eq('zakat derived nisab', z({goldGrams:10,goldDirectValue:320000}).nisabValue, 87.48 * 32000)
console.log('zakat no price -> nisab null:', z({cash:1000000}).nisabValue === null ? 'PASS' : 'FAIL')
if (z({cash:1000000}).nisabValue !== null) failures++
// 8 Freelance rate: 92,000/1,200 = 76.67; +10% buffer = 84.33; day(8h) 674.67
eq('freelance rate', round2(92000 / 1200), 76.67); eq('freelance buffer', round2(92000 / 1200 * 1.1), 84.33)
// 9 Billable: 8-1=7; 8.5-0.5=8; 7.17 rounded to 15min = 7.25
eq('billable 8-1', 8 - 1, 7); eq('billable rounded', Math.ceil((7.1667 * 60) / 15) * 0.25, 7.25)
// 10 Work hours: 9:00-17:30 -0.5 = 8; overnight 22:00-06:00 -0.5 = 7.5
eq('work day shift', 8.5 - 0.5, 8); eq('work overnight', ((360 + 1440) - 1320) / 60 - 0.5, 7.5)
// 11 Project: 20x75+150=1650; +10% cont -10% disc +8% tax = 1764.18, deposit30% 529.25
eq('project base', 20 * 75 + 150, 1650)
const proj = (1650 * 1.10) * 0.90 * 1.08
eq('project adjusted', round2(proj), 1764.18); eq('project deposit', round2(proj * 0.30), 529.25)
// 12 Hourly->salary: 40x40x52=83,200/mo 6,933.33; OT preset annual 86,450
eq('salary annual', 40 * 40 * 52, 83200); eq('salary monthly', round2(83200 / 12), 6933.33)
eq('salary overtime annual', (35 * 40 + 35 * 1.5 * 5) * 52, 86450)

console.log(failures ? `\n${failures} FAILURES` : '\nALL VECTORS PASS')
process.exitCode = failures ? 1 : 0
