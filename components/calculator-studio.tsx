'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Calculator, Check, ChevronLeft, ChevronRight, ClipboardList, Copy, Download,
  Expand, Eye, EyeOff, Maximize2, Minimize2, Minus, Plus, Printer, Redo2, RotateCcw,
  Share2, TrendingUp, Undo2, X,
} from 'lucide-react'
import type { Tool } from '@/lib/tools'
import { currencies } from '@/lib/tools'
import { calculateZakat, NISAB_GRAMS, type NisabMetal } from '@/lib/zakat'
import { useMobileAppShell } from '@/components/mobile-app-shell'

/**
 * Calculators + Freelancer Tools category studio (owner standard 2026-12-26/27).
 * Same shell as the letterhead/QR studios: blue header with gold accent,
 * left rail on desktop / bottom rail in the mobile App view, fixed result
 * preview, internally scrolling controls panel, windows that start CLOSED
 * on mobile, closable + expandable panel, symbol-only Full Preview with the
 * shared letterhead toolbar, and header undo/redo that never closes the panel.
 *
 * Relevancy: calculators deliberately have NO shapes pack and NO watermark.
 * Shapes/watermarks belong on design/document outputs; on a result card they
 * would fight the numbers the user came for (same reasoning that removed the
 * watermark from the QR tool). The complete working pack here is instead:
 * live calculation, currency, steppers + sliders, presets, breakdown/
 * workings, visual bars, what-if sensitivity table, copy/share, PNG/PDF/print
 * result card, autosave, validation and related tools.
 */

export const CALCULATOR_STUDIO_ROUTES = [
  '/freelancer-tools/freelance-hourly-rate-calculator',
  '/freelancer-tools/billable-hours-calculator',
  '/freelancer-tools/work-hours-calculator',
  '/freelancer-tools/project-pricing-calculator',
  '/freelancer-tools/hourly-to-salary-calculator',
  '/calculators/profit-margin-calculator',
  '/calculators/markup-calculator',
  '/calculators/break-even-calculator',
  '/calculators/selling-price-calculator',
  '/calculators/discount-calculator',
  '/calculators/late-payment-fee-calculator',
  '/calculators/zakat-calculator',
]

type Slug = 'profit-margin-calculator' | 'markup-calculator' | 'break-even-calculator'
  | 'selling-price-calculator' | 'discount-calculator' | 'late-payment-fee-calculator' | 'zakat-calculator'
  | 'freelance-hourly-rate-calculator' | 'billable-hours-calculator' | 'work-hours-calculator'
  | 'project-pricing-calculator' | 'hourly-to-salary-calculator'
type Tab = 'inputs' | 'breakdown' | 'whatif' | 'export'
type FeeType = 'interest' | 'fixed'

type FieldDef = {
  key: string; label: string; kind: 'money' | 'percent' | 'number' | 'days' | 'grams' | 'hours' | 'weeks' | 'time'
  optional?: boolean; hint?: string; group?: string; step: number; sliderMax?: number
}
type Snapshot = { values: Record<string, string>; currency: string; feeType: FeeType; nisabMetal: NisabMetal; metalAuto?: boolean }
type Stat = { label: string; value: string }
type Bar = { label: string; value: number; display: string; tone: 'navy' | 'gold' | 'green' | 'red' }
type WhatIfRow = { label: string; cells: string[]; apply?: Record<string, string>; applyFeeType?: FeeType; current?: boolean }
type CalcResult = {
  valid: boolean; headlineLabel: string; headline: string; detail: string
  stats: Stat[]; bars: Bar[]; workings: Stat[]; alerts: string[]
  summary: string; whatIfTitle: string; whatIfColumns: string[]; whatIfRows: WhatIfRow[]
}

const FIELDS: Record<Slug, FieldDef[]> = {
  'profit-margin-calculator': [
    { key: 'selling', label: 'Selling price', kind: 'money', step: 5 },
    { key: 'cost', label: 'Cost', kind: 'money', step: 5 },
    { key: 'units', label: 'Units sold (optional)', kind: 'number', optional: true, step: 1, hint: 'Add units to see total profit and revenue.' },
  ],
  'markup-calculator': [
    { key: 'cost', label: 'Cost', kind: 'money', step: 5 },
    { key: 'selling', label: 'Selling price', kind: 'money', step: 5 },
    { key: 'units', label: 'Units sold (optional)', kind: 'number', optional: true, step: 1, hint: 'Add units to see total profit and revenue.' },
  ],
  'break-even-calculator': [
    { key: 'fixed', label: 'Fixed costs', kind: 'money', step: 100 },
    { key: 'selling', label: 'Selling price per unit', kind: 'money', step: 5 },
    { key: 'variable', label: 'Variable cost per unit', kind: 'money', step: 5 },
    { key: 'targetProfit', label: 'Target profit (optional)', kind: 'money', optional: true, step: 100, hint: 'Leave blank if you only need break-even.' },
  ],
  'selling-price-calculator': [
    { key: 'cost', label: 'Cost', kind: 'money', step: 5 },
    { key: 'margin', label: 'Target margin', kind: 'percent', step: 1, sliderMax: 95 },
    { key: 'units', label: 'Units (optional)', kind: 'number', optional: true, step: 1, hint: 'Add units to see total profit at this price.' },
  ],
  'discount-calculator': [
    { key: 'price', label: 'Original price', kind: 'money', step: 5 },
    { key: 'discount', label: 'Discount', kind: 'percent', step: 1, sliderMax: 100 },
    { key: 'tax', label: 'Sales tax after discount (optional)', kind: 'percent', optional: true, step: 0.5, sliderMax: 30, hint: 'Tax is worked out on the discounted price.' },
    { key: 'units', label: 'Quantity (optional)', kind: 'number', optional: true, step: 1 },
  ],
  'late-payment-fee-calculator': [
    { key: 'balance', label: 'Overdue balance', kind: 'money', step: 50 },
    { key: 'rate', label: 'Annual interest rate', kind: 'percent', step: 0.5, sliderMax: 30 },
    { key: 'days', label: 'Days overdue', kind: 'days', step: 1, sliderMax: 365 },
    { key: 'fixedFee', label: 'Fixed fee amount', kind: 'money', step: 5 },
  ],
  'zakat-calculator': [
    { key: 'cash', label: 'Cash in hand', kind: 'money', optional: true, step: 1000, group: 'Cash and bank' },
    { key: 'bankBalance', label: 'Bank balance / savings', kind: 'money', optional: true, step: 1000, group: 'Cash and bank' },
    { key: 'goldGrams', label: 'Gold you own', kind: 'grams', optional: true, step: 1, group: 'Gold' },
    { key: 'goldPricePerGram', label: 'Gold price per gram', kind: 'money', optional: true, step: 100, group: 'Gold', hint: "Auto-filled from the live spot price — edit it to your local rate any time." },
    { key: 'goldDirectValue', label: 'Gold value directly (optional)', kind: 'money', optional: true, step: 1000, group: 'Gold', hint: 'Only if you already know the total value. When entered, it replaces grams × price.' },
    { key: 'silverGrams', label: 'Silver you own', kind: 'grams', optional: true, step: 10, group: 'Silver' },
    { key: 'silverPricePerGram', label: 'Silver price per gram', kind: 'money', optional: true, step: 10, group: 'Silver', hint: 'Auto-filled with the live price when available — edit it to your local rate any time.' },
    { key: 'businessInventory', label: 'Business inventory (stock for resale)', kind: 'money', optional: true, step: 1000, group: 'Business and other assets' },
    { key: 'receivables', label: 'Money owed to you (receivables)', kind: 'money', optional: true, step: 1000, group: 'Business and other assets' },
    { key: 'liabilities', label: 'Debts and liabilities to deduct', kind: 'money', optional: true, step: 1000, group: 'Deductible liabilities', hint: 'Amounts you owe that are due, such as loans or unpaid bills you are deducting.' },
  ],
  'freelance-hourly-rate-calculator': [
    { key: 'income', label: 'Desired annual income', kind: 'money', step: 1000, group: 'Your annual target' },
    { key: 'expenses', label: 'Annual business expenses', kind: 'money', step: 500, group: 'Your annual target', hint: 'Software, hardware, internet, workspace, insurance, marketing — everything the business costs in a year.' },
    { key: 'hours', label: 'Annual billable hours', kind: 'hours', step: 50, sliderMax: 2500, group: 'Billable time', hint: 'Only hours you can actually charge clients for — not admin, marketing or holidays. 20 hrs/week × 48 weeks = 960.' },
    { key: 'buffer', label: 'Tax / benefits / profit buffer (optional)', kind: 'percent', optional: true, step: 1, sliderMax: 60, group: 'Safety margin', hint: 'Added on top of the base rate to cover taxes, unpaid leave, retirement or profit.' },
    { key: 'hoursPerDay', label: 'Billable hours per day (optional)', kind: 'hours', optional: true, step: 0.5, sliderMax: 12, group: 'Safety margin', hint: 'Used for your day rate. Leave blank for an 8-hour day.' },
  ],
  'billable-hours-calculator': [
    { key: 'hours', label: 'Hours worked', kind: 'hours', step: 0.25, sliderMax: 16, group: 'Your day' },
    { key: 'break', label: 'Unpaid breaks', kind: 'hours', step: 0.25, sliderMax: 4, group: 'Your day', hint: 'Lunch and other unpaid time, in hours (30 minutes = 0.5).' },
    { key: 'rate', label: 'Hourly rate (optional)', kind: 'money', optional: true, step: 5, group: 'What it earns', hint: 'Add your rate to see what the billable time is worth.' },
    { key: 'daysPerWeek', label: 'Days per week (optional)', kind: 'number', optional: true, step: 1, sliderMax: 7, group: 'What it earns', hint: 'Projects this day across your working week.' },
    { key: 'rounding', label: 'Round up to nearest minutes (optional)', kind: 'number', optional: true, step: 5, sliderMax: 60, group: 'Billing increment', hint: 'Common billing increments: 6 minutes (0.1 hr), 15 or 30 minutes.' },
  ],
  'work-hours-calculator': [
    { key: 'start', label: 'Shift starts', kind: 'time', step: 0, group: 'Your shift' },
    { key: 'end', label: 'Shift ends', kind: 'time', step: 0, group: 'Your shift', hint: 'An end time earlier than the start is treated as an overnight shift.' },
    { key: 'break', label: 'Unpaid breaks', kind: 'hours', step: 0.25, sliderMax: 4, group: 'Your shift', hint: 'In hours — 30 minutes = 0.5, 45 minutes = 0.75.' },
    { key: 'rate', label: 'Hourly rate (optional)', kind: 'money', optional: true, step: 5, group: 'What it earns' },
    { key: 'daysPerWeek', label: 'Shifts per week (optional)', kind: 'number', optional: true, step: 1, sliderMax: 7, group: 'What it earns' },
    { key: 'rounding', label: 'Round up to nearest minutes (optional)', kind: 'number', optional: true, step: 5, sliderMax: 60, group: 'Billing increment', hint: 'Common increments: 6 minutes (0.1 hr), 15 or 30 minutes.' },
  ],
  'project-pricing-calculator': [
    { key: 'hours', label: 'Estimated project hours', kind: 'hours', step: 1, sliderMax: 200, group: 'Time and rate' },
    { key: 'rate', label: 'Hourly rate', kind: 'money', step: 5, group: 'Time and rate' },
    { key: 'costs', label: 'Additional project costs', kind: 'money', step: 25, group: 'Costs', hint: 'Stock, fonts, plugins, subcontractors, travel — anything you pay for this project.' },
    { key: 'contingency', label: 'Contingency (optional)', kind: 'percent', optional: true, step: 1, sliderMax: 50, group: 'Adjustments', hint: 'A buffer for revisions and surprises, added to labour + costs.' },
    { key: 'discount', label: 'Discount (optional)', kind: 'percent', optional: true, step: 1, sliderMax: 90, group: 'Adjustments' },
    { key: 'tax', label: 'Tax (optional)', kind: 'percent', optional: true, step: 0.5, sliderMax: 40, group: 'Adjustments', hint: 'Applied after contingency and discount. Check your local rules.' },
    { key: 'deposit', label: 'Deposit due upfront (optional)', kind: 'percent', optional: true, step: 5, sliderMax: 100, group: 'Payment terms', hint: 'Shows the deposit to request before starting and the balance on delivery.' },
  ],
  'hourly-to-salary-calculator': [
    { key: 'rate', label: 'Hourly rate', kind: 'money', step: 1, group: 'Your pay' },
    { key: 'hours', label: 'Paid hours per week', kind: 'hours', step: 1, sliderMax: 60, group: 'Your pay' },
    { key: 'weeks', label: 'Paid weeks per year', kind: 'weeks', step: 1, sliderMax: 52, group: 'Your pay', hint: '52 if every week is paid; fewer for unpaid leave.' },
    { key: 'overtimeHours', label: 'Overtime hours per week (optional)', kind: 'hours', optional: true, step: 1, sliderMax: 30, group: 'Overtime and take-home' },
    { key: 'overtimeMultiplier', label: 'Overtime multiplier (optional)', kind: 'number', optional: true, step: 0.25, sliderMax: 3, group: 'Overtime and take-home', hint: '1.5 = time-and-a-half, 2 = double time. Defaults to 1.5 when overtime is entered.' },
    { key: 'deductions', label: 'Taxes & deductions (optional)', kind: 'percent', optional: true, step: 1, sliderMax: 60, group: 'Overtime and take-home', hint: 'A rough percentage to estimate take-home pay. Not tax advice.' },
  ],
}

const DEFAULTS: Record<Slug, Snapshot> = {
  'profit-margin-calculator': { values: { selling: '100', cost: '60', units: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'markup-calculator': { values: { cost: '60', selling: '100', units: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  // Live defaults preserved from the previous break-even tool.
  'break-even-calculator': { values: { fixed: '5000', selling: '50', variable: '30', targetProfit: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'selling-price-calculator': { values: { cost: '60', margin: '40', units: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'discount-calculator': { values: { price: '120', discount: '25', tax: '', units: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'late-payment-fee-calculator': { values: { balance: '1000', rate: '8', days: '30', fixedFee: '25' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'zakat-calculator': {
    values: { cash: '', bankBalance: '', goldGrams: '', goldPricePerGram: '', goldDirectValue: '', silverGrams: '', silverPricePerGram: '', businessInventory: '', receivables: '', liabilities: '' },
    currency: 'PKR', feeType: 'interest', nisabMetal: 'gold',
  },
  'freelance-hourly-rate-calculator': { values: { income: '80000', expenses: '12000', hours: '1200', buffer: '', hoursPerDay: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'billable-hours-calculator': { values: { hours: '8', break: '1', rate: '', daysPerWeek: '', rounding: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'work-hours-calculator': { values: { start: '09:00', end: '17:00', break: '0.5', rate: '', daysPerWeek: '', rounding: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'project-pricing-calculator': { values: { hours: '20', rate: '75', costs: '150', contingency: '', discount: '', tax: '', deposit: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
  'hourly-to-salary-calculator': { values: { rate: '40', hours: '40', weeks: '52', overtimeHours: '', overtimeMultiplier: '', deductions: '' }, currency: 'USD', feeType: 'interest', nisabMetal: 'gold' },
}

const PRESETS: Record<Slug, { label: string; values: Record<string, string>; currency?: string; feeType?: FeeType; nisabMetal?: NisabMetal }[]> = {
  'profit-margin-calculator': [
    { label: 'Example: 100 / 60', values: { selling: '100', cost: '60', units: '' } },
    { label: 'Shop item', values: { selling: '49.99', cost: '28', units: '120' } },
    { label: 'Service', values: { selling: '500', cost: '180', units: '10' } },
  ],
  'markup-calculator': [
    { label: 'Example: 60 → 100', values: { cost: '60', selling: '100', units: '' } },
    { label: 'Retail double', values: { cost: '25', selling: '50', units: '40' } },
    { label: 'Small markup', values: { cost: '80', selling: '92', units: '' } },
  ],
  'break-even-calculator': [
    { label: 'Example: 5,000 / 50 / 30', values: { fixed: '5000', selling: '50', variable: '30', targetProfit: '2000' } },
    { label: 'Café month', values: { fixed: '12000', selling: '9', variable: '3.5', targetProfit: '' } },
    { label: 'Online store', values: { fixed: '2500', selling: '39', variable: '17', targetProfit: '1500' } },
  ],
  'selling-price-calculator': [
    { label: 'Example: 60 at 40%', values: { cost: '60', margin: '40', units: '' } },
    { label: 'Healthy 50%', values: { cost: '45', margin: '50', units: '100' } },
    { label: 'Lean 20%', values: { cost: '200', margin: '20', units: '' } },
  ],
  'discount-calculator': [
    { label: 'Example: 120 at 25%', values: { price: '120', discount: '25', tax: '', units: '' } },
    { label: 'Sale 40% + tax', values: { price: '199', discount: '40', tax: '8', units: '2' } },
    { label: 'Clearance 70%', values: { price: '80', discount: '70', tax: '', units: '' } },
  ],
  'late-payment-fee-calculator': [
    { label: 'Example: 1,000 · 8% · 30d', values: { balance: '1000', rate: '8', days: '30', fixedFee: '25' }, feeType: 'interest' },
    { label: '90 days late', values: { balance: '2500', rate: '10', days: '90', fixedFee: '25' }, feeType: 'interest' },
    { label: 'Fixed fee', values: { balance: '750', rate: '8', days: '30', fixedFee: '35' }, feeType: 'fixed' },
  ],
  'zakat-calculator': [
    // Illustrative gold price only, so the nisab check completes: net
    // PKR 1,000,000 above an 87.48g × 10,000 nisab → zakat PKR 25,000.
    { label: 'Example: PKR 1,000,000', values: { cash: '1000000', bankBalance: '', goldGrams: '', goldPricePerGram: '10000', goldDirectValue: '', silverGrams: '', silverPricePerGram: '', businessInventory: '', receivables: '', liabilities: '' }, currency: 'PKR', nisabMetal: 'gold' },
    { label: 'Cash + gold', values: { cash: '250000', bankBalance: '750000', goldGrams: '50', goldPricePerGram: '10000', goldDirectValue: '', silverGrams: '', silverPricePerGram: '', businessInventory: '', receivables: '', liabilities: '100000' }, currency: 'PKR', nisabMetal: 'gold' },
    { label: 'Clear assets (keep live price)', values: { cash: '', bankBalance: '', goldGrams: '', goldPricePerGram: '', goldDirectValue: '', silverGrams: '', silverPricePerGram: '', businessInventory: '', receivables: '', liabilities: '' }, currency: 'PKR', nisabMetal: 'gold' },
  ],
  'freelance-hourly-rate-calculator': [
    { label: 'Example: 80k + 12k / 1,200 hrs', values: { income: '80000', expenses: '12000', hours: '1200', buffer: '', hoursPerDay: '' } },
    { label: 'Part-time freelancer', values: { income: '30000', expenses: '4000', hours: '600', buffer: '10', hoursPerDay: '5' } },
    { label: 'Senior / specialist', values: { income: '150000', expenses: '40000', hours: '1400', buffer: '15', hoursPerDay: '6' } },
    { label: 'PKR example', values: { income: '2400000', expenses: '360000', hours: '1200', buffer: '10', hoursPerDay: '' }, currency: 'PKR' },
  ],
  'billable-hours-calculator': [
    { label: 'Example: 8 hrs − 1 hr break', values: { hours: '8', break: '1', rate: '', daysPerWeek: '', rounding: '' } },
    { label: '9 hrs, 30-min lunch, $50/hr', values: { hours: '9', break: '0.5', rate: '50', daysPerWeek: '5', rounding: '' } },
    { label: 'Half day', values: { hours: '4', break: '0.25', rate: '75', daysPerWeek: '', rounding: '15' } },
  ],
  'work-hours-calculator': [
    { label: 'Day shift 9:00–17:30', values: { start: '09:00', end: '17:30', break: '0.5', rate: '', daysPerWeek: '', rounding: '' } },
    { label: 'Night shift 22:00–06:00', values: { start: '22:00', end: '06:00', break: '0.5', rate: '25', daysPerWeek: '5', rounding: '' } },
    { label: 'Early shift 06:00–14:00', values: { start: '06:00', end: '14:00', break: '0.5', rate: '', daysPerWeek: '5', rounding: '' } },
    { label: 'Long day 08:00–20:00', values: { start: '08:00', end: '20:00', break: '1', rate: '40', daysPerWeek: '', rounding: '15' } },
  ],
  'project-pricing-calculator': [
    { label: 'Example: 20 hrs × $75 + $150', values: { hours: '20', rate: '75', costs: '150', contingency: '', discount: '', tax: '', deposit: '' } },
    { label: 'Website project + 50% deposit', values: { hours: '40', rate: '60', costs: '200', contingency: '10', discount: '', tax: '', deposit: '50' } },
    { label: 'Logo design', values: { hours: '8', rate: '50', costs: '0', contingency: '', discount: '', tax: '', deposit: '50' } },
    { label: 'Discount + tax', values: { hours: '30', rate: '80', costs: '300', contingency: '5', discount: '10', tax: '8', deposit: '30' } },
  ],
  'hourly-to-salary-calculator': [
    { label: 'Example: $40 × 40 hrs × 52 wks', values: { rate: '40', hours: '40', weeks: '52', overtimeHours: '', overtimeMultiplier: '', deductions: '' } },
    { label: 'Part-time', values: { rate: '25', hours: '20', weeks: '50', overtimeHours: '', overtimeMultiplier: '', deductions: '' } },
    { label: 'With overtime', values: { rate: '35', hours: '40', weeks: '52', overtimeHours: '5', overtimeMultiplier: '1.5', deductions: '20' } },
    { label: 'PKR example', values: { rate: '1500', hours: '40', weeks: '52', overtimeHours: '', overtimeMultiplier: '', deductions: '' }, currency: 'PKR' },
  ],
}

const RELATED: Record<Slug, { name: string; route: string }[]> = {
  'profit-margin-calculator': [
    { name: 'Markup Calculator', route: '/calculators/markup-calculator' },
    { name: 'Selling Price Calculator', route: '/calculators/selling-price-calculator' },
    { name: 'Break-Even Calculator', route: '/calculators/break-even-calculator' },
    { name: 'Discount Calculator', route: '/calculators/discount-calculator' },
  ],
  'markup-calculator': [
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
    { name: 'Selling Price Calculator', route: '/calculators/selling-price-calculator' },
    { name: 'Discount Calculator', route: '/calculators/discount-calculator' },
  ],
  'break-even-calculator': [
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
    { name: 'Selling Price Calculator', route: '/calculators/selling-price-calculator' },
    { name: 'Markup Calculator', route: '/calculators/markup-calculator' },
  ],
  'selling-price-calculator': [
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
    { name: 'Markup Calculator', route: '/calculators/markup-calculator' },
    { name: 'Discount Calculator', route: '/calculators/discount-calculator' },
  ],
  'discount-calculator': [
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
    { name: 'Markup Calculator', route: '/calculators/markup-calculator' },
    { name: 'Selling Price Calculator', route: '/calculators/selling-price-calculator' },
  ],
  'late-payment-fee-calculator': [
    { name: 'Invoice Generator', route: '/business-documents/invoice-generator' },
    { name: 'Quotation Generator', route: '/business-documents/quotation-generator' },
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
  ],
  'zakat-calculator': [
    { name: 'Moon Phase Explorer', route: '/astronomy-tools/moon-phase-explorer' },
    { name: 'Ramzan Card Maker', route: '/design-tools/ramzan-card-maker' },
    { name: 'Eid Card Maker', route: '/design-tools/eid-card-maker' },
    { name: 'Profit Margin Calculator', route: '/calculators/profit-margin-calculator' },
    { name: 'Late Payment Fee Calculator', route: '/calculators/late-payment-fee-calculator' },
    { name: 'Invoice Generator', route: '/business-documents/invoice-generator' },
  ],
  'freelance-hourly-rate-calculator': [
    { name: 'Project Pricing Calculator', route: '/freelancer-tools/project-pricing-calculator' },
    { name: 'Billable Hours Calculator', route: '/freelancer-tools/billable-hours-calculator' },
    { name: 'Hourly to Salary Calculator', route: '/freelancer-tools/hourly-to-salary-calculator' },
    { name: 'Invoice Generator', route: '/business-documents/invoice-generator' },
  ],
  'billable-hours-calculator': [
    { name: 'Work Hours Calculator', route: '/freelancer-tools/work-hours-calculator' },
    { name: 'Freelance Hourly Rate Calculator', route: '/freelancer-tools/freelance-hourly-rate-calculator' },
    { name: 'Project Pricing Calculator', route: '/freelancer-tools/project-pricing-calculator' },
    { name: 'Invoice Generator', route: '/business-documents/invoice-generator' },
  ],
  'work-hours-calculator': [
    { name: 'Billable Hours Calculator', route: '/freelancer-tools/billable-hours-calculator' },
    { name: 'Hourly to Salary Calculator', route: '/freelancer-tools/hourly-to-salary-calculator' },
    { name: 'Freelance Hourly Rate Calculator', route: '/freelancer-tools/freelance-hourly-rate-calculator' },
  ],
  'project-pricing-calculator': [
    { name: 'Freelance Hourly Rate Calculator', route: '/freelancer-tools/freelance-hourly-rate-calculator' },
    { name: 'Quotation Generator', route: '/business-documents/quotation-generator' },
    { name: 'Invoice Generator', route: '/business-documents/invoice-generator' },
    { name: 'Late Payment Fee Calculator', route: '/calculators/late-payment-fee-calculator' },
  ],
  'hourly-to-salary-calculator': [
    { name: 'Freelance Hourly Rate Calculator', route: '/freelancer-tools/freelance-hourly-rate-calculator' },
    { name: 'Work Hours Calculator', route: '/freelancer-tools/work-hours-calculator' },
    { name: 'Billable Hours Calculator', route: '/freelancer-tools/billable-hours-calculator' },
  ],
}

const LOCALES: Record<string, string> = {
  USD: 'en-US', GBP: 'en-GB', EUR: 'de-DE', CAD: 'en-CA', AUD: 'en-AU',
  PKR: 'en-PK', INR: 'en-IN', AED: 'en-AE', SAR: 'en-SA', NZD: 'en-NZ', BDT: 'en-BD',
}
const ZAKAT_CURRENCY_ORDER = ['PKR', 'USD', 'GBP', 'EUR', 'AED', 'SAR', 'INR', 'BDT']
// Live metal price (owner 2026-12-26): free, no API key, open CORS.
// Primary XAUS (per gram in the chosen currency + silver spot + FX);
// fallback GoldPrice.Earth country spot. Cached 30 min in this browser.
// It is the international spot price converted to the chosen currency —
// a local jeweller/tola rate can differ, so the fields stay editable.
type MetalPrice = {
  goldPerGram: number; silverPerGram: number | null; currency: string
  asOf: string; source: 'XAUS' | 'GoldPrice.Earth'; stale: boolean
}
const METAL_FALLBACK_COUNTRY: Record<string, string> = {
  PKR: 'PAK', GBP: 'GBR', EUR: 'DEU', AED: 'ARE', SAR: 'SAU', INR: 'IND', BDT: 'BGD',
}
const TROY_OZ_GRAMS = 31.1034768
const TOLA_GRAMS = 11.6638038

const sameSnapshot = (a: Snapshot, b: Snapshot) => JSON.stringify(a) === JSON.stringify(b)
const cleanNumber = (value: string) => (value.trim() === '' ? NaN : Number(value))

export function CalculatorStudio({ tool }: { tool: Tool }) {
  const slug = tool.route.split('/').pop() as Slug
  const fields = FIELDS[slug]
  const defaults = DEFAULTS[slug]
  const storageKey = `digitalivez-calc-studio-${slug}`

  const [values, setValues] = useState<Record<string, string>>({ ...defaults.values })
  const [currency, setCurrency] = useState(defaults.currency)
  const [feeType, setFeeType] = useState<FeeType>(defaults.feeType)
  const [nisabMetal, setNisabMetal] = useState<NisabMetal>(defaults.nisabMetal)
  const [tab, setTab] = useState<Tab>('inputs')
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-26: mobile App view starts with the control window CLOSED
  // (result preview + bottom rail only); tapping a rail option opens it.
  // Desktop keeps the panel open.
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [previewZoom, setPreviewZoom] = useState(100)
  const [copied, setCopied] = useState('')
  const [notice, setNotice] = useState('')
  const [restored, setRestored] = useState(false)
  const [dueDate, setDueDate] = useState('')
  const [metalPrice, setMetalPrice] = useState<MetalPrice | null>(null)
  const [metalStatus, setMetalStatus] = useState<'idle' | 'loading' | 'live' | 'error'>('idle')
  // Auto until the user edits a metal price themselves (or a saved manual
  // price is restored); then their number is never overwritten.
  const [metalAuto, setMetalAuto] = useState(true)
  const [metalRefresh, setMetalRefresh] = useState(0)
  const [paidDate, setPaidDate] = useState('')
  const [past, setPast] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])
  const [historyPending, setHistoryPending] = useState(false)
  const historyBaseRef = useRef<Snapshot | null>(null)
  const pendingRef = useRef<Snapshot | null>(null)
  const restoringRef = useRef(false)

  useEffect(() => {
    if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); setPanelOpen(false) }
  }, [])
  useMobileAppShell(appOpen, tab, '.calc-controls')

  // Autosave / restore (this browser only).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Snapshot>
        if (parsed.values && typeof parsed.values === 'object') {
          const next: Record<string, string> = { ...defaults.values }
          for (const field of fields) {
            const value = (parsed.values as Record<string, unknown>)[field.key]
            if (typeof value === 'string') next[field.key] = value.slice(0, 30)
          }
          setValues(next)
          // New saves record whether the metal price was auto or manual, so
          // an auto price refreshes on return instead of going stale forever.
          // Old saves have no flag: a saved price is treated as manual.
          if (typeof parsed.metalAuto === 'boolean') setMetalAuto(parsed.metalAuto)
          else if (next.goldPricePerGram || next.silverPricePerGram) setMetalAuto(false)
        }
        if (typeof parsed.currency === 'string' && currencies.some(item => item.code === parsed.currency)) setCurrency(parsed.currency)
        if (parsed.feeType === 'interest' || parsed.feeType === 'fixed') setFeeType(parsed.feeType)
        if (parsed.nisabMetal === 'gold' || parsed.nisabMetal === 'silver') setNisabMetal(parsed.nisabMetal)
      }
    } catch { /* a damaged draft must never block the calculator */ }
    setRestored(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!restored) return
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(storageKey, JSON.stringify({ values, currency, feeType, nisabMetal, metalAuto })) } catch { /* storage unavailable */ }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [restored, values, currency, feeType, nisabMetal, metalAuto, storageKey])

  // Auto gold/silver price for zakat. Only fills while metalAuto is on;
  // any manual edit switches it off (see setValue) so user input wins.
  useEffect(() => {
    if (slug !== 'zakat-calculator' || !restored || !metalAuto) return
    let cancelled = false
    const apply = (price: MetalPrice) => {
      if (cancelled) return
      setMetalPrice(price); setMetalStatus('live')
      setValues(previous => ({
        ...previous,
        goldPricePerGram: String(Math.round(price.goldPerGram * 100) / 100),
        ...(price.silverPerGram ? { silverPricePerGram: String(Math.round(price.silverPerGram * 100) / 100) } : {}),
      }))
    }
    const cacheKey = `digitalivez-metal-price-${currency}`
    if (metalRefresh === 0) {
      try {
        const cached = JSON.parse(window.localStorage.getItem(cacheKey) || 'null') as { at: number; price: MetalPrice } | null
        if (cached && Date.now() - cached.at < 30 * 60 * 1000 && cached.price.currency === currency) {
          apply(cached.price); return
        }
      } catch { /* cache is optional */ }
    }
    setMetalStatus('loading')
    const save = (price: MetalPrice) => {
      try { window.localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), price })) } catch { /* optional */ }
      apply(price)
    }
    const fromXaus = async (): Promise<MetalPrice> => {
      const response = await fetch(`https://xaus.com/api/v1/spot?currency=${currency}&unit=gram&compact=1`)
      if (!response.ok) throw new Error('xaus')
      const data = await response.json() as {
        xau?: { price?: number }; silver_usd_oz?: number; fx_rate?: number
        price_as_of?: string; updated_at?: string; stale?: boolean
      }
      const gold = Number(data.xau?.price)
      if (!Number.isFinite(gold) || gold <= 0) throw new Error('xaus price')
      const silverUsdOz = Number(data.silver_usd_oz)
      const fx = Number(data.fx_rate)
      return {
        goldPerGram: gold,
        silverPerGram: Number.isFinite(silverUsdOz) && silverUsdOz > 0 && Number.isFinite(fx) && fx > 0
          ? (silverUsdOz / TROY_OZ_GRAMS) * fx : null,
        currency, asOf: data.price_as_of || data.updated_at || new Date().toISOString(),
        source: 'XAUS', stale: Boolean(data.stale),
      }
    }
    const fromFallback = async (): Promise<MetalPrice> => {
      const country = METAL_FALLBACK_COUNTRY[currency]
      const url = country ? `https://goldprice.earth/api/price/${country}` : 'https://goldprice.earth/api/price'
      const response = await fetch(url)
      if (!response.ok) throw new Error('fallback')
      const data = await response.json() as {
        per_gram_24k?: { spot?: number }; spot_usd_g?: number; updated?: string; stale?: boolean
      }
      const gold = Number(country ? data.per_gram_24k?.spot : data.spot_usd_g)
      if (!Number.isFinite(gold) || gold <= 0) throw new Error('fallback price')
      return {
        goldPerGram: gold, silverPerGram: null, currency,
        asOf: data.updated || new Date().toISOString(), source: 'GoldPrice.Earth', stale: Boolean(data.stale),
      }
    }
    fromXaus().then(save).catch(() => fromFallback().then(save).catch(() => {
      if (!cancelled) setMetalStatus('error')
    }))
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, restored, metalAuto, currency, metalRefresh, values.goldPricePerGram])

  const snapshot: Snapshot = useMemo(
    () => ({ values: { ...values }, currency, feeType, nisabMetal, metalAuto }),
    [values, currency, feeType, nisabMetal, metalAuto],
  )
  const applySnapshot = (next: Snapshot) => {
    restoringRef.current = true
    historyBaseRef.current = next
    pendingRef.current = null
    setHistoryPending(false)
    setValues({ ...next.values }); setCurrency(next.currency); setFeeType(next.feeType); setNisabMetal(next.nisabMetal); if (typeof next.metalAuto === 'boolean') setMetalAuto(next.metalAuto)
  }
  // Undo/redo coalesces typing/slider bursts into one step (~600ms idle),
  // exactly like the QR studio. It never touches panel/app state.
  useEffect(() => {
    if (!restored) return
    if (restoringRef.current) {
      restoringRef.current = false
      historyBaseRef.current = snapshot
      pendingRef.current = null
      setHistoryPending(false)
      return
    }
    if (!historyBaseRef.current) { historyBaseRef.current = snapshot; return }
    if (sameSnapshot(snapshot, historyBaseRef.current)) { pendingRef.current = null; setHistoryPending(false); return }
    pendingRef.current = snapshot
    setHistoryPending(true)
    const timer = window.setTimeout(() => {
      const next = pendingRef.current
      const base = historyBaseRef.current
      pendingRef.current = null
      setHistoryPending(false)
      if (!next || !base || sameSnapshot(next, base)) return
      setPast(current => [...current.slice(-49), base])
      setFuture([])
      historyBaseRef.current = next
    }, 600)
    return () => window.clearTimeout(timer)
  }, [restored, snapshot])

  const undo = () => {
    const pending = pendingRef.current
    const base = historyBaseRef.current
    if (pending && base && !sameSnapshot(pending, base)) {
      setFuture(current => [pending, ...current].slice(0, 50))
      applySnapshot(base)
      return
    }
    if (!past.length) return
    const target = past[past.length - 1]
    setPast(past.slice(0, -1))
    setFuture(current => [base ?? snapshot, ...current].slice(0, 50))
    applySnapshot(target)
  }
  const redo = () => {
    if (!future.length || pendingRef.current) return
    const target = future[0]
    setFuture(future.slice(1))
    setPast(current => [...current.slice(-49), historyBaseRef.current ?? snapshot])
    applySnapshot(target)
  }

  useEffect(() => {
    if (!fullPreviewOpen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullPreviewOpen(false) }
    document.addEventListener('keydown', onKeyDown)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previous }
  }, [fullPreviewOpen])

  const currencyOptions = slug === 'zakat-calculator'
    ? ZAKAT_CURRENCY_ORDER.map(code => currencies.find(item => item.code === code)).filter((item): item is (typeof currencies)[number] => Boolean(item))
    : currencies
  const selected = currencyOptions.find(item => item.code === currency) ?? currencyOptions[0]
  const fmt = (value: number) => new Intl.NumberFormat(LOCALES[currency] || 'en-US', {
    style: 'currency', currency, maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0)
  const fmtNum = (value: number, digits = 2) => Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—'
  const fmtPct = (value: number) => `${fmtNum(value)}%`
  // Durations read naturally as 7h 30m, with decimal hours for invoicing.
  const fmtDuration = (hours: number) => {
    const totalMinutes = Math.round(Math.max(0, hours) * 60)
    const wholeHours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    return minutes ? `${wholeHours}h ${String(minutes).padStart(2, '0')}m` : `${wholeHours}h`
  }
  const fmtHours = (hours: number) => `${fmtNum(Math.round(hours * 100) / 100)} hrs`
  const parseTime = (value: string) => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim())
    return match ? Number(match[1]) * 60 + Number(match[2]) : null
  }
  const fmtClock = (minutes: number) => {
    const normalized = ((minutes % 1440) + 1440) % 1440
    const hour24 = Math.floor(normalized / 60)
    const minute = normalized % 60
    const suffix = hour24 >= 12 ? 'PM' : 'AM'
    const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
    return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`
  }
  const n = (key: string) => {
    const value = cleanNumber(values[key] ?? '')
    return Number.isFinite(value) ? value : 0
  }
  const has = (key: string) => (values[key] ?? '').trim() !== ''

  const result: CalcResult = useMemo(() => {
    const alerts: string[] = []
    const invalidFields = fields.filter(field => {
      if (slug === 'late-payment-fee-calculator') {
        if (feeType === 'fixed' && (field.key === 'rate' || field.key === 'days')) return false
        if (feeType === 'interest' && field.key === 'fixedFee') return false
      }
      const raw = values[field.key] ?? ''
      if (field.kind === 'time') return !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.trim())
      if (raw.trim() === '') return !field.optional
      const value = Number(raw)
      return !Number.isFinite(value) || value < 0
    })
    if (invalidFields.length) {
      alerts.push(`Enter valid non-negative values for: ${invalidFields.map(field => field.label).join(', ')}.`)
    }
    const base = (partial: Partial<CalcResult>): CalcResult => ({
      valid: false, headlineLabel: 'Your result', headline: 'Enter valid values', detail: '',
      stats: [], bars: [], workings: [], alerts, summary: `${tool.name}: enter valid values to calculate.`,
      whatIfTitle: 'What if…', whatIfColumns: [], whatIfRows: [], ...partial,
    })
    if (invalidFields.length) return base({})

    switch (slug) {
      case 'profit-margin-calculator': {
        const selling = n('selling'); const cost = n('cost'); const units = has('units') ? n('units') : 0
        if (has('units') && units <= 0) { alerts.push('Units must be more than zero, or leave the optional units box blank.'); return base({ headline: 'Check units' }) }
        if (selling <= 0) { alerts.push('Selling price must be greater than zero — margin is a share of the selling price.'); return base({ headline: 'No margin yet' }) }
        const profit = selling - cost
        const margin = (profit / selling) * 100
        const markup = cost > 0 ? (profit / cost) * 100 : NaN
        if (profit < 0) alerts.push('Cost is above the selling price, so this is a loss, not a profit.')
        const rows = [-20, -10, 0, 10, 20].map(delta => {
          const price = Math.max(0.01, selling * (1 + delta / 100))
          const rowProfit = price - cost
          return {
            label: delta === 0 ? 'Current price' : `Price ${delta > 0 ? '+' : ''}${delta}%`,
            cells: [fmt(price), fmt(rowProfit), fmtPct((rowProfit / price) * 100)],
            apply: { selling: String(Math.round(price * 100) / 100) }, current: delta === 0,
          }
        })
        return base({
          valid: true, headlineLabel: 'Profit margin', headline: fmtPct(margin),
          detail: `${fmt(profit)} profit on a ${fmt(selling)} selling price${units ? ` · ${fmt(profit * units)} total profit on ${fmtNum(units, 0)} units` : ''}.`,
          stats: [
            { label: 'Profit per unit', value: fmt(profit) },
            { label: 'Markup on cost', value: Number.isFinite(markup) ? fmtPct(markup) : '—' },
            ...(units ? [{ label: 'Total revenue', value: fmt(selling * units) }, { label: 'Total cost', value: fmt(cost * units) }] : []),
          ],
          bars: [
            { label: 'Cost', value: Math.max(0, cost), display: fmt(cost), tone: 'navy' },
            { label: 'Profit', value: Math.max(0, profit), display: fmt(profit), tone: profit < 0 ? 'red' : 'gold' },
          ],
          workings: [
            { label: 'Selling price', value: fmt(selling) }, { label: 'Less: cost', value: `−${fmt(cost)}` },
            { label: 'Profit', value: fmt(profit) },
            { label: 'Margin = profit ÷ selling price × 100', value: fmtPct(margin) },
            ...(units ? [{ label: `Total profit × ${fmtNum(units, 0)} units`, value: fmt(profit * units) }] : []),
          ],
          summary: `${tool.name}: selling ${fmt(selling)}, cost ${fmt(cost)} → profit ${fmt(profit)}, margin ${fmtPct(margin)}.`,
          whatIfTitle: 'What if the selling price changes? (cost stays the same)',
          whatIfColumns: ['Selling price', 'Profit', 'Margin'], whatIfRows: rows,
        })
      }
      case 'markup-calculator': {
        const cost = n('cost'); const selling = n('selling'); const units = has('units') ? n('units') : 0
        if (has('units') && units <= 0) { alerts.push('Units must be more than zero, or leave the optional units box blank.'); return base({ headline: 'Check units' }) }
        if (cost <= 0) { alerts.push('Cost must be greater than zero — markup is measured on cost.'); return base({ headline: 'No markup yet' }) }
        const profit = selling - cost
        const markup = (profit / cost) * 100
        const margin = selling > 0 ? (profit / selling) * 100 : NaN
        if (profit < 0) alerts.push('Selling price is below cost, so the markup is negative (a loss).')
        const rows = [10, 25, 50, 66.67, 100].map(target => {
          const price = cost * (1 + target / 100)
          return {
            label: `${fmtNum(target)}% markup`, cells: [fmt(price), fmt(price - cost), fmtPct(((price - cost) / price) * 100)],
            apply: { selling: String(Math.round(price * 100) / 100) },
          }
        })
        return base({
          valid: true, headlineLabel: 'Markup on cost', headline: fmtPct(markup),
          detail: `${fmt(profit)} added to a ${fmt(cost)} cost to reach ${fmt(selling)}${units ? ` · ${fmt(profit * units)} total profit on ${fmtNum(units, 0)} units` : ''}.`,
          stats: [
            { label: 'Profit per unit', value: fmt(profit) },
            { label: 'Margin on price', value: Number.isFinite(margin) ? fmtPct(margin) : '—' },
            ...(units ? [{ label: 'Total revenue', value: fmt(selling * units) }, { label: 'Total cost', value: fmt(cost * units) }] : []),
          ],
          bars: [
            { label: 'Cost', value: Math.max(0, cost), display: fmt(cost), tone: 'navy' },
            { label: 'Markup amount', value: Math.max(0, profit), display: fmt(profit), tone: profit < 0 ? 'red' : 'gold' },
          ],
          workings: [
            { label: 'Selling price', value: fmt(selling) }, { label: 'Less: cost', value: `−${fmt(cost)}` },
            { label: 'Markup amount', value: fmt(profit) },
            { label: 'Markup = amount ÷ cost × 100', value: fmtPct(markup) },
            { label: 'Same profit as margin on price', value: Number.isFinite(margin) ? fmtPct(margin) : '—' },
          ],
          summary: `${tool.name}: cost ${fmt(cost)}, selling ${fmt(selling)} → markup ${fmtPct(markup)} (${fmt(profit)}).`,
          whatIfTitle: 'What selling price gives each markup? (cost stays the same)',
          whatIfColumns: ['Selling price', 'Profit', 'Margin'], whatIfRows: rows,
        })
      }
      case 'break-even-calculator': {
        const fixed = n('fixed'); const selling = n('selling'); const variable = n('variable')
        const target = has('targetProfit') ? n('targetProfit') : null
        if (selling <= variable) {
          alerts.push('Selling price must exceed variable cost per unit, otherwise every sale loses money and there is no break-even point.')
          return base({ headlineLabel: 'Break-even point', headline: 'No break-even point' })
        }
        const contribution = selling - variable
        const ratio = contribution / selling
        const unitsExact = fixed / contribution
        const unitsWhole = Math.ceil(unitsExact)
        const revenue = fixed / ratio
        const targetUnits = target === null ? null : (fixed + target) / contribution
        const wholeRevenue = unitsWhole * selling
        const targetWholeUnits = targetUnits === null ? null : Math.ceil(targetUnits)
        const rows = [-10, -5, 0, 5, 10].map(delta => {
          const price = selling * (1 + delta / 100)
          const rowContribution = price - variable
          const rowUnits = rowContribution > 0 ? Math.ceil(fixed / rowContribution) : NaN
          return {
            label: delta === 0 ? 'Current price' : `Price ${delta > 0 ? '+' : ''}${delta}%`,
            cells: [fmt(price), fmt(rowContribution), Number.isFinite(rowUnits) ? `${fmtNum(rowUnits, 0)} units` : 'Never'],
            apply: { selling: String(Math.round(price * 100) / 100) }, current: delta === 0,
          }
        })
        return base({
          valid: true, headlineLabel: 'Break-even point', headline: `${fmtNum(unitsWhole, 0)} units`,
          detail: `Sell ${fmtNum(unitsWhole, 0)} whole units (${fmt(wholeRevenue)} revenue) to cover ${fmt(fixed)} fixed costs. Exact break-even is ${fmtNum(unitsExact)} units (${fmt(revenue)} revenue).`,
          stats: [
            { label: 'Break-even revenue (exact)', value: fmt(revenue) },
            { label: `Revenue at ${fmtNum(unitsWhole, 0)} whole units`, value: fmt(wholeRevenue) },
            { label: 'Contribution / unit', value: fmt(contribution) },
            { label: 'Contribution ratio', value: fmtPct(ratio * 100) },
            ...(target !== null && targetUnits !== null
              ? [{ label: `Units for ${fmt(target)} profit`, value: `${fmtNum(targetWholeUnits ?? 0, 0)} units` },
                 { label: 'Revenue at those whole units', value: fmt((targetWholeUnits ?? 0) * selling) }]
              : []),
          ],
          bars: [
            { label: 'Variable cost / unit', value: variable, display: fmt(variable), tone: 'navy' },
            { label: 'Contribution / unit', value: contribution, display: fmt(contribution), tone: 'gold' },
          ],
          workings: [
            { label: 'Fixed costs', value: fmt(fixed) },
            { label: 'Contribution = price − variable cost', value: `${fmt(selling)} − ${fmt(variable)} = ${fmt(contribution)}` },
            { label: 'Break-even units = fixed ÷ contribution', value: `${fmtNum(unitsExact)} → ${fmtNum(unitsWhole, 0)} whole units` },
            { label: 'Break-even revenue (exact)', value: fmt(revenue) },
            { label: `Revenue at ${fmtNum(unitsWhole, 0)} whole units`, value: fmt(wholeRevenue) },
            ...(target !== null && targetUnits !== null
              ? [{ label: `Units for ${fmt(target)} target profit`, value: `${fmtNum(targetUnits)} → ${fmtNum(Math.ceil(targetUnits), 0)} whole units` }]
              : []),
          ],
          summary: `${tool.name}: fixed ${fmt(fixed)}, price ${fmt(selling)}, variable ${fmt(variable)} → break-even ${fmtNum(unitsWhole, 0)} whole units (${fmt(wholeRevenue)} revenue; exact ${fmtNum(unitsExact)} units).`,
          whatIfTitle: 'What if the selling price changes? (costs stay the same)',
          whatIfColumns: ['Price / unit', 'Contribution', 'Break-even'], whatIfRows: rows,
        })
      }
      case 'selling-price-calculator': {
        const cost = n('cost'); const margin = n('margin'); const units = has('units') ? n('units') : 0
        if (has('units') && units <= 0) { alerts.push('Units must be more than zero, or leave the optional units box blank.'); return base({ headline: 'Check units' }) }
        if (margin >= 100) { alerts.push('Target margin must be less than 100% — at 100% the price would be infinite.'); return base({ headline: 'Margin too high' }) }
        const price = cost / (1 - margin / 100)
        const profit = price - cost
        const markup = cost > 0 ? (profit / cost) * 100 : NaN
        const rows = [10, 20, 30, 40, 50, 60].map(target => {
          const rowPrice = cost / (1 - target / 100)
          return {
            label: `${target}% margin`, cells: [fmt(rowPrice), fmt(rowPrice - cost)],
            apply: { margin: String(target) }, current: target === margin,
          }
        })
        return base({
          valid: true, headlineLabel: 'Selling price needed', headline: fmt(price),
          detail: `A ${fmt(cost)} cost at a ${fmtPct(margin)} target margin needs a ${fmt(price)} price (${fmt(profit)} profit per unit)${units ? ` · ${fmt(profit * units)} total profit on ${fmtNum(units, 0)} units` : ''}.`,
          stats: [
            { label: 'Profit per unit', value: fmt(profit) },
            { label: 'Markup on cost', value: Number.isFinite(markup) ? fmtPct(markup) : '—' },
            ...(units ? [{ label: 'Total revenue', value: fmt(price * units) }, { label: 'Total cost', value: fmt(cost * units) }] : []),
          ],
          bars: [
            { label: 'Cost', value: Math.max(0, cost), display: fmt(cost), tone: 'navy' },
            { label: 'Profit in price', value: Math.max(0, profit), display: fmt(profit), tone: 'gold' },
          ],
          workings: [
            { label: 'Cost', value: fmt(cost) },
            { label: 'Price = cost ÷ (1 − margin ÷ 100)', value: `${fmt(cost)} ÷ ${fmtNum(1 - margin / 100, 4)} = ${fmt(price)}` },
            { label: 'Profit per unit', value: fmt(profit) },
            { label: 'Check: profit ÷ price', value: price > 0 ? fmtPct((profit / price) * 100) : '—' },
          ],
          summary: `${tool.name}: cost ${fmt(cost)} at ${fmtPct(margin)} target margin → selling price ${fmt(price)}.`,
          whatIfTitle: 'What price does each target margin need? (cost stays the same)',
          whatIfColumns: ['Selling price', 'Profit / unit'], whatIfRows: rows,
        })
      }
      case 'discount-calculator': {
        const price = n('price'); const discount = n('discount')
        const taxRate = has('tax') ? n('tax') : 0
        const units = has('units') ? n('units') : 1
        if (discount > 100) { alerts.push('Discount cannot be more than 100%.'); return base({ headline: 'Discount too high' }) }
        if (has('units') && units <= 0) { alerts.push('Quantity must be more than zero, or leave the optional quantity box blank for one item.'); return base({ headline: 'Check quantity' }) }
        if (taxRate > 100) { alerts.push('Sales tax cannot be more than 100%.'); return base({ headline: 'Tax too high' }) }
        const saved = (price * discount) / 100
        const finalPrice = price - saved
        const taxAmount = (finalPrice * taxRate) / 100
        const total = (finalPrice + taxAmount) * units
        const rows = [5, 10, 15, 20, 25, 30, 40, 50].map(target => {
          const rowSaved = (price * target) / 100
          return {
            label: `${target}% off`, cells: [fmt(rowSaved), fmt(price - rowSaved)],
            apply: { discount: String(target) }, current: target === discount,
          }
        })
        return base({
          valid: true, headlineLabel: units !== 1 ? `You save on ${fmtNum(units, 0)} items` : 'You save', headline: fmt(saved * units),
          detail: `Final price ${fmt(finalPrice)}${taxRate ? ` + ${fmt(taxAmount)} tax = ${fmt(finalPrice + taxAmount)}` : ''}${units !== 1 ? ` each · ${fmt(total)} total for ${fmtNum(units, 0)}` : ''}.`,
          stats: [
            { label: 'Final price (each)', value: fmt(finalPrice) },
            { label: 'You pay', value: fmtPct(100 - discount) },
            ...(taxRate ? [{ label: 'Tax amount (each)', value: fmt(taxAmount) }] : []),
            ...(units !== 1 ? [{ label: `Total for ${fmtNum(units, 0)}`, value: fmt(total) }] : []),
          ],
          bars: [
            { label: 'You pay', value: Math.max(0, finalPrice), display: fmt(finalPrice), tone: 'navy' },
            { label: 'You save', value: Math.max(0, saved), display: fmt(saved), tone: 'gold' },
          ],
          workings: [
            { label: 'Original price', value: fmt(price) },
            { label: `Discount ${fmtPct(discount)}`, value: `−${fmt(saved)}` },
            { label: 'Final price', value: fmt(finalPrice) },
            ...(taxRate ? [{ label: `Sales tax ${fmtPct(taxRate)} on final price`, value: `+${fmt(taxAmount)}` }] : []),
            ...(units !== 1 ? [{ label: `Total × ${fmtNum(units, 0)}`, value: fmt(total) }] : []),
          ],
          summary: `${tool.name}: ${fmtPct(discount)} off ${fmt(price)} → save ${fmt(saved)} each, final price ${fmt(finalPrice)} each${taxRate ? `, ${fmt(finalPrice + taxAmount)} each with tax` : ''}${units !== 1 ? `; save ${fmt(saved * units)} on ${fmtNum(units, 0)} items, total to pay ${fmt(total)}` : ''}.`,
          whatIfTitle: 'What does each discount save? (original price stays the same)',
          whatIfColumns: ['You save (each)', 'Final price (each)'], whatIfRows: rows,
        })
      }
      case 'late-payment-fee-calculator': {
        const balance = n('balance'); const rate = n('rate'); const days = n('days'); const fixedFee = n('fixedFee')
        const interest = (balance * rate) / 100 * (days / 365)
        const fee = feeType === 'fixed' ? fixedFee : interest
        const daily = (balance * rate) / 100 / 365
        const rows = [7, 14, 30, 60, 90, 180].map(rowDays => {
          const rowFee = (balance * rate) / 100 * (rowDays / 365)
          return {
            label: `${rowDays} days late`, cells: [fmt(rowFee), fmt(balance + rowFee)],
            apply: { days: String(rowDays) }, applyFeeType: 'interest' as FeeType, current: feeType === 'interest' && rowDays === days,
          }
        })
        return base({
          valid: true, headlineLabel: 'Estimated late fee', headline: fmt(fee),
          detail: feeType === 'interest'
            ? `Simple interest at ${fmtPct(rate)} a year on ${fmt(balance)} for ${fmtNum(days, 0)} days. Total now due: ${fmt(balance + fee)}.`
            : `Fixed fee entered by you. Total now due: ${fmt(balance + fee)}.`,
          stats: [
            { label: 'Total now due', value: fmt(balance + fee) },
            ...(feeType === 'interest'
              ? [{ label: 'Interest per day', value: fmt(daily) }, { label: 'Interest per week', value: fmt(daily * 7) }]
              : rate >= 0 && days >= 0 && has('rate') && has('days')
                ? [{ label: 'Simple-interest equivalent', value: fmt(interest) }] : []),
          ],
          bars: [
            { label: 'Overdue balance', value: Math.max(0, balance), display: fmt(balance), tone: 'navy' },
            { label: 'Late fee', value: Math.max(0, fee), display: fmt(fee), tone: 'gold' },
          ],
          workings: feeType === 'interest'
            ? [
                { label: 'Overdue balance', value: fmt(balance) },
                { label: 'Fee = balance × rate × days ÷ 365', value: `${fmt(balance)} × ${fmtPct(rate)} × ${fmtNum(days, 0)} ÷ 365` },
                { label: 'Estimated fee', value: fmt(fee) },
                { label: 'Total now due', value: fmt(balance + fee) },
              ]
            : [
                { label: 'Overdue balance', value: fmt(balance) },
                { label: 'Fixed fee (entered by you)', value: fmt(fixedFee) },
                { label: 'Total now due', value: fmt(balance + fee) },
              ],
          summary: `${tool.name}: ${feeType === 'interest' ? `${fmtPct(rate)} simple interest on ${fmt(balance)} for ${fmtNum(days, 0)} days` : `fixed fee on ${fmt(balance)}`} → fee ${fmt(fee)}, total due ${fmt(balance + fee)}.`,
          whatIfTitle: feeType === 'fixed' ? 'Compare with simple interest if it stays unpaid longer (Apply switches to interest)' : 'What if it stays unpaid longer? (simple interest)',
          whatIfColumns: ['Fee', 'Total due'], whatIfRows: rows,
        })
      }
      case 'zakat-calculator': {
        const parsed = {
          cash: n('cash'), bankBalance: n('bankBalance'), goldGrams: n('goldGrams'),
          goldPricePerGram: n('goldPricePerGram'), goldDirectValue: n('goldDirectValue'),
          silverGrams: n('silverGrams'), silverPricePerGram: n('silverPricePerGram'),
          businessInventory: n('businessInventory'), receivables: n('receivables'),
          liabilities: n('liabilities'), nisabMetal,
        }
        const zakat = calculateZakat(parsed)
        const hasAnyInput = fields.some(field => has(field.key))
        if (zakat.nisabValue === null) {
          alerts.push(`Enter the ${nisabMetal} price per gram so the ${nisabMetal} nisab (${NISAB_GRAMS[nisabMetal]} grams × price per gram) can be worked out. Until then, the calculator can total your assets but cannot say whether zakat is due.`)
        }
        if (parsed.goldGrams > 0 && parsed.goldPricePerGram <= 0 && parsed.goldDirectValue <= 0) {
          alerts.push(`You entered gold grams without a gold price per gram or a direct gold value, so your gold is currently counted as ${fmt(0)}.`)
        }
        if (parsed.silverGrams > 0 && parsed.silverPricePerGram <= 0) {
          alerts.push(`You entered silver grams without a silver price per gram, so your silver is currently counted as ${fmt(0)}.`)
        }
        const rows = [0.9, 1, 1.1, 1.25].map(factor => {
          const net = zakat.netAssets * factor
          const due = zakat.nisabValue === null ? null : net >= zakat.nisabValue ? net * 0.025 : 0
          return {
            label: factor === 1 ? 'Current net assets' : `Net assets ${factor < 1 ? '−10%' : `+${Math.round((factor - 1) * 100)}%`}`,
            cells: [fmt(net), due === null ? 'Enter nisab price' : fmt(due)],
            current: factor === 1,
          }
        })
        return base({
          valid: zakat.zakatDue !== null,
          headlineLabel: 'Zakat due (2.5% of net assets)',
          headline: zakat.zakatDue === null ? 'Enter the nisab price' : fmt(zakat.zakatDue),
          detail: zakat.meetsNisab === true
            ? `Your net assets meet the ${nisabMetal} nisab, so zakat is 2.5% of ${fmt(zakat.netAssets)}.`
            : zakat.meetsNisab === false
              ? `No zakat due on these figures: net assets are ${fmt(zakat.shortfall)} below the ${nisabMetal} nisab threshold.`
              : hasAnyInput ? `Add the ${nisabMetal} price per gram to complete the nisab check.` : 'Enter your assets and today’s metal price to begin.',
          stats: [
            { label: 'Net zakatable assets', value: fmt(zakat.netAssets) },
            { label: `Nisab (${nisabMetal})`, value: zakat.nisabValue === null ? 'Enter price / gram' : fmt(zakat.nisabValue) },
            { label: 'Total assets', value: fmt(zakat.assetsTotal) },
            { label: 'Less liabilities', value: `−${fmt(zakat.liabilities)}` },
          ],
          bars: [
            { label: 'Net assets', value: Math.max(0, zakat.netAssets), display: fmt(zakat.netAssets), tone: 'navy' },
            { label: `Nisab (${nisabMetal})`, value: Math.max(0, zakat.nisabValue ?? 0), display: zakat.nisabValue === null ? '—' : fmt(zakat.nisabValue), tone: 'gold' },
          ],
          workings: [
            { label: 'Cash + bank', value: fmt(parsed.cash + parsed.bankBalance) },
            { label: parsed.goldDirectValue > 0 ? 'Gold (direct value entered)' : 'Gold (grams × price / gram)', value: fmt(zakat.goldValue) },
            { label: 'Silver (grams × price / gram)', value: fmt(zakat.silverValue) },
            { label: 'Business inventory + receivables', value: fmt(parsed.businessInventory + parsed.receivables) },
            { label: 'Total zakatable assets', value: fmt(zakat.assetsTotal) },
            { label: 'Less: deductible liabilities', value: `−${fmt(zakat.liabilities)}` },
            { label: 'Net zakatable assets', value: fmt(zakat.netAssets) },
            { label: `Nisab (${nisabMetal}: ${zakat.nisabGrams}g × price / gram)`, value: zakat.nisabValue === null ? 'Enter price per gram' : fmt(zakat.nisabValue) },
            { label: 'Zakat due (2.5% if nisab met)', value: zakat.zakatDue === null ? '—' : fmt(zakat.zakatDue) },
          ],
          summary: zakat.zakatDue === null
            ? `${tool.name}: net zakatable assets ${fmt(zakat.netAssets)}; enter the ${nisabMetal} price per gram to complete the nisab check.`
            : zakat.meetsNisab
              ? `${tool.name}: net zakatable assets ${fmt(zakat.netAssets)}; nisab (${nisabMetal}) ${fmt(zakat.nisabValue ?? 0)}; zakat due (2.5%) ${fmt(zakat.zakatDue)}.`
              : `${tool.name}: net zakatable assets ${fmt(zakat.netAssets)} are below the ${nisabMetal} nisab of ${fmt(zakat.nisabValue ?? 0)}, so no zakat is due on these figures.`,
          whatIfTitle: 'What if net assets change? (nisab stays the same)',
          whatIfColumns: ['Net assets', 'Zakat due'], whatIfRows: rows,
        })
      }
      case 'freelance-hourly-rate-calculator': {
        const income = n('income'); const expenses = n('expenses'); const hours = n('hours')
        const buffer = has('buffer') ? n('buffer') : 0
        const hoursPerDay = has('hoursPerDay') && n('hoursPerDay') > 0 ? n('hoursPerDay') : 8
        if (hours <= 0) { alerts.push('Annual billable hours must be greater than zero — your rate is the annual total spread over those hours.'); return base({ headlineLabel: 'Your hourly rate', headline: 'Add billable hours' }) }
        if (hours > 3500) alerts.push('That is more billable hours than most people can sustain in a year (about 67 hrs/week, every week). Check the figure — a lower, realistic number gives a safer rate.')
        if (buffer > 100) { alerts.push('Buffer cannot be more than 100%.'); return base({ headlineLabel: 'Your hourly rate', headline: 'Buffer too high' }) }
        if (has('hoursPerDay') && n('hoursPerDay') > 24) { alerts.push('Billable hours per day cannot be more than 24.'); return base({ headlineLabel: 'Your hourly rate', headline: 'Check hours per day' }) }
        const annualTotal = income + expenses
        const baseRate = annualTotal / hours
        const rate = baseRate * (1 + buffer / 100)
        const rows = [600, 800, 1000, 1200, 1500, 1800].map(rowHours => {
          const rowRate = (annualTotal / rowHours) * (1 + buffer / 100)
          return {
            label: `${fmtNum(rowHours, 0)} billable hrs/yr`,
            cells: [fmt(rowRate), fmt(rowRate * hoursPerDay), `${fmtNum(rowHours / 48, 1)} hrs/wk`],
            apply: { hours: String(rowHours) }, current: rowHours === hours,
          }
        })
        return base({
          valid: true, headlineLabel: 'Charge at least', headline: `${fmt(rate)}/hour`,
          detail: `${fmt(income)} income + ${fmt(expenses)} expenses over ${fmtNum(hours, 0)} billable hours${buffer ? `, plus a ${fmtPct(buffer)} buffer` : ''}. That is ${fmt(rate * hoursPerDay)} for a ${fmtNum(hoursPerDay)}-hour billable day.`,
          stats: [
            { label: `Day rate (${fmtNum(hoursPerDay)} billable hrs)`, value: fmt(rate * hoursPerDay) },
            { label: 'Revenue needed / month', value: fmt((rate * hours) / 12) },
            { label: 'Revenue needed / week (48 wks)', value: fmt((rate * hours) / 48) },
            { label: 'Base rate before buffer', value: `${fmt(baseRate)}/hour` },
          ],
          bars: [
            { label: 'Your income', value: Math.max(0, income), display: fmt(income), tone: 'navy' },
            { label: 'Business expenses', value: Math.max(0, expenses), display: fmt(expenses), tone: 'gold' },
          ],
          workings: [
            { label: 'Desired annual income', value: fmt(income) },
            { label: 'Plus: annual business expenses', value: `+${fmt(expenses)}` },
            { label: 'Annual revenue needed', value: fmt(annualTotal) },
            { label: `Base rate = total ÷ ${fmtNum(hours, 0)} billable hours`, value: `${fmt(baseRate)}/hour` },
            ...(buffer ? [{ label: `Plus ${fmtPct(buffer)} tax/benefits/profit buffer`, value: `${fmt(rate)}/hour` }] : []),
            { label: `Day rate (${fmtNum(hoursPerDay)} billable hrs)`, value: fmt(rate * hoursPerDay) },
            { label: 'Check: rate × billable hours', value: fmt(rate * hours) },
          ],
          summary: `${tool.name}: ${fmt(income)} income + ${fmt(expenses)} expenses over ${fmtNum(hours, 0)} billable hours${buffer ? ` + ${fmtPct(buffer)} buffer` : ''} → charge at least ${fmt(rate)}/hour (${fmt(rate * hoursPerDay)} per ${fmtNum(hoursPerDay)}-hour day).`,
          whatIfTitle: 'What if you bill fewer or more hours? (income and expenses stay the same)',
          whatIfColumns: ['Hourly rate', 'Day rate', 'Pace'], whatIfRows: rows,
        })
      }
      case 'billable-hours-calculator': {
        const worked = n('hours'); const breakHours = n('break')
        const rate = has('rate') ? n('rate') : null
        const days = has('daysPerWeek') ? n('daysPerWeek') : null
        const rounding = has('rounding') ? n('rounding') : 0
        if (worked > 24) { alerts.push('Hours worked in one day cannot be more than 24. Split a longer period into separate days.'); return base({ headlineLabel: 'Billable hours', headline: 'More than a day' }) }
        if (breakHours > worked) { alerts.push('Unpaid breaks are longer than the hours worked, so there is no billable time left. Check both figures.'); return base({ headlineLabel: 'Billable hours', headline: 'Breaks exceed work' }) }
        if (days !== null && days > 7) { alerts.push('Days per week cannot be more than 7.'); return base({ headlineLabel: 'Billable hours', headline: 'Too many days' }) }
        if (rounding > 60) { alerts.push('Rounding increment cannot be more than 60 minutes.'); return base({ headlineLabel: 'Billable hours', headline: 'Rounding too large' }) }
        const billable = worked - breakHours
        const rounded = rounding > 0 ? Math.ceil((billable * 60) / rounding) * (rounding / 60) : billable
        const utilization = worked > 0 ? (billable / worked) * 100 : 0
        const rows = [0, 0.25, 0.5, 0.75, 1, 1.5].map(rowBreak => {
          const rowBillable = Math.max(0, worked - rowBreak)
          const rowRounded = rounding > 0 ? Math.ceil((rowBillable * 60) / rounding) * (rounding / 60) : rowBillable
          return {
            label: rowBreak === 0 ? 'No break' : `${fmtDuration(rowBreak)} break`,
            cells: [fmtDuration(rowBillable), fmtHours(rowBillable), rate !== null ? fmt(rowRounded * rate) : `${fmtNum(worked > 0 ? (rowBillable / worked) * 100 : 0)}%`],
            apply: { break: String(rowBreak) }, current: rowBreak === breakHours,
          }
        })
        return base({
          valid: true, headlineLabel: 'Billable hours', headline: fmtDuration(billable),
          detail: `${fmtHours(billable)} billable from ${fmtHours(worked)} worked less ${fmtHours(breakHours)} unpaid breaks (${fmtPct(utilization)} of your day)${rounding > 0 ? `, rounded up to ${fmtDuration(rounded)} for billing` : ''}${rate !== null ? ` · worth ${fmt(rounded * rate)} at ${fmt(rate)}/hour` : ''}.`,
          stats: [
            { label: 'Decimal hours (for invoices)', value: fmtNum(Math.round(billable * 100) / 100) },
            { label: 'Billable minutes', value: `${fmtNum(Math.round(billable * 60), 0)} min` },
            { label: 'Share of day billable', value: fmtPct(utilization) },
            ...(rounding > 0 ? [{ label: `Rounded up to ${fmtNum(rounding, 0)} min`, value: `${fmtDuration(rounded)} (${fmtNum(Math.round(rounded * 100) / 100)} hrs)` }] : []),
            ...(rate !== null ? [{ label: 'Value of this time', value: fmt(rounded * rate) }] : []),
            ...(days !== null && days > 0 ? [{ label: `Weekly billable (${fmtNum(days)} days)`, value: fmtDuration(rounded * days) }] : []),
            ...(days !== null && days > 0 && rate !== null ? [{ label: 'Weekly value', value: fmt(rounded * rate * days) }] : []),
          ],
          bars: [
            { label: 'Billable', value: Math.max(0, billable), display: fmtDuration(billable), tone: 'gold' },
            { label: 'Unpaid breaks', value: Math.max(0, breakHours), display: fmtDuration(breakHours), tone: 'navy' },
          ],
          workings: [
            { label: 'Hours worked', value: `${fmtDuration(worked)} (${fmtHours(worked)})` },
            { label: 'Less: unpaid breaks', value: `−${fmtDuration(breakHours)} (${fmtHours(breakHours)})` },
            { label: 'Billable time', value: `${fmtDuration(billable)} (${fmtHours(billable)})` },
            ...(rounding > 0 ? [{ label: `Rounded up to nearest ${fmtNum(rounding, 0)} minutes`, value: `${fmtDuration(rounded)} (${fmtHours(rounded)})` }] : []),
            ...(rate !== null ? [{ label: `Value at ${fmt(rate)}/hour`, value: fmt(rounded * rate) }] : []),
            ...(days !== null && days > 0 ? [{ label: `Weekly (${fmtNum(days)} days)`, value: fmtDuration(rounded * days) }] : []),
          ],
          summary: `${tool.name}: ${fmtHours(worked)} worked − ${fmtHours(breakHours)} breaks = ${fmtDuration(billable)} billable (${fmtHours(billable)})${rate !== null ? `, worth ${fmt(rounded * rate)} at ${fmt(rate)}/hour` : ''}.`,
          whatIfTitle: 'What if the unpaid break is shorter or longer? (hours worked stay the same)',
          whatIfColumns: ['Billable', 'Decimal', rate !== null ? 'Value' : 'Of day'], whatIfRows: rows,
        })
      }
      case 'work-hours-calculator': {
        const start = parseTime(values.start ?? ''); const end = parseTime(values.end ?? '')
        const breakHours = n('break')
        const rate = has('rate') ? n('rate') : null
        const days = has('daysPerWeek') ? n('daysPerWeek') : null
        const rounding = has('rounding') ? n('rounding') : 0
        if (start === null || end === null) return base({ headlineLabel: 'Work hours', headline: 'Enter shift times' })
        const overnight = end < start
        const grossMinutes = (overnight ? end + 1440 : end) - start
        if (grossMinutes <= 0) { alerts.push('Start and end times are the same, so the shift is zero hours. For a full 24-hour shift, split it into two entries.'); return base({ headlineLabel: 'Work hours', headline: 'Zero-length shift' }) }
        if (breakHours * 60 > grossMinutes) { alerts.push('Unpaid breaks are longer than the whole shift. Check the break length and shift times.'); return base({ headlineLabel: 'Work hours', headline: 'Breaks exceed shift' }) }
        if (days !== null && days > 21) { alerts.push('Shifts per week looks too high — even three shifts a day is 21 a week. Check the figure.'); return base({ headlineLabel: 'Work hours', headline: 'Too many shifts' }) }
        if (rounding > 60) { alerts.push('Rounding increment cannot be more than 60 minutes.'); return base({ headlineLabel: 'Work hours', headline: 'Rounding too large' }) }
        const gross = grossMinutes / 60
        const net = gross - breakHours
        if (days !== null && net * days > 168) { alerts.push('Those shifts add up to more than the 168 hours in a week. Check the shift length and shifts per week.'); return base({ headlineLabel: 'Work hours', headline: 'More than a week' }) }
        const rounded = rounding > 0 ? Math.ceil((net * 60) / rounding) * (rounding / 60) : net
        const rows = [0, 0.25, 0.5, 0.75, 1, 1.5].map(rowBreak => {
          const rowNet = Math.max(0, gross - rowBreak)
          const rowRounded = rounding > 0 ? Math.ceil((rowNet * 60) / rounding) * (rounding / 60) : rowNet
          return {
            label: rowBreak === 0 ? 'No break' : `${fmtDuration(rowBreak)} break`,
            cells: [fmtDuration(rowNet), fmtHours(rowNet), rate !== null ? fmt(rowRounded * rate) : `${fmtNum(Math.round(rowNet * 60), 0)} min`],
            apply: { break: String(rowBreak) }, current: rowBreak === breakHours,
          }
        })
        return base({
          valid: true, headlineLabel: overnight ? 'Work hours (overnight shift)' : 'Work hours', headline: fmtDuration(net),
          detail: `${fmtClock(start)} to ${fmtClock(end)}${overnight ? ' next day' : ''} is ${fmtDuration(gross)} gross, less ${fmtDuration(breakHours)} unpaid breaks = ${fmtHours(net)} paid${rate !== null ? ` · ${fmt(rounded * rate)} at ${fmt(rate)}/hour` : ''}.`,
          stats: [
            { label: 'Gross shift length', value: `${fmtDuration(gross)} (${fmtHours(gross)})` },
            { label: 'Decimal hours (for timesheets)', value: fmtNum(Math.round(net * 100) / 100) },
            { label: 'Paid minutes', value: `${fmtNum(Math.round(net * 60), 0)} min` },
            ...(rounding > 0 ? [{ label: `Rounded up to ${fmtNum(rounding, 0)} min`, value: `${fmtDuration(rounded)} (${fmtNum(Math.round(rounded * 100) / 100)} hrs)` }] : []),
            ...(rate !== null ? [{ label: 'Pay for this shift', value: fmt(rounded * rate) }] : []),
            ...(days !== null && days > 0 ? [{ label: `Weekly hours (${fmtNum(days)} shifts)`, value: fmtDuration(rounded * days) }] : []),
            ...(days !== null && days > 0 && rate !== null ? [{ label: 'Weekly pay', value: fmt(rounded * rate * days) }] : []),
          ],
          bars: [
            { label: 'Paid work', value: Math.max(0, net), display: fmtDuration(net), tone: 'gold' },
            { label: 'Unpaid breaks', value: Math.max(0, breakHours), display: fmtDuration(breakHours), tone: 'navy' },
          ],
          workings: [
            { label: 'Shift', value: `${fmtClock(start)} → ${fmtClock(end)}${overnight ? ' (next day)' : ''}` },
            { label: 'Gross duration', value: `${fmtDuration(gross)} (${fmtHours(gross)})` },
            { label: 'Less: unpaid breaks', value: `−${fmtDuration(breakHours)} (${fmtHours(breakHours)})` },
            { label: 'Paid work hours', value: `${fmtDuration(net)} (${fmtHours(net)})` },
            ...(rounding > 0 ? [{ label: `Rounded up to nearest ${fmtNum(rounding, 0)} minutes`, value: `${fmtDuration(rounded)} (${fmtHours(rounded)})` }] : []),
            ...(rate !== null ? [{ label: `Pay at ${fmt(rate)}/hour`, value: fmt(rounded * rate) }] : []),
            ...(days !== null && days > 0 ? [{ label: `Weekly (${fmtNum(days)} shifts)`, value: fmtDuration(rounded * days) }] : []),
          ],
          summary: `${tool.name}: ${fmtClock(start)} to ${fmtClock(end)}${overnight ? ' overnight' : ''} less ${fmtDuration(breakHours)} breaks = ${fmtDuration(net)} (${fmtHours(net)})${rate !== null ? `, ${fmt(rounded * rate)} at ${fmt(rate)}/hour` : ''}.`,
          whatIfTitle: 'What if the unpaid break changes? (shift times stay the same)',
          whatIfColumns: ['Paid hours', 'Decimal', rate !== null ? 'Pay' : 'Minutes'], whatIfRows: rows,
        })
      }
      case 'project-pricing-calculator': {
        const hours = n('hours'); const rate = n('rate'); const costs = n('costs')
        const contingency = has('contingency') ? n('contingency') : 0
        const discount = has('discount') ? n('discount') : 0
        const tax = has('tax') ? n('tax') : 0
        const depositPct = has('deposit') ? n('deposit') : null
        if (discount > 100) { alerts.push('Discount cannot be more than 100%.'); return base({ headlineLabel: 'Project price', headline: 'Discount too high' }) }
        if (depositPct !== null && depositPct > 100) { alerts.push('Deposit cannot be more than 100% of the price.'); return base({ headlineLabel: 'Project price', headline: 'Deposit too high' }) }
        if (contingency > 100) { alerts.push('Contingency cannot be more than 100% — that would more than double the price.'); return base({ headlineLabel: 'Project price', headline: 'Contingency too high' }) }
        if (tax > 100) { alerts.push('Tax cannot be more than 100%.'); return base({ headlineLabel: 'Project price', headline: 'Tax too high' }) }
        const priceFor = (rowHours: number) => {
          const rowLabour = rowHours * rate
          const rowSubtotal = rowLabour + costs
          const rowContingency = (rowSubtotal * contingency) / 100
          const rowDiscount = ((rowSubtotal + rowContingency) * discount) / 100
          const rowTaxBase = rowSubtotal + rowContingency - rowDiscount
          return rowTaxBase + (rowTaxBase * tax) / 100
        }
        const labour = hours * rate
        const subtotal = labour + costs
        const contingencyAmount = (subtotal * contingency) / 100
        const discountAmount = ((subtotal + contingencyAmount) * discount) / 100
        const taxBase = subtotal + contingencyAmount - discountAmount
        const taxAmount = (taxBase * tax) / 100
        const total = taxBase + taxAmount
        const deposit = depositPct !== null ? (total * depositPct) / 100 : null
        const rows = [0.5, 0.75, 1, 1.25, 1.5, 2].map(factor => {
          const rowHours = Math.round(hours * factor * 10) / 10
          const rowTotal = priceFor(rowHours)
          return {
            label: factor === 1 ? `Current: ${fmtNum(rowHours)} hrs` : `${fmtNum(rowHours)} hrs (${factor < 1 ? '−' : '+'}${Math.abs(Math.round((factor - 1) * 100))}%)`,
            cells: [fmt(rowTotal), rowHours > 0 ? `${fmt(rowTotal / rowHours)}/hr` : '—'],
            apply: { hours: String(rowHours) }, current: factor === 1,
          }
        })
        return base({
          valid: true, headlineLabel: 'Project price', headline: fmt(total),
          detail: `${fmtNum(hours)} hours at ${fmt(rate)}/hour (${fmt(labour)} labour) plus ${fmt(costs)} costs${contingency ? `, ${fmtPct(contingency)} contingency` : ''}${discount ? `, ${fmtPct(discount)} discount` : ''}${tax ? ` and ${fmtPct(tax)} tax` : ''}.${deposit !== null ? ` Ask for ${fmt(deposit)} upfront (${fmtPct(depositPct ?? 0)}), balance ${fmt(total - deposit)} on delivery.` : ''}`,
          stats: [
            { label: 'Labour', value: fmt(labour) },
            { label: 'Effective hourly rate', value: hours > 0 ? `${fmt(total / hours)}/hour` : '—' },
            ...(deposit !== null ? [{ label: `Deposit (${fmtPct(depositPct ?? 0)})`, value: fmt(deposit) }, { label: 'Balance on delivery', value: fmt(total - deposit) }] : []),
            ...(tax ? [{ label: 'Tax included', value: fmt(taxAmount) }] : []),
          ],
          bars: [
            { label: 'Labour', value: Math.max(0, labour), display: fmt(labour), tone: 'navy' },
            { label: 'Project costs', value: Math.max(0, costs), display: fmt(costs), tone: 'gold' },
            ...(contingency ? [{ label: 'Contingency', value: Math.max(0, contingencyAmount), display: fmt(contingencyAmount), tone: 'green' as const }] : []),
          ],
          workings: [
            { label: `Labour: ${fmtNum(hours)} hrs × ${fmt(rate)}`, value: fmt(labour) },
            { label: 'Plus: additional project costs', value: `+${fmt(costs)}` },
            { label: 'Subtotal', value: fmt(subtotal) },
            ...(contingency ? [{ label: `Plus ${fmtPct(contingency)} contingency`, value: `+${fmt(contingencyAmount)}` }] : []),
            ...(discount ? [{ label: `Less ${fmtPct(discount)} discount`, value: `−${fmt(discountAmount)}` }] : []),
            ...(tax ? [{ label: `Plus ${fmtPct(tax)} tax`, value: `+${fmt(taxAmount)}` }] : []),
            { label: 'Project price', value: fmt(total) },
            ...(deposit !== null ? [{ label: `Deposit due upfront (${fmtPct(depositPct ?? 0)})`, value: fmt(deposit) }, { label: 'Balance on delivery', value: fmt(total - deposit) }] : []),
          ],
          summary: `${tool.name}: ${fmtNum(hours)} hrs × ${fmt(rate)} + ${fmt(costs)} costs${contingency ? ` + ${fmtPct(contingency)} contingency` : ''}${discount ? ` − ${fmtPct(discount)} discount` : ''}${tax ? ` + ${fmtPct(tax)} tax` : ''} → project price ${fmt(total)}${deposit !== null ? ` (${fmt(deposit)} deposit, ${fmt(total - deposit)} balance)` : ''}.`,
          whatIfTitle: 'What if the project takes fewer or more hours? (rate and costs stay the same)',
          whatIfColumns: ['Project price', 'Effective rate'], whatIfRows: rows,
        })
      }
      case 'hourly-to-salary-calculator': {
        const rate = n('rate'); const hours = n('hours'); const weeks = n('weeks')
        const overtimeHours = has('overtimeHours') ? n('overtimeHours') : 0
        const multiplier = has('overtimeMultiplier') ? n('overtimeMultiplier') : 1.5
        const deductions = has('deductions') ? n('deductions') : null
        if (weeks > 52) { alerts.push('Paid weeks per year cannot be more than 52.'); return base({ headlineLabel: 'Estimated annual pay', headline: 'Too many weeks' }) }
        if (weeks <= 0 || hours <= 0) { alerts.push('Paid hours per week and paid weeks per year must both be more than zero.'); return base({ headlineLabel: 'Estimated annual pay', headline: 'Add hours and weeks' }) }
        if (hours + overtimeHours > 168) { alerts.push('Paid hours cannot exceed 168 in a week.'); return base({ headlineLabel: 'Estimated annual pay', headline: 'Too many hours' }) }
        if (overtimeHours > 0 && multiplier < 1) alerts.push('Overtime multiplier is below 1, so overtime pays less than regular hours. Use 1.5 for time-and-a-half or 2 for double time.')
        if (deductions !== null && deductions > 100) { alerts.push('Deductions cannot be more than 100%.'); return base({ headlineLabel: 'Estimated annual pay', headline: 'Deductions too high' }) }
        const weeklyBase = rate * hours
        const weeklyOvertime = rate * multiplier * overtimeHours
        const weekly = weeklyBase + weeklyOvertime
        const annual = weekly * weeks
        const takeHome = deductions !== null ? annual * (1 - deductions / 100) : null
        const rows = [15, 20, 25, 30, 40, 50, 75, 100].map(rowRate => {
          const rowAnnual = (rowRate * hours + rowRate * multiplier * overtimeHours) * weeks
          return {
            label: `${fmt(rowRate)}/hour`,
            cells: [fmt(rowAnnual), fmt(rowAnnual / 12), fmt(rowAnnual / Math.max(1, weeks))],
            apply: { rate: String(rowRate) }, current: rowRate === rate,
          }
        })
        return base({
          valid: true, headlineLabel: 'Estimated annual pay (gross)', headline: fmt(annual),
          detail: `${fmt(rate)}/hour × ${fmtNum(hours)} hrs/week × ${fmtNum(weeks)} weeks${overtimeHours ? `, plus ${fmtNum(overtimeHours)} overtime hrs/week at ${fmtNum(multiplier)}×` : ''} = ${fmt(annual / 12)} a month before taxes and deductions.`,
          stats: [
            { label: 'Monthly (gross)', value: fmt(annual / 12) },
            { label: 'Weekly (gross)', value: fmt(weekly) },
            { label: 'Every two weeks', value: fmt(weekly * 2) },
            { label: 'Paid hours / year', value: `${fmtNum((hours + overtimeHours) * weeks, 0)} hrs` },
            ...(overtimeHours ? [{ label: 'Overtime pay / year', value: fmt(weeklyOvertime * weeks) }] : []),
            ...(takeHome !== null ? [{ label: `Take-home after ${fmtPct(deductions ?? 0)}`, value: `${fmt(takeHome)} /yr · ${fmt(takeHome / 12)} /mo` }] : []),
          ],
          bars: [
            { label: 'Base pay', value: Math.max(0, weeklyBase * weeks), display: fmt(weeklyBase * weeks), tone: 'navy' },
            ...(overtimeHours ? [{ label: 'Overtime pay', value: Math.max(0, weeklyOvertime * weeks), display: fmt(weeklyOvertime * weeks), tone: 'gold' as const }] : []),
          ],
          workings: [
            { label: `Base: ${fmt(rate)} × ${fmtNum(hours)} hrs × ${fmtNum(weeks)} weeks`, value: fmt(weeklyBase * weeks) },
            ...(overtimeHours ? [{ label: `Overtime: ${fmt(rate)} × ${fmtNum(multiplier)} × ${fmtNum(overtimeHours)} hrs × ${fmtNum(weeks)} weeks`, value: fmt(weeklyOvertime * weeks) }] : []),
            { label: 'Annual gross pay', value: fmt(annual) },
            { label: 'Monthly (annual ÷ 12)', value: fmt(annual / 12) },
            { label: 'Weekly', value: fmt(weekly) },
            ...(takeHome !== null ? [{ label: `Less ${fmtPct(deductions ?? 0)} taxes & deductions (estimate)`, value: `−${fmt(annual - takeHome)}` }, { label: 'Estimated take-home / year', value: fmt(takeHome) }] : []),
          ],
          summary: `${tool.name}: ${fmt(rate)}/hour × ${fmtNum(hours)} hrs/week × ${fmtNum(weeks)} weeks${overtimeHours ? ` + ${fmtNum(overtimeHours)} overtime hrs at ${fmtNum(multiplier)}×` : ''} → ${fmt(annual)} a year, ${fmt(annual / 12)} a month, ${fmt(weekly)} a week (gross).`,
          whatIfTitle: 'What does each hourly rate pay? (hours and weeks stay the same)',
          whatIfColumns: ['Annual', 'Monthly', 'Weekly'], whatIfRows: rows,
        })
      }

      default:
        return base({})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, values, currency, feeType, nisabMetal])

  const setValue = (key: string, value: string) => {
    // Editing a metal price by hand turns auto-fill off: the user's local
    // rate always wins and is never overwritten by a later refresh.
    if (key === 'goldPricePerGram' || key === 'silverPricePerGram') setMetalAuto(false)
    setValues(previous => ({ ...previous, [key]: value }))
  }
  const stepValue = (field: FieldDef, direction: 1 | -1) => {
    const current = cleanNumber(values[field.key] ?? '')
    const next = Math.max(0, (Number.isFinite(current) ? current : 0) + direction * field.step)
    setValue(field.key, String(Math.round(next * 100) / 100))
  }
  const changeCurrency = (next: string) => {
    if (slug === 'zakat-calculator' && !metalAuto && (values.goldPricePerGram || values.silverPricePerGram)) {
      setNotice(`Currency changed to ${next}. Your manually entered metal price was not converted — update it to today's ${next} price per gram, or tap "Use live price".`)
    }
    setCurrency(next)
  }
  const reset = () => {
    setValues({ ...defaults.values }); setCurrency(defaults.currency); setMetalAuto(true); setMetalRefresh(count => count + 1)
    setFeeType(defaults.feeType); setNisabMetal(defaults.nisabMetal); setNotice('Reset to defaults.')
  }
  const applyPreset = (preset: (typeof PRESETS)[Slug][number]) => {
    setValues({ ...defaults.values, ...preset.values })
    setMetalAuto(!preset.values.goldPricePerGram && !preset.values.silverPricePerGram)
    if (!preset.values.goldPricePerGram && !preset.values.silverPricePerGram) setMetalRefresh(count => count + 1)
    if (preset.currency) setCurrency(preset.currency)
    if (preset.feeType) setFeeType(preset.feeType)
    if (preset.nisabMetal) setNisabMetal(preset.nisabMetal)
    setNotice(`Loaded: ${preset.label}`)
  }
  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key); window.setTimeout(() => setCopied(''), 1600)
    } catch {
      // Clipboard API is blocked in some in-app browsers; fall back to a
      // temporary textarea + execCommand before giving up.
      try {
        const area = document.createElement('textarea')
        area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'
        document.body.appendChild(area); area.select()
        const ok = document.execCommand('copy'); area.remove()
        if (!ok) throw new Error('copy')
        setCopied(key); window.setTimeout(() => setCopied(''), 1600)
      } catch { setNotice('Copy was blocked by the browser — select the result text instead.') }
    }
  }
  const breakdownText = () => [
    tool.name, `${result.headlineLabel}: ${result.headline}`, result.detail, '',
    ...result.workings.map(row => `${row.label}: ${row.value}`),
    ...(result.alerts.length ? ['', ...result.alerts] : []), '',
    `Formula: ${tool.formula}`, 'Calculated free at tools.digitalivez.com',
  ].join('\n')
  const share = async () => {
    const url = `https://tools.digitalivez.com${tool.route}`
    if (navigator.share) {
      try { await navigator.share({ title: tool.name, text: result.summary, url }); return }
      catch (error) {
        // The user closing the share sheet is not a failure: do not then
        // silently copy to their clipboard.
        if (error instanceof Error && error.name === 'AbortError') return
      }
    }
    await copyText('share', `${result.summary} ${url}`)
    setNotice('Share text + link copied.')
  }

  const downloadPng = () => {
    const canvas = document.createElement('canvas')
    // Height grows with the workings so zakat's 9 rows are never cut off.
    canvas.width = 1200; canvas.height = Math.max(820, 560 + result.workings.length * 42)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, canvas.height)
    ctx.fillStyle = '#142338'; ctx.fillRect(0, 0, 1200, 130)
    ctx.fillStyle = '#c4a46c'; ctx.fillRect(0, 130, 1200, 6)
    ctx.fillStyle = '#ffffff'; ctx.font = '700 40px Arial'; ctx.fillText(tool.name, 56, 62)
    ctx.fillStyle = '#d7e0ec'; ctx.font = '24px Arial'; ctx.fillText('Free calculator · tools.digitalivez.com', 56, 100)
    ctx.fillStyle = '#647482'; ctx.font = '700 24px Arial'
    ctx.fillText(result.headlineLabel.toUpperCase(), 56, 205)
    ctx.fillStyle = '#142338'; let headlineSize = 76; ctx.font = `800 ${headlineSize}px Arial`; while (ctx.measureText(result.headline).width > 1080 && headlineSize > 34) { headlineSize -= 6; ctx.font = `800 ${headlineSize}px Arial` } ctx.fillText(result.headline, 56, 285)
    ctx.fillStyle = '#425b50'; ctx.font = '26px Arial'
    const words = result.detail.split(' ')
    let line = ''; let y = 340
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > 1080 && line) { ctx.fillText(line, 56, y); y += 36; line = word } else line = line ? `${line} ${word}` : word
    }
    if (line) { ctx.fillText(line, 56, y); y += 52 }
    ctx.font = '25px Arial'
    for (const row of result.workings) {
      ctx.fillStyle = '#142338'; ctx.font = '700 25px Arial'
      const value = row.value
      const valueWidth = ctx.measureText(value).width
      ctx.fillText(value, 1200 - 56 - valueWidth, y)
      // Truncate the label to the space left of the value: never overlap.
      ctx.fillStyle = '#647482'; ctx.font = '25px Arial'
      let label = row.label
      while (label.length > 4 && ctx.measureText(label).width > 1200 - 56 - valueWidth - 80) label = label.slice(0, -2)
      ctx.fillText(label === row.label ? label : `${label.trim()}…`, 56, y)
      y += 42
    }
    ctx.fillStyle = '#8b979c'; ctx.font = '22px Arial'
    const disclaimer = slug === 'zakat-calculator'
      ? 'Calculation aid only, not religious advice. Calculated free at tools.digitalivez.com'
      : slug === 'late-payment-fee-calculator'
        ? 'Estimate only, not legal advice. Calculated free at tools.digitalivez.com'
        : 'Calculated in your browser with Digitalivez Tools. Estimate only — check your own figures.'
    ctx.fillText(disclaimer, 56, canvas.height - 40)
    const link = document.createElement('a')
    link.download = `${slug}-result.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const downloadPdf = () => {
    // Helvetica in a hand-built PDF is Latin-1-ish: transliterate currency
    // symbols and maths signs instead of turning amounts into dashes.
    const escapePdf = (text: string) => text
      .replace(/€/g, 'EUR ').replace(/£/g, 'GBP ').replace(/₹/g, 'INR ')
      .replace(/د\.إ/g, 'AED ').replace(/ر\.س/g, 'SAR ').replace(/\u09F3/g, 'BDT ')
      .replace(/−/g, '-').replace(/×/g, 'x').replace(/÷/g, '/')
      .replace(/[·—–]/g, '-').replace(/[’‘]/g, "'").replace(/…/g, '...')
      .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, '-')
    const lines = [
      tool.name, '', `${result.headlineLabel}: ${result.headline}`, result.detail, '',
      ...result.workings.map(row => `${row.label}: ${row.value}`), '',
      `Formula: ${tool.formula}`, '',
      'Calculated free at tools.digitalivez.com. Estimate only - check your own figures.',
      ...(slug === 'zakat-calculator' ? ['Calculation aid only, not religious advice. Consult a qualified scholar.'] : []),
      ...(slug === 'late-payment-fee-calculator' ? ['Estimate only, not legal advice. Check your contract and local rules.'] : []),
    ]
    const wrap = (text: string) => {
      const out: string[] = []
      let current = ''
      for (const word of text.split(' ')) {
        if (`${current} ${word}`.length > 92 && current) { out.push(current); current = word } else current = current ? `${current} ${word}` : word
      }
      out.push(current)
      return out
    }
    const textLines = lines.flatMap(wrap).slice(0, 44)
    const content = [
      'BT /F1 20 Tf 56 786 Td', `(${escapePdf(textLines[0] || tool.name)}) Tj`, '/F1 11 Tf',
      ...textLines.slice(1).map(line => `0 -17 Td (${escapePdf(line)}) Tj`),
      'ET',
    ].join('\n')
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]
    let pdf = '%PDF-1.4\n'
    const offsets: number[] = []
    objects.forEach((object, index) => {
      offsets.push(pdf.length)
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    })
    const xref = pdf.length
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
    const blob = new Blob([pdf], { type: 'application/pdf' })
    const link = document.createElement('a')
    link.download = `${slug}-result.pdf`
    link.href = URL.createObjectURL(blob)
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 4000)
  }

  const downloadCsv = () => {
    const cell = (text: string) => `"${text.replace(/"/g, '""')}"`
    const rows = [
      [tool.name, ''],
      [result.headlineLabel, result.headline],
      ['Detail', result.detail],
      ...result.stats.map(stat => [stat.label, stat.value]),
      ...result.workings.map(row => [row.label, row.value]),
      ...result.alerts.map(alert => ['Note', alert]),
      ['Formula', tool.formula],
      ['Calculated free at', 'tools.digitalivez.com'],
    ]
    // BOM so Excel reads currency symbols (₹, ৳, Arabic) correctly.
    const blob = new Blob(['\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.download = `${slug}-result.csv`
    link.href = URL.createObjectURL(blob)
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 4000)
  }

  const tabs: { id: Tab; label: string; icon: typeof Calculator }[] = [
    { id: 'inputs', label: 'Inputs', icon: Calculator },
    { id: 'breakdown', label: 'Breakdown', icon: ClipboardList },
    { id: 'whatif', label: 'What-if', icon: TrendingUp },
    { id: 'export', label: 'Export', icon: Share2 },
  ]
  const tabIndex = Math.max(0, tabs.findIndex(item => item.id === tab))
  const goStep = (direction: number) => {
    setPanelOpen(true)
    setTab(tabs[Math.min(tabs.length - 1, Math.max(0, tabIndex + direction))].id)
  }
  const selectTab = (id: Tab) => {
    if (id === tab && panelOpen) { setPanelOpen(false); setPanelExpanded(false) }
    else { setTab(id); setPanelOpen(true) }
  }
  const openFullPreview = () => { setPreviewBackground('contrast'); setPreviewZoom(100); setFullPreviewOpen(true) }

  const visibleFields = fields.filter(field => {
    if (slug !== 'late-payment-fee-calculator') return true
    return feeType === 'fixed'
      ? field.key === 'balance' || field.key === 'fixedFee'
      : field.key !== 'fixedFee'
  })
  const maxBar = Math.max(1, ...result.bars.map(bar => bar.value))

  const resultCard = (full = false) => (
    <div className={`calc-result-card${full ? ' is-full' : ''}`}>
      <span className="calc-result-eyebrow">{tool.name}</span>
      <span className="calc-result-label">{result.headlineLabel}</span>
      <strong className="calc-result-value">{result.headline}</strong>
      {result.detail ? <p className="calc-result-detail">{result.detail}</p> : null}
      {result.bars.length ? (
        <div className="calc-bars" aria-hidden="true">
          {result.bars.map(bar => (
            <div className="calc-bar-row" key={bar.label}>
              <span>{bar.label}</span>
              <div className="calc-bar-track"><i className={`tone-${bar.tone}`} style={{ width: `${Math.max(2, (bar.value / maxBar) * 100)}%` }} /></div>
              <strong>{bar.display}</strong>
            </div>
          ))}
        </div>
      ) : null}
      {result.stats.length ? (
        <div className="calc-stat-grid">
          {result.stats.map(stat => (
            <div className="calc-stat" key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong></div>
          ))}
        </div>
      ) : null}
      {result.alerts.map(alert => <p className="calc-alert" role="status" key={alert}>{alert}</p>)}
      <p className="calc-result-formula">{tool.formula}</p>
      {slug === 'zakat-calculator' ? (
        <p className="calc-result-note">Calculation aid only, not religious advice. Zakat rules and personal circumstances vary — consult a qualified scholar about your own situation before paying.</p>
      ) : null}
      {slug === 'late-payment-fee-calculator' ? (
        <p className="calc-result-note">Estimate only, not legal advice. Check your contract and local rules before charging a late fee.</p>
      ) : null}
    </div>
  )

  const fieldInput = (field: FieldDef) => {
    const raw = values[field.key] ?? ''
    if (field.kind === 'time') {
      return (
        <div className="calc-field" key={field.key}>
          <label htmlFor={`calc-${slug}-${field.key}`}>{field.label}</label>
          <div className="calc-input-wrap calc-time-wrap">
            <input
              id={`calc-${slug}-${field.key}`}
              type="time" value={raw} aria-label={field.label}
              onChange={event => setValue(field.key, event.target.value)}
            />
          </div>
          {field.hint ? <small>{field.hint}</small> : null}
        </div>
      )
    }
    const numericValue = cleanNumber(raw)
    const sliderMax = field.sliderMax ?? Math.max(200, (Number.isFinite(numericValue) ? numericValue : 0) * 2)
    return (
      <div className="calc-field" key={field.key}>
        <label htmlFor={`calc-${slug}-${field.key}`}>{field.label}</label>
        <div className="calc-input-row">
          <button type="button" className="calc-stepper" aria-label={`Decrease ${field.label}`} onClick={() => stepValue(field, -1)}><Minus size={14} /></button>
          <div className="calc-input-wrap">
            {field.kind === 'money' ? <span className="calc-prefix">{selected.symbol}</span> : null}
            <input
              id={`calc-${slug}-${field.key}`}
              type="number" inputMode="decimal" min="0" step="any"
              placeholder={field.optional ? '0 (optional)' : '0'}
              value={raw} aria-label={field.label}
              onChange={event => setValue(field.key, event.target.value)}
            />
            {field.kind === 'percent' ? <span className="calc-suffix">%</span> : null}
            {field.kind === 'days' ? <span className="calc-suffix">days</span> : null}
            {field.kind === 'grams' ? <span className="calc-suffix">grams</span> : null}
            {field.kind === 'hours' ? <span className="calc-suffix">hrs</span> : null}
            {field.kind === 'weeks' ? <span className="calc-suffix">weeks</span> : null}
          </div>
          <button type="button" className="calc-stepper" aria-label={`Increase ${field.label}`} onClick={() => stepValue(field, 1)}><Plus size={14} /></button>
        </div>
        {(field.kind === 'percent' || field.kind === 'days' || field.sliderMax !== undefined) ? (
          <input
            className="calc-slider" type="range" min="0" max={sliderMax}
            step={field.step > 0 && field.step < 1 ? field.step : field.kind === 'percent' ? 0.5 : 1}
            value={Number.isFinite(numericValue) ? Math.min(sliderMax, Math.max(0, numericValue)) : 0}
            aria-label={`${field.label} slider`}
            onChange={event => setValue(field.key, event.target.value)}
          />
        ) : null}
        {field.hint ? <small>{field.hint}</small> : null}
      </div>
    )
  }

  let lastGroup = ''
  const inputsPanel = (
    <div className="calc-panel">
      <h3>Enter your numbers</h3>
      <p className="calc-panel-hint">Step 1: enter your numbers. Step 2: check the live result. Step 3: copy or download it from Export. Results update instantly; inputs autosave in this browser only.</p>
      {result.alerts.map(alert => <p className="calc-alert" role="status" key={alert}>{alert}</p>)}
      <label className="calc-field calc-currency">
        <span>Currency</span>
        <select value={currency} onChange={event => changeCurrency(event.target.value)} aria-label="Choose currency">
          {currencyOptions.map(item => <option key={item.code} value={item.code}>{item.code} · {item.label}</option>)}
        </select>
      </label>
      {slug === 'late-payment-fee-calculator' ? (
        <fieldset className="calc-options">
          <legend>Fee method</legend>
          <label className={feeType === 'interest' ? 'is-selected' : ''}>
            <input type="radio" name="calc-fee-type" checked={feeType === 'interest'} onChange={() => setFeeType('interest')} />
            <span><strong>Simple annual interest</strong><small>Balance × rate × days ÷ 365</small></span>
          </label>
          <label className={feeType === 'fixed' ? 'is-selected' : ''}>
            <input type="radio" name="calc-fee-type" checked={feeType === 'fixed'} onChange={() => setFeeType('fixed')} />
            <span><strong>Fixed fee</strong><small>A flat amount you choose</small></span>
          </label>
        </fieldset>
      ) : null}
      {slug === 'zakat-calculator' ? (
        <fieldset className="calc-options">
          <legend>Nisab basis — choose one</legend>
          <label className={nisabMetal === 'gold' ? 'is-selected' : ''}>
            <input type="radio" name="calc-nisab" checked={nisabMetal === 'gold'} onChange={() => setNisabMetal('gold')} />
            <span><strong>Gold nisab</strong><small>{NISAB_GRAMS.gold} grams of gold</small></span>
          </label>
          <label className={nisabMetal === 'silver' ? 'is-selected' : ''}>
            <input type="radio" name="calc-nisab" checked={nisabMetal === 'silver'} onChange={() => setNisabMetal('silver')} />
            <span><strong>Silver nisab</strong><small>{NISAB_GRAMS.silver} grams of silver</small></span>
          </label>
          <p className="calc-panel-hint">The nisab threshold is the grams above multiplied by the price per gram you enter for that metal below.</p>
        </fieldset>
      ) : null}
      {slug === 'zakat-calculator' ? (
        <div className="calc-metal-live" role="status">
          {metalStatus === 'loading' ? <span>Checking today&apos;s live gold price…</span> : null}
          {metalPrice && metalPrice.currency === currency ? (
            <span>
              <strong>Live gold price:</strong> {fmt(metalPrice.goldPerGram)} per gram
              {currency === 'PKR' ? <> (≈ {fmt(metalPrice.goldPerGram * TOLA_GRAMS)} per tola)</> : null}
              {metalPrice.silverPerGram ? <> · silver {fmt(metalPrice.silverPerGram)} per gram</> : null}
              {' '}— international spot price in {currency}, {metalPrice.stale ? 'last known ' : ''}as of{' '}
              {new Date(metalPrice.asOf).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, via{' '}
              <a href={metalPrice.source === 'XAUS' ? 'https://xaus.com/api/' : 'https://goldprice.earth/api'} target="_blank" rel="noopener noreferrer">{metalPrice.source}</a>.
              {metalAuto
                ? ' It is filled in for you below — edit it to your local jeweller rate if that differs.'
                : ' You edited the price, so your number is being used and will not be overwritten.'}
            </span>
          ) : null}
          {metalStatus === 'error' && !metalPrice ? (
            <span>Live gold price could not be checked right now — please enter today&apos;s price per gram manually below.</span>
          ) : null}
          {metalStatus === 'error' && metalPrice ? (
            <span> The live price could not be refreshed just now, so the price above may be out of date — check it against your local rate.</span>
          ) : null}
          <div className="calc-metal-actions">
            {!metalAuto ? (
              <button type="button" className="calc-apply-btn" onClick={() => { setMetalAuto(true); setMetalRefresh(count => count + 1) }}>Use live price</button>
            ) : (
              <button type="button" className="calc-apply-btn" onClick={() => setMetalRefresh(count => count + 1)}>Refresh live price</button>
            )}
          </div>
        </div>
      ) : null}
      <div className="calc-presets" aria-label="Examples and presets">
        {PRESETS[slug].map(preset => (
          <button type="button" key={preset.label} onClick={() => applyPreset(preset)}>{preset.label}</button>
        ))}
      </div>
      {visibleFields.map(field => {
        const group = field.group && field.group !== lastGroup ? field.group : ''
        lastGroup = field.group ?? lastGroup
        return (
          <div key={field.key}>
            {group ? <div className="calc-group-title">{group}</div> : null}
            {fieldInput(field)}
          </div>
        )
      })}
      {slug === 'late-payment-fee-calculator' && feeType === 'interest' ? (
        <div className="calc-dates">
          <div className="calc-group-title">Or count days from dates</div>
          <label className="calc-field"><span>Due date</span>
            <input type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} aria-label="Due date" />
          </label>
          <label className="calc-field"><span>Paid / today</span>
            <input type="date" value={paidDate} onChange={event => setPaidDate(event.target.value)} aria-label="Paid date" />
          </label>
          <button
            type="button" className="calc-secondary-btn"
            disabled={!dueDate || !paidDate}
            onClick={() => {
              const diff = Math.round((new Date(`${paidDate}T00:00:00`).getTime() - new Date(`${dueDate}T00:00:00`).getTime()) / 86400000)
              if (diff < 0) { setNotice('Paid date is before the due date, so no days are overdue.'); setValue('days', '0') }
              else { setValue('days', String(diff)); setNotice(`Days overdue set to ${diff}.`) }
            }}
          >Use these dates</button>
        </div>
      ) : null}
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
      <button type="button" className="calc-reset-btn" onClick={reset}><RotateCcw size={14} /> Reset to defaults</button>
      <p className="calc-privacy">Calculated in your browser. Your inputs are not sent to a calculator service{slug === 'zakat-calculator' ? ' or stored by Digitalivez' : ''}.</p>
    </div>
  )

  const breakdownPanel = (
    <div className="calc-panel">
      <h3>Breakdown &amp; workings</h3>
      <div className="calc-workings">
        {result.workings.length ? result.workings.map(row => (
          <div className="calc-working-row" key={row.label}><span>{row.label}</span><strong>{row.value}</strong></div>
        )) : <p className="calc-panel-hint">Enter valid values in Inputs and the full workings will appear here.</p>}
      </div>
      <div className="calc-group-title">Formula</div>
      <p className="calc-formula">{tool.formula}</p>
      <div className="calc-group-title">Worked example</div>
      <p className="calc-panel-text">{tool.example}</p>
      <button type="button" className="calc-secondary-btn" onClick={() => void copyText('breakdown', breakdownText())}>
        {copied === 'breakdown' ? <Check size={15} /> : <Copy size={15} />} {copied === 'breakdown' ? 'Copied' : 'Copy breakdown'}
      </button>
      <div className="calc-group-title">Related tools</div>
      <div className="calc-related">
        {RELATED[slug].map(item => (
          <Link key={item.route} href={item.route}>{item.name}<ChevronRight size={14} /></Link>
        ))}
      </div>
    </div>
  )

  const whatIfPanel = (
    <div className="calc-panel">
      <h3>What-if</h3>
      <p className="calc-panel-hint">{result.whatIfTitle} Tap Apply to load a row into the calculator (undo brings you back).</p>
      <div className="calc-table-wrap">
        <table className="calc-table">
          <thead>
            <tr><th>Scenario</th>{result.whatIfColumns.map(column => <th key={column}>{column}</th>)}<th><span className="calc-sr-only">Apply</span></th></tr>
          </thead>
          <tbody>
            {result.whatIfRows.map(row => (
              <tr key={row.label} className={row.current ? 'is-current' : ''}>
                <td>{row.label}{row.current ? ' ●' : ''}</td>
                {row.cells.map((cell, index) => <td key={index}>{cell}</td>)}
                <td>{row.apply ? (
                  <button type="button" className="calc-apply-btn" onClick={() => { setValues(previous => ({ ...previous, ...row.apply })); if (row.applyFeeType) setFeeType(row.applyFeeType); setNotice(`Applied: ${row.label}`) }}>Apply</button>
                ) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
    </div>
  )

  const exportPanel = (
    <div className="calc-panel">
      <h3>Copy, share &amp; download</h3>
      <p className="calc-panel-hint">Take the result card with you — no sign-up, nothing uploaded.{result.valid ? '' : ' Downloads unlock once the result is complete — check the note on the result card.'}</p>
      <div className="calc-export-grid">
        <button type="button" onClick={() => void copyText('result', result.summary)}>
          {copied === 'result' ? <Check size={16} /> : <Copy size={16} />} {copied === 'result' ? 'Copied' : 'Copy result'}
        </button>
        <button type="button" onClick={() => void copyText('breakdown', breakdownText())}>
          {copied === 'breakdown' ? <Check size={16} /> : <ClipboardList size={16} />} {copied === 'breakdown' ? 'Copied' : 'Copy breakdown'}
        </button>
        <button type="button" onClick={() => void share()}><Share2 size={16} /> Share</button>
        <button type="button" disabled={!result.valid} onClick={downloadPng}><Download size={16} /> PNG card</button>
        <button type="button" disabled={!result.valid} onClick={downloadPdf}><Download size={16} /> PDF card</button>
        <button type="button" disabled={!result.valid} onClick={downloadCsv}><Download size={16} /> CSV sheet</button>
        <button type="button" disabled={!result.valid} onClick={() => window.print()}><Printer size={16} /> Print</button>
      </div>
      <button type="button" className="calc-secondary-btn" onClick={openFullPreview}><Expand size={15} /> Full preview</button>
      <div className="calc-group-title">Saved inputs</div>
      <p className="calc-panel-text">Inputs autosave in this browser so you can come back to them. They never leave your device.</p>
      <button
        type="button" className="calc-reset-btn"
        onClick={() => { try { window.localStorage.removeItem(storageKey) } catch { /* ignore */ } reset(); setNotice('Saved inputs cleared and defaults restored.') }}
      >Clear saved inputs</button>
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
      <div className="calc-group-title">Related tools</div>
      <div className="calc-related">
        {RELATED[slug].map(item => (
          <Link key={item.route} href={item.route}>{item.name}<ChevronRight size={14} /></Link>
        ))}
      </div>
    </div>
  )

  return (
    <section
      className={`calc-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelOpen && panelExpanded ? ' is-panel-expanded' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}`}
      aria-label={`${tool.name} studio`}
    >
      <div className="calc-studio-header">
        <div className="calc-studio-title">
          <h2>{tool.name}</h2>
          <p>Free · instant · browser-based · autosaves</p>
        </div>
        <div className="calc-header-actions">
          <button type="button" className="doc-app-toggle" onClick={() => setAppOpen(value => !value)} aria-pressed={appOpen}>
            {appOpen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {appOpen ? 'Close app' : 'App view'}
          </button>
          <button type="button" className="studio-history-btn" aria-label="Undo" title="Undo" disabled={!past.length && !historyPending} onClick={undo}><Undo2 size={15} /></button>
          <button type="button" className="studio-history-btn" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><Redo2 size={15} /></button>
          <button type="button" className="calc-full-preview-btn" onClick={openFullPreview} aria-label={`Open full-screen ${tool.name} result preview`} title="Full preview"><Expand size={16} /></button>
          <button type="button" className="calc-header-reset" onClick={reset}><RotateCcw size={15} /> <span>Reset</span></button>
          <button type="button" className="calc-header-copy" onClick={() => void copyText('result', result.summary)}>
            {copied === 'result' ? <Check size={15} /> : <Copy size={15} />} {copied === 'result' ? 'Copied' : 'Copy result'}
          </button>
        </div>
      </div>

      <div className="calc-workspace">
        <nav className="calc-rail" aria-label={`${tool.name} sections`}>
          {tabs.map(item => {
            const Icon = item.icon
            return (
              <button
                type="button" key={item.id}
                className={panelOpen && tab === item.id ? 'is-active' : ''}
                aria-pressed={panelOpen && tab === item.id}
                aria-expanded={panelOpen && tab === item.id}
                onClick={() => selectTab(item.id)}
              ><Icon size={17} /><span>{item.label}</span></button>
            )
          })}
        </nav>

        <aside className="calc-preview-panel" aria-live="polite">
          <div className="calc-preview-head">
            <span className="eyebrow">LIVE RESULT</span>
            <button
              type="button" className="calc-preview-toggle"
              aria-expanded={!previewCollapsed}
              onClick={() => {
                const next = !previewCollapsed
                setPreviewCollapsed(next)
                // Hiding the preview gives the controls the room; make
                // sure a control window is open to use it.
                if (next && !panelOpen) setPanelOpen(true)
              }}
            >{previewCollapsed ? <Eye size={14} /> : <EyeOff size={14} />} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>
          </div>
          {resultCard()}
          <p className="calc-preview-hint">
            {appOpen && !panelOpen ? 'Tap Inputs below to enter your numbers.' : 'Change any input — the result updates instantly.'}
          </p>
        </aside>

        <div className="calc-controls">
          <div className="studio-panel-head">
            <span>{tabs[tabIndex].label}</span>
            <div>
              <button type="button" className="studio-panel-btn" aria-expanded={panelExpanded} onClick={() => setPanelExpanded(value => !value)}>
                {panelExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {panelExpanded ? 'Collapse' : 'Expand'}
              </button>
              <button type="button" className="studio-panel-btn" aria-label="Close panel" onClick={() => { setPanelOpen(false); setPanelExpanded(false) }}><X size={15} /></button>
            </div>
          </div>
          {tab === 'inputs' ? inputsPanel : null}
          {tab === 'breakdown' ? breakdownPanel : null}
          {tab === 'whatif' ? whatIfPanel : null}
          {tab === 'export' ? exportPanel : null}
        </div>
      </div>

      <div className="studio-app-step-nav">
        <button type="button" disabled={tabIndex <= 0} onClick={() => goStep(-1)}><ChevronLeft size={15} /> Back</button>
        <span>{tabs[tabIndex].label} · {tabIndex + 1}/{tabs.length}</span>
        <button type="button" disabled={tabIndex >= tabs.length - 1} onClick={() => goStep(1)}>Next <ChevronRight size={15} /></button>
      </div>

      {fullPreviewOpen ? (
        <div className={`stamp-full-preview preview-${previewBackground} calc-full-preview`} role="dialog" aria-modal="true" aria-label={`Full-screen ${tool.name} result preview`}>
          <div className="stamp-full-toolbar">
            <label>Preview background
              <select aria-label="Preview background" value={previewBackground} onChange={event => setPreviewBackground(event.target.value as typeof previewBackground)}>
                <option value="checkerboard">Transparency checkerboard</option>
                <option value="white">White paper</option>
                <option value="contrast">Neutral contrast</option>
              </select>
            </label>
            <div>
              <button type="button" className="studio-secondary" onClick={() => setPreviewZoom(100)}>Fit to window</button>
              <button type="button" className="studio-secondary" aria-label="Zoom out" onClick={() => setPreviewZoom(value => Math.max(50, value - 10))}><Minus /></button>
              <span>{previewZoom}%</span>
              <button type="button" className="studio-secondary" aria-label="Zoom in" onClick={() => setPreviewZoom(value => Math.min(180, value + 10))}><Plus /></button>
              <button type="button" className="studio-secondary" onClick={() => setPreviewZoom(100)}>Reset zoom</button>
              <button type="button" className="studio-icon-button" aria-label="Close full preview" autoFocus onClick={() => setFullPreviewOpen(false)}><X /></button>
            </div>
          </div>
          <div className="stamp-full-art calc-full-art" style={{ transform: `scale(${previewZoom / 100})` }}>
            {resultCard(true)}
          </div>
          <p>Press Escape to return to the editor</p>
        </div>
      ) : null}
    </section>
  )
}
