/**
 * Pure generators for the Website & SEO Tools + UTM studio (2026-12-27).
 * No DOM, no network: every output is built only from values the user
 * entered, in their browser. Kept separate from the studio component so
 * the output rules can be QA-tested directly.
 */

export type SeoSlug =
  | 'schema-markup-generator'
  | 'robots-txt-generator'
  | 'sitemap-xml-generator'
  | 'llms-txt-generator'
  | 'utm-builder'

export type SeoCheck = { level: 'ok' | 'warn' | 'error'; text: string }
export type SeoStat = { label: string; value: string }
export type SeoVariant = { label: string; text: string; filename?: string }

export type SeoOutput = {
  text: string
  filename: string
  mime: string
  headline: string
  detail: string
  stats: SeoStat[]
  checks: SeoCheck[]
  rows: SeoStat[]
  variants: SeoVariant[]
  summary: string
  ready: boolean
}

export const validUrl = (value: string): boolean => {
  try {
    const parsed = new URL(value.trim())
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.hostname) && !parsed.username && !parsed.password
  } catch { return false }
}

export const escapeXml = (value: string): string =>
  value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char] as string)

export const markdownText = (value: string): string =>
  value.replace(/[\[\]\\]/g, '\\$&').replace(/[\r\n]+/g, ' ').trim()

export const slugify = (value: string): string =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export const isValidDateOnly = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return false
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() === Number(match[2]) - 1 && date.getUTCDate() === Number(match[3])
}

const csvCell = (value: string): string => `"${value.replace(/"/g, '""')}"`
const markdownLinkUrl = (value: string): string => value.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')
const escapeHtmlText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const formatUtmValue = (value: string, lowercase: boolean, hyphens: boolean): string => {
  let formatted = value.trim()
  if (lowercase) formatted = formatted.toLowerCase()
  if (hyphens) formatted = formatted.replace(/\s+/g, '-')
  return formatted
}

const lines = (value: string | undefined): string[] =>
  (value ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)

const splitPipe = (line: string): string[] => line.split('|').map(part => part.trim())

export const parseCsvFirstColumn = (text: string): string[] => {
  const rows: string[] = []
  let firstCell = ''
  let cellIndex = 0
  let quoted = false
  for (let index = 0; index <= text.length; index += 1) {
    const character = text[index] ?? '\n'
    if (character === '"' && quoted && text[index + 1] === '"') { if (cellIndex === 0) firstCell += '"'; index += 1 }
    else if (character === '"') quoted = !quoted
    else if (character === ',' && !quoted) cellIndex += 1
    else if ((character === '\n' || character === '\r') && !quoted) {
      if (firstCell.trim()) rows.push(firstCell.trim())
      firstCell = ''; cellIndex = 0
      if (character === '\r' && text[index + 1] === '\n') index += 1
    } else if (cellIndex === 0) firstCell += character
  }
  return rows.filter((value, index) => !(index === 0 && /^(url|loc|link)$/i.test(value)))
}

/* ------------------------------------------------------------------ */
/* robots.txt rule evaluation (common wildcards + Allow precedence)    */
/* ------------------------------------------------------------------ */

const escapeRegex = (value: string): string =>
  [...value].map(character => character === '\\' || '^$+?.()[]{}|'.includes(character) ? '\\' + character : character).join('')

export type RobotsVerdict = { denied: boolean | null; rule: string }

export function evaluateRobots(text: string, path: string, userAgent: string): RobotsVerdict {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[] }[] = []
  let group = { agents: [] as string[], rules: [] as { allow: boolean; pattern: string }[] }
  const saveGroup = () => { if (group.agents.length) groups.push(group); group = { agents: [], rules: [] } }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim()
    if (!line) { if (group.rules.length) saveGroup(); continue }
    const [rawName, ...rest] = line.split(':')
    const name = rawName.trim().toLowerCase()
    const value = rest.join(':').trim()
    if (name === 'user-agent' && value) { if (group.rules.length) saveGroup(); group.agents.push(value.toLowerCase()) }
    else if ((name === 'allow' || name === 'disallow') && value) group.rules.push({ allow: name === 'allow', pattern: value })
  }
  saveGroup()
  const normalizedAgent = userAgent.toLowerCase()
  const specific = groups.filter(item => item.agents.some(agent => agent !== '*' && normalizedAgent === agent))
  const applicable = specific.length ? specific : groups.filter(item => item.agents.includes('*'))
  const matches = applicable.flatMap(item => item.rules).filter(rule => {
    const anchored = rule.pattern.endsWith('$')
    const rawPattern = rule.pattern.slice(0, anchored ? -1 : undefined)
    const pattern = rawPattern.split('*').map(escapeRegex).join('.*')
    try { return new RegExp(`^${pattern}${anchored ? '$' : ''}`).test(path) } catch { return false }
  }).sort((a, b) =>
    b.pattern.replace(/[\\*$]/g, '').length - a.pattern.replace(/[\\*$]/g, '').length
    || Number(b.allow) - Number(a.allow))
  if (!matches.length) return { denied: null, rule: '' }
  return { denied: !matches[0].allow, rule: `${matches[0].allow ? 'Allow' : 'Disallow'}: ${matches[0].pattern}` }
}

/* ------------------------------------------------------------------ */
/* Defaults (existing tool defaults preserved)                         */
/* ------------------------------------------------------------------ */

export const SEO_DEFAULTS: Record<SeoSlug, Record<string, string>> = {
  'schema-markup-generator': {
    type: 'Organization', name: '', url: '', description: '', image: '', logo: '',
    author: '', publisher: '', datePublished: '', dateModified: '', brand: '',
    price: '', currency: 'USD', availability: 'https://schema.org/InStock', sku: '',
    telephone: '', email: '', street: '', city: '', region: '', postal: '', country: '',
    lat: '', lng: '', priceRange: '', openingHours: '', serviceType: '', provider: '',
    areaServed: '', jobTitle: '', worksFor: '', sameAs: '', faq: '', breadcrumbs: '',
    eventStart: '', eventEnd: '', eventLocation: '', steps: '', employmentType: 'FULL_TIME',
    validThrough: '', salary: '', salaryCurrency: 'USD', uploadDate: '', duration: '',
    contentUrl: '', ratingValue: '', reviewCount: '', searchTarget: '',
  },
  'robots-txt-generator': {
    rules: 'User-agent: *\nDisallow: /admin/', sitemaps: '',
    testAgent: 'Googlebot', testPaths: '/admin/settings\n/',
  },
  'sitemap-xml-generator': {
    urls: '', baseUrl: '', lastmod: '', priority: '0.8', changefreq: 'weekly',
    includePriority: '1', includeChangefreq: '', sortUrls: '', stripTracking: '1', forceHttps: '',
  },
  'llms-txt-generator': {
    name: '', url: '', description: '', purpose: '', pages: '', resources: '',
    optional: '', custom: '', edited: '', useEdited: '',
  },
  'utm-builder': {
    url: '', source: '', medium: '', campaign: '', term: '', content: '', id: '',
    sourcePlatform: '', creativeFormat: '', marketingTactic: '',
    lowercase: '1', hyphens: '1', bulkUrls: '',
  },
}

export const SCHEMA_TYPES = [
  'Organization', 'LocalBusiness', 'Person', 'WebSite', 'WebPage', 'Article',
  'BlogPosting', 'Product', 'Service', 'Event', 'FAQPage', 'BreadcrumbList',
  'HowTo', 'JobPosting', 'VideoObject',
] as const

const check = (level: SeoCheck['level'], text: string): SeoCheck => ({ level, text })

/* ------------------------------------------------------------------ */
/* Schema markup                                                       */
/* ------------------------------------------------------------------ */

function buildSchema(v: Record<string, string>): SeoOutput {
  const type = (SCHEMA_TYPES as readonly string[]).includes(v.type) ? v.type : 'Organization'
  const checks: SeoCheck[] = []
  const schema: Record<string, unknown> = { '@context': 'https://schema.org', '@type': type }
  const name = (v.name ?? '').trim()
  const url = (v.url ?? '').trim()
  const isArticle = type === 'Article' || type === 'BlogPosting'

  if (type === 'FAQPage') {
    const items = lines(v.faq).map(splitPipe).filter(parts => parts.length >= 2 && parts[0] && parts.slice(1).join(' | ').trim())
    const bad = lines(v.faq).length - items.length
    schema.mainEntity = items.map(([question, ...answer]) => ({
      '@type': 'Question', name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer.join(' | ').trim() },
    }))
    if (!items.length) checks.push(check('error', 'Add at least one question and answer: Question | Answer on each line.'))
    if (bad > 0) checks.push(check('warn', `${bad} FAQ line${bad === 1 ? '' : 's'} skipped — each line needs Question | Answer.`))
    checks.push(check('warn', 'Only mark up FAQs that are visible on the page, with the same wording.'))
  } else if (type === 'BreadcrumbList') {
    const items = lines(v.breadcrumbs).map(splitPipe).filter(parts => parts.length >= 2 && parts[0] && validUrl(parts[1]))
    const bad = lines(v.breadcrumbs).length - items.length
    schema.itemListElement = items.map(([label, item], index) => ({
      '@type': 'ListItem', position: index + 1, name: label, item,
    }))
    if (!items.length) checks.push(check('error', 'Add at least one breadcrumb: Label | https://… on each line.'))
    if (bad > 0) checks.push(check('warn', `${bad} breadcrumb line${bad === 1 ? '' : 's'} skipped — each needs a label and a valid absolute URL.`))
  } else if (type === 'HowTo') {
    if (name) schema.name = name
    if ((v.description ?? '').trim()) schema.description = v.description.trim()
    if (url) schema.url = url
    const steps = lines(v.steps).map(splitPipe).filter(parts => parts[0])
    schema.step = steps.map((parts, index) => ({
      '@type': 'HowToStep', position: index + 1, name: parts[0],
      ...(parts[1] ? { text: parts.slice(1).join(' | ').trim() } : { text: parts[0] }),
    }))
    if (!name) checks.push(check('error', 'Add the how-to title (name) before using this markup.'))
    if (!steps.length) checks.push(check('error', 'Add at least one step: Step title | Step detail on each line.'))
  } else {
    if (name) schema[isArticle ? 'headline' : 'name'] = name
    if (url) schema.url = url
    if ((v.description ?? '').trim()) schema.description = v.description.trim()
    if ((v.image ?? '').trim()) schema.image = v.image.trim()
    if ((v.logo ?? '').trim() && ['Organization', 'LocalBusiness', 'WebSite'].includes(type)) schema.logo = v.logo.trim()
    const sameAs = lines(v.sameAs).filter(validUrl)
    if (sameAs.length && ['Organization', 'LocalBusiness', 'Person', 'WebSite'].includes(type)) schema.sameAs = sameAs
    if (['Organization', 'LocalBusiness', 'Person', 'WebSite'].includes(type) && lines(v.sameAs).length > sameAs.length) checks.push(check('warn', 'Some sameAs lines were skipped — each must be a valid profile URL.'))
    if (isArticle) {
      if ((v.author ?? '').trim()) schema.author = { '@type': 'Person', name: v.author.trim() }
      if ((v.publisher ?? '').trim()) schema.publisher = { '@type': 'Organization', name: v.publisher.trim() }
      if (v.datePublished && isValidDateOnly(v.datePublished)) schema.datePublished = v.datePublished
      else if (v.datePublished) checks.push(check('error', 'Publication date must be a real calendar date (YYYY-MM-DD).'))
      if (v.dateModified && isValidDateOnly(v.dateModified)) schema.dateModified = v.dateModified
      else if (v.dateModified) checks.push(check('error', 'Modified date must be a real calendar date (YYYY-MM-DD).'))
      if (!name) checks.push(check('error', 'Add an accurate article headline before using this markup.'))
      if (!v.datePublished) checks.push(check('warn', 'Add the publication date — articles are expected to carry datePublished.'))
      if (v.datePublished && v.dateModified && v.dateModified < v.datePublished) {
        checks.push(check('error', 'Modified date is before the publication date — fix the dates.'))
      }
    }
    if (type === 'WebSite' && (v.searchTarget ?? '').trim()) {
      const target = v.searchTarget.trim()
      if (target.includes('{search_term_string}')) {
        schema.potentialAction = {
          '@type': 'SearchAction',
          target: { '@type': 'EntryPoint', urlTemplate: target },
          'query-input': 'required name=search_term_string',
        }
      } else {
        checks.push(check('error', 'Search URL template must contain {search_term_string}, e.g. https://example.com/search?q={search_term_string}.'))
      }
    }
    if (type === 'Product') {
      if ((v.brand ?? '').trim()) schema.brand = { '@type': 'Brand', name: v.brand.trim() }
      if ((v.sku ?? '').trim()) schema.sku = v.sku.trim()
      const price = Number(v.price)
      const currencyValid = /^[A-Za-z]{3}$/.test((v.currency ?? '').trim())
      const availabilityValid = /^https:\/\/schema\.org\/(InStock|OutOfStock|PreOrder|BackOrder|Discontinued|SoldOut|LimitedAvailability|OnlineOnly|InStoreOnly)$/.test(v.availability || '')
      if ((v.price ?? '').trim() && Number.isFinite(price) && price >= 0 && currencyValid) {
        schema.offers = {
          '@type': 'Offer', price, priceCurrency: (v.currency || 'USD').trim().toUpperCase(),
          ...(availabilityValid ? { availability: v.availability } : {}),
          ...(url ? { url } : {}),
        }
        if (!availabilityValid) checks.push(check('warn', 'Availability was not a schema.org value and was left out.'))
      }
      if (!name || !(v.image ?? '').trim() || !(v.price ?? '').trim() || !Number.isFinite(price) || price < 0 || !/^[A-Za-z]{3}$/.test(v.currency ?? '')) {
        checks.push(check('error', 'Product markup needs an accurate name, image URL, non-negative price and a 3-letter currency code.'))
      }
    }
    if (type === 'LocalBusiness' || type === 'Organization') {
      if ((v.telephone ?? '').trim()) schema.telephone = v.telephone.trim()
      if ((v.email ?? '').trim()) schema.email = v.email.trim()
      const address: Record<string, string> = {}
      if ((v.street ?? '').trim()) address.streetAddress = v.street.trim()
      if ((v.city ?? '').trim()) address.addressLocality = v.city.trim()
      if ((v.region ?? '').trim()) address.addressRegion = v.region.trim()
      if ((v.postal ?? '').trim()) address.postalCode = v.postal.trim()
      if ((v.country ?? '').trim()) address.addressCountry = v.country.trim()
      if (Object.keys(address).length) schema.address = { '@type': 'PostalAddress', ...address }
      if (type === 'LocalBusiness' && !name) checks.push(check('error', 'Add the actual business name before using this markup.'))
      if (type === 'Organization' && !name) checks.push(check('error', 'Add the organization name before using this markup.'))
      if (type === 'LocalBusiness' && !Object.keys(address).length && !(v.telephone ?? '').trim()) {
        checks.push(check('warn', 'Add an address or telephone so the business can be identified.'))
      }
    }
    if (type === 'LocalBusiness') {
      const lat = Number(v.lat); const lng = Number(v.lng)
      if (Boolean((v.lat ?? '').trim()) !== Boolean((v.lng ?? '').trim())) {
        checks.push(check('error', 'Latitude and longitude must be entered together — one on its own was left out.'))
      }
      if ((v.lat ?? '').trim() && (v.lng ?? '').trim()) {
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          schema.geo = { '@type': 'GeoCoordinates', latitude: lat, longitude: lng }
        } else checks.push(check('error', 'Latitude must be −90 to 90 and longitude −180 to 180.'))
      }
      if ((v.priceRange ?? '').trim()) schema.priceRange = v.priceRange.trim()
      const hours = lines(v.openingHours)
      if (hours.length) schema.openingHours = hours
      if (hours.some(item => !/^(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?(,(Mo|Tu|We|Th|Fr|Sa|Su)(-(Mo|Tu|We|Th|Fr|Sa|Su))?)*\s+\d{2}:\d{2}-\d{2}:\d{2}$/.test(item))) {
        checks.push(check('warn', 'Opening hours should look like Mo-Fr 08:00-18:00 (one range per line).'))
      }
    }
    if ((type === 'WebSite' || type === 'WebPage') && !name) {
      checks.push(check('error', `Add the ${type === 'WebSite' ? 'website' : 'page'} name before using this markup.`))
    }
    if (type === 'Service') {
      if ((v.serviceType ?? '').trim()) schema.serviceType = v.serviceType.trim()
      if ((v.provider ?? '').trim()) schema.provider = { '@type': 'Organization', name: v.provider.trim() }
      if ((v.areaServed ?? '').trim()) schema.areaServed = v.areaServed.trim()
      if (!name) checks.push(check('error', 'Add the service name before using this markup.'))
    }
    if (type === 'Person') {
      if ((v.jobTitle ?? '').trim()) schema.jobTitle = v.jobTitle.trim()
      if ((v.worksFor ?? '').trim()) schema.worksFor = { '@type': 'Organization', name: v.worksFor.trim() }
      if ((v.telephone ?? '').trim()) schema.telephone = v.telephone.trim()
      if ((v.email ?? '').trim()) schema.email = v.email.trim()
      if (!name) checks.push(check('error', 'Add the person’s name before using this markup.'))
    }
    if (type === 'Event') {
      if (v.eventStart && !Number.isNaN(Date.parse(v.eventStart))) schema.startDate = v.eventStart
      else if (v.eventStart) checks.push(check('error', 'Event start must be a real date/time.'))
      if (v.eventEnd && !Number.isNaN(Date.parse(v.eventEnd))) schema.endDate = v.eventEnd
      else if (v.eventEnd) checks.push(check('error', 'Event end must be a real date/time.'))
      if ((v.eventLocation ?? '').trim()) schema.location = { '@type': 'Place', name: v.eventLocation.trim() }
      if (!name) checks.push(check('error', 'Add the event name before using this markup.'))
      if (!v.eventStart) checks.push(check('error', 'Add the event start date/time.'))
      if (v.eventStart && v.eventEnd && v.eventEnd < v.eventStart) checks.push(check('error', 'Event end is before its start — fix the dates.'))
      if (!(v.eventLocation ?? '').trim()) checks.push(check('warn', 'Add a location (or describe it as an online event) so the event is complete.'))
    }
    if (type === 'JobPosting') {
      if ((v.provider ?? '').trim()) schema.hiringOrganization = { '@type': 'Organization', name: v.provider.trim() }
      if ((v.eventLocation ?? '').trim()) {
        schema.jobLocation = { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: v.eventLocation.trim() } }
      }
      if (v.datePublished && isValidDateOnly(v.datePublished)) schema.datePosted = v.datePublished
      else if (v.datePublished) checks.push(check('error', 'Date posted must be a real calendar date (YYYY-MM-DD).'))
      if (v.validThrough && isValidDateOnly(v.validThrough)) schema.validThrough = v.validThrough
      else if (v.validThrough) checks.push(check('error', 'Valid-through must be a real calendar date (YYYY-MM-DD).'))
      if (['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'TEMPORARY', 'INTERN', 'VOLUNTEER', 'PER_DIEM', 'OTHER'].includes((v.employmentType ?? '').trim())) schema.employmentType = v.employmentType.trim()
      else if ((v.employmentType ?? '').trim()) checks.push(check('warn', 'Employment type was not a schema.org value (REMOTE is a location type, not an employment type) and was left out.'))
      const salary = Number(v.salary)
      if ((v.salary ?? '').trim() && Number.isFinite(salary) && salary > 0 && /^[A-Za-z]{3}$/.test((v.salaryCurrency ?? '').trim())) {
        schema.baseSalary = {
          '@type': 'MonetaryAmount', currency: (v.salaryCurrency || 'USD').trim().toUpperCase(),
          value: { '@type': 'QuantitativeValue', value: salary, unitText: 'MONTH' },
        }
      }
      if (!name) checks.push(check('error', 'Add the job title (name) before using this markup.'))
      if (!(v.description ?? '').trim()) checks.push(check('error', 'Job postings need a full description.'))
      if (!v.datePublished) checks.push(check('warn', 'Add the date posted.'))
      if ((v.salary ?? '').trim() && !/^[A-Za-z]{3}$/.test((v.salaryCurrency ?? '').trim())) checks.push(check('error', 'Salary currency must be a 3-letter code such as PKR or USD.'))
    }
    if (type === 'VideoObject') {
      if (v.uploadDate && isValidDateOnly(v.uploadDate)) schema.uploadDate = v.uploadDate
      else if (v.uploadDate) checks.push(check('error', 'Upload date must be a real calendar date (YYYY-MM-DD).'))
      if ((v.duration ?? '').trim()) schema.duration = v.duration.trim()
      if ((v.contentUrl ?? '').trim()) schema.contentUrl = v.contentUrl.trim()
      if (!name) checks.push(check('error', 'Add the video name before using this markup.'))
      if (!(v.description ?? '').trim()) checks.push(check('error', 'Videos need a description.'))
      if (!(v.image ?? '').trim()) checks.push(check('error', 'Add a thumbnail image URL.'))
      if (!v.uploadDate) checks.push(check('warn', 'Add the upload date.'))
      if ((v.duration ?? '').trim() && !/^PT(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?$/.test(v.duration.trim())) {
        checks.push(check('warn', 'Duration should be ISO 8601, e.g. PT5M30S for 5 minutes 30 seconds.'))
      }
    }
    const rating = Number(v.ratingValue); const reviews = Number(v.reviewCount)
    if ((v.ratingValue ?? '').trim() || (v.reviewCount ?? '').trim()) {
      if (Number.isFinite(rating) && rating > 0 && rating <= 5 && Number.isInteger(reviews) && reviews > 0) {
        schema.aggregateRating = { '@type': 'AggregateRating', ratingValue: rating, reviewCount: reviews }
        checks.push(check('warn', 'Only publish ratings from genuine, visible reviews on the page.'))
      } else {
        checks.push(check('error', 'Rating needs a value above 0 up to 5 and a whole review count above 0 — or clear both.'))
      }
    }
  }
  if (url && !validUrl(url)) checks.push(check('error', 'The page URL must be a valid HTTP or HTTPS URL.'))
  if ((v.image ?? '').trim() && !validUrl(v.image)) checks.push(check('error', 'The image URL must be a valid HTTP or HTTPS URL.'))
  if ((v.logo ?? '').trim() && !validUrl(v.logo) && ['Organization', 'LocalBusiness', 'WebSite'].includes(type)) checks.push(check('error', 'The logo URL must be a valid HTTP or HTTPS URL.'))
  if (type === 'VideoObject' && (v.contentUrl ?? '').trim() && !validUrl(v.contentUrl)) checks.push(check('error', 'The video file URL must be a valid HTTP or HTTPS URL.'))
  if ((v.email ?? '').trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) {
    checks.push(check('warn', 'That email address does not look complete.'))
  }
  if (!checks.some(item => item.level === 'error')) {
    checks.unshift(check('ok', 'No blocking problems found. Only supplied information is included.'))
  }
  checks.push(check('warn', 'Valid structured data does not guarantee rich results. Test the live page in Google’s Rich Results Test after publishing.'))

  const text = JSON.stringify(schema, null, 2)
  const propertyCount = Object.keys(schema).length - 2
  return {
    text, filename: 'schema.json', mime: 'application/ld+json',
    headline: `${type} JSON-LD`,
    detail: `${propertyCount} propert${propertyCount === 1 ? 'y' : 'ies'} beyond @context/@type · ${text.length} characters. Paste the script tag into the page <head> or body.`,
    stats: [
      { label: 'Schema type', value: type },
      { label: 'Properties', value: String(propertyCount) },
      { label: 'Characters', value: String(text.length) },
      { label: 'Status', value: checks.some(item => item.level === 'error') ? 'Fix errors' : 'Ready to paste' },
    ],
    checks,
    rows: Object.keys(schema).filter(key => key !== '@context' && key !== '@type')
      .map(key => ({ label: key, value: typeof schema[key] === 'object' ? 'nested object / list' : String(schema[key]).slice(0, 60) })),
    variants: [
      { label: 'Copy <script> tag', text: `<script type="application/ld+json">\n${text.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')}\n</script>` },
      { label: 'Copy minified JSON', text: JSON.stringify(schema) },
    ],
    summary: `Schema Markup Generator: ${type} JSON-LD with ${propertyCount} properties, generated free at tools.digitalivez.com.`,
    ready: !checks.some(item => item.level === 'error'),
  }
}

/* ------------------------------------------------------------------ */
/* robots.txt                                                          */
/* ------------------------------------------------------------------ */

function buildRobots(v: Record<string, string>): SeoOutput {
  const checks: SeoCheck[] = []
  const rules = (v.rules ?? '').split(/\r?\n/).filter(line => !/^\s*sitemap\s*:/i.test(line)).join('\n').trim()
  const sitemapsFromRules = (v.rules ?? '').split(/\r?\n/)
    .map(line => /^\s*sitemap\s*:\s*(.+)$/i.exec(line)?.[1]?.trim() ?? '').filter(Boolean)
  const sitemapLines = [...new Set([...lines(v.sitemaps), ...sitemapsFromRules])]
  const validSitemaps = sitemapLines.filter(validUrl)
  if (sitemapLines.length > validSitemaps.length) {
    checks.push(check('error', 'Every sitemap line must be an absolute HTTP or HTTPS URL. Invalid lines are left out.'))
  }
  const text = [rules, ...validSitemaps.map(item => `Sitemap: ${item}`)].filter(Boolean).join('\n\n')

  let agents = 0; let allow = 0; let disallow = 0; let crawlDelay = 0
  const seen = new Set<string>()
  let currentAgent = ''
  for (const rawLine of rules.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim()
    if (!line) continue
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
    if (!match) { checks.push(check('error', `Line “${line.slice(0, 40)}” is not a directive — use Name: value.`)); continue }
    const directive = match[1].toLowerCase(); const value = match[2].trim()
    if (directive === 'user-agent') { agents += 1; currentAgent = value.toLowerCase(); if (!value) checks.push(check('error', 'A User-agent line needs an agent name or *.')) }
    else if (directive === 'allow' || directive === 'disallow') {
      if (directive === 'allow') allow += 1; else disallow += 1
      if (!currentAgent) checks.push(check('warn', `“${line.slice(0, 40)}” appears before any User-agent group.`))
      if (value && !value.startsWith('/') && !value.startsWith('*')) {
        checks.push(check('warn', `Path “${value.slice(0, 40)}” should start with / (paths are matched from the site root).`))
      }
      const key = `${currentAgent}|${directive}|${value}`
      if (seen.has(key)) checks.push(check('warn', `Duplicate rule: ${line.slice(0, 50)}`))
      seen.add(key)
    } else if (directive === 'crawl-delay') {
      crawlDelay += 1
      if (!/^\d+(\.\d+)?$/.test(value)) checks.push(check('error', 'Crawl-delay must be a number of seconds, e.g. Crawl-delay: 10.'))
      else checks.push(check('warn', 'Crawl-delay is honoured by Bing and some crawlers; Googlebot ignores it.'))
    } else if (directive === 'host') {
      checks.push(check('warn', 'The Host directive is a Yandex extension and is ignored by most crawlers.'))
    } else {
      checks.push(check('warn', `Unknown directive “${match[1]}” — most crawlers will ignore it.`))
    }
  }
  if (!agents) checks.push(check('error', 'Add at least one User-agent group, e.g. User-agent: *.'))
  if (/^\s*disallow\s*:\s*\/\s*$/im.test(rules)) {
    checks.push(check('warn', 'Warning: Disallow: / blocks crawling of the entire site for the matching user-agent.'))
  }
  if (!validSitemaps.length) checks.push(check('warn', 'No sitemap line yet — adding Sitemap: https://…/sitemap.xml helps crawlers find your URLs.'))
  if (!checks.some(item => item.level === 'error')) checks.unshift(check('ok', 'Syntax looks valid. Upload as robots.txt at your domain root.'))
  checks.push(check('warn', 'Robots.txt is a crawler hint, not access control — blocked paths can still be indexed if linked, and anyone can read the file. Never list private URLs you want kept secret.'))

  const testAgent = (v.testAgent ?? '').trim() || 'Googlebot'
  const rows = lines(v.testPaths).slice(0, 30).map(rawPath => {
    let path = rawPath
    try {
      const parsed = rawPath.startsWith('http') ? new URL(rawPath) : new URL(rawPath.startsWith('/') ? rawPath : `/${rawPath}`, 'https://example.com')
      path = parsed.pathname + parsed.search
    } catch { /* keep raw */ }
    const verdict = evaluateRobots(rules, path, testAgent)
    return {
      label: path,
      value: verdict.denied === null ? 'Allowed (no matching rule)' : verdict.denied ? `Disallowed — ${verdict.rule}` : `Allowed — ${verdict.rule}`,
    }
  })

  return {
    text, filename: 'robots.txt', mime: 'text/plain',
    headline: 'robots.txt',
    detail: `${agents} user-agent group${agents === 1 ? '' : 's'} · ${allow} allow · ${disallow} disallow${crawlDelay ? ` · ${crawlDelay} crawl-delay` : ''} · ${validSitemaps.length} sitemap line${validSitemaps.length === 1 ? '' : 's'}.`,
    stats: [
      { label: 'User-agents', value: String(agents) },
      { label: 'Allow rules', value: String(allow) },
      { label: 'Disallow rules', value: String(disallow) },
      { label: 'Sitemaps', value: String(validSitemaps.length) },
    ],
    checks, rows,
    variants: [{ label: 'Copy rules only (no sitemap)', text: rules }],
    summary: `Robots.txt Generator: ${agents} user-agent group(s), ${allow} allow and ${disallow} disallow rules, generated free at tools.digitalivez.com.`,
    ready: !checks.some(item => item.level === 'error'),
  }
}

/* ------------------------------------------------------------------ */
/* sitemap.xml                                                         */
/* ------------------------------------------------------------------ */

export const CHANGEFREQS = ['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'] as const

function buildSitemap(v: Record<string, string>): SeoOutput {
  const checks: SeoCheck[] = []
  const rawLines = lines(v.urls)
  const baseUrl = (v.baseUrl ?? '').trim()
  const entries: { loc: string; priority?: string; changefreq?: string; lastmod?: string }[] = []
  const invalid: string[] = []
  let fixedRelative = 0; let stripped = 0; let fragmentsRemoved = 0
  if (baseUrl && !validUrl(baseUrl)) checks.push(check('error', 'Base URL must be an absolute HTTP or HTTPS URL — relative paths cannot be completed without it.'))
  const baseHost = baseUrl && validUrl(baseUrl) ? new URL(baseUrl).host : ''
  for (const line of rawLines) {
    const [rawLoc, rawPriority, rawChangefreq, rawLastmod] = splitPipe(line)
    let candidate = rawLoc
    if (!validUrl(candidate) && baseUrl && validUrl(baseUrl)) {
      try {
        // Treat the base as a directory: https://example.com/blog + post-1
        // means /blog/post-1; a leading / still means the site root.
        const directoryBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
        candidate = new URL(rawLoc, directoryBase).href
        if (validUrl(candidate)) fixedRelative += 1
      } catch { /* stays invalid */ }
    }
    if (!validUrl(candidate)) { invalid.push(rawLoc); continue }
    const parsed = new URL(candidate)
    if (parsed.hash) fragmentsRemoved += 1
    parsed.hash = ''
    if (v.forceHttps === '1' && parsed.protocol === 'http:') parsed.protocol = 'https:'
    if (v.stripTracking === '1') {
      const before = parsed.search
      for (const key of [...parsed.searchParams.keys()]) {
        if (/^utm_/i.test(key) || ['gclid', 'fbclid', 'msclkid'].includes(key.toLowerCase())) parsed.searchParams.delete(key)
      }
      if (parsed.search !== before) stripped += 1
    }
    const entry: (typeof entries)[number] = { loc: parsed.href }
    const priority = (rawPriority || (v.includePriority === '1' ? v.priority : '') || '').trim()
    if (priority) {
      const numeric = Number(priority)
      if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 1) entry.priority = String(numeric)
      else checks.push(check('warn', `Priority “${priority}” for ${parsed.pathname} is outside 0.0–1.0 and was left out.`))
    }
    const changefreq = (rawChangefreq || (v.includeChangefreq === '1' ? v.changefreq : '') || '').trim().toLowerCase()
    if (changefreq) {
      if ((CHANGEFREQS as readonly string[]).includes(changefreq)) entry.changefreq = changefreq
      else checks.push(check('warn', `Changefreq “${changefreq}” is not a sitemap value and was left out.`))
    }
    const lastmod = (rawLastmod || v.lastmod || '').trim()
    if (lastmod) {
      if (isValidDateOnly(lastmod)) {
        entry.lastmod = lastmod
        if (lastmod > new Date().toISOString().slice(0, 10)) {
          checks.push(check('warn', `Lastmod ${lastmod} for ${parsed.pathname} is in the future — search engines may ignore it.`))
        }
      } else checks.push(check('warn', `Lastmod “${lastmod}” is not a real YYYY-MM-DD date and was left out.`))
    }
    entries.push(entry)
  }
  const unique = new Map<string, (typeof entries)[number]>()
  for (const entry of entries) if (!unique.has(entry.loc)) unique.set(entry.loc, entry)
  const duplicates = entries.length - unique.size
  let urls = [...unique.values()]
  if (v.sortUrls === '1') urls = urls.sort((a, b) => a.loc.localeCompare(b.loc))
  const hosts = new Set(urls.map(entry => new URL(entry.loc).host))

  const header = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  const footer = '</urlset>'
  const encoder = new TextEncoder()
  let bytes = encoder.encode(header + footer).length
  const included: string[] = []
  for (const entry of urls) {
    const block = `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>`
      + (entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : '')
      + (entry.changefreq ? `\n    <changefreq>${entry.changefreq}</changefreq>` : '')
      + (entry.priority ? `\n    <priority>${entry.priority}</priority>` : '')
      + '\n  </url>\n'
    const blockBytes = encoder.encode(block).length
    if (included.length >= 50000 || bytes + blockBytes > 50 * 1024 * 1024) break
    included.push(block); bytes += blockBytes
  }
  const omitted = urls.length - included.length
  const text = `${header}${included.join('')}${footer}`

  if (!rawLines.length) checks.push(check('error', 'Paste at least one absolute page URL, one per line.'))
  if (invalid.length) checks.push(check('error', `${invalid.length} invalid URL${invalid.length === 1 ? '' : 's'} ignored — each line must be an absolute http(s) URL (or a path plus a base URL).`))
  if (duplicates) checks.push(check('warn', `${duplicates} duplicate URL${duplicates === 1 ? '' : 's'} removed.`))
  if (fixedRelative) checks.push(check('ok', `${fixedRelative} relative path${fixedRelative === 1 ? '' : 's'} completed using your base URL.`))
  if (stripped) checks.push(check('ok', `Tracking parameters (utm_*, gclid…) stripped from ${stripped} URL${stripped === 1 ? '' : 's'} so canonical pages are listed.`))
  if (hosts.size > 1) checks.push(check('warn', `URLs span ${hosts.size} hosts (${[...hosts].slice(0, 3).join(', ')}…). A sitemap should normally list one host — the one it is hosted on.`))
  if (baseHost && [...hosts].some(host => host !== baseHost)) {
    checks.push(check('warn', `Some URLs are not on your base host (${baseHost}). A sitemap should list the host it is hosted on — check protocol-relative //… lines.`))
  }
  if (fragmentsRemoved) checks.push(check('ok', `#fragment parts removed from ${fragmentsRemoved} URL${fragmentsRemoved === 1 ? '' : 's'} — sitemaps list pages, not anchors.`))
  if (omitted) checks.push(check('error', `${omitted} URL${omitted === 1 ? '' : 's'} omitted to respect the 50,000-URL / 50 MB sitemap limit. Split into multiple sitemaps with an index.`))
  if (v.lastmod && /^\d{4}-\d{2}-\d{2}$/.test(v.lastmod) && v.lastmod > new Date().toISOString().slice(0, 10)) {
    checks.push(check('warn', 'Lastmod is in the future — search engines may ignore it. Use the real last-change date.'))
  }
  if (included.length && !checks.some(item => item.level === 'error')) {
    checks.unshift(check('ok', 'Valid urlset. Upload as sitemap.xml at your domain root and reference it in robots.txt.'))
  }
  checks.push(check('warn', 'This tool does not crawl your website. Google largely ignores priority/changefreq; accurate lastmod dates are the useful signal.'))

  return {
    text, filename: 'sitemap.xml', mime: 'application/xml',
    headline: `${included.length} URL${included.length === 1 ? '' : 's'} in sitemap`,
    detail: `${(bytes / 1024).toFixed(1)} KB XML · ${hosts.size} host${hosts.size === 1 ? '' : 's'} · ${duplicates} duplicates removed · ${invalid.length} invalid ignored.`,
    stats: [
      { label: 'URLs included', value: String(included.length) },
      { label: 'File size', value: `${(bytes / 1024).toFixed(1)} KB` },
      { label: 'Duplicates', value: String(duplicates) },
      { label: 'Invalid', value: String(invalid.length) },
    ],
    checks,
    rows: [
      ...invalid.slice(0, 10).map(item => ({ label: 'Invalid', value: item.slice(0, 80) })),
      ...urls.slice(0, 10).map(entry => ({ label: 'Included', value: entry.loc })),
    ],
    variants: [
      { label: 'Copy URL list (plain)', text: urls.map(entry => entry.loc).join('\n') },
      {
        label: 'Download URL list CSV', filename: 'sitemap-urls.csv',
        text: ['url,lastmod,changefreq,priority', ...urls.map(entry => [entry.loc, entry.lastmod ?? '', entry.changefreq ?? '', entry.priority ?? ''].map(csvCell).join(','))].join('\n'),
      },
    ],
    summary: `Sitemap XML Generator: ${included.length} URLs in a ${(bytes / 1024).toFixed(1)} KB sitemap.xml, generated free at tools.digitalivez.com.`,
    ready: included.length > 0 && !checks.some(item => item.level === 'error'),
  }
}

/* ------------------------------------------------------------------ */
/* llms.txt                                                            */
/* ------------------------------------------------------------------ */

function llmsLinkLine(line: string): { markdown: string; valid: boolean; url: string } {
  const parts = splitPipe(line)
  // Title | URL | description  OR  URL | description
  if (parts.length >= 2 && validUrl(parts[1])) {
    const description = parts.slice(2).join(' | ')
    const title = parts[0] || new URL(parts[1]).hostname + new URL(parts[1]).pathname
    return { markdown: `- [${markdownText(title)}](${markdownLinkUrl(parts[1])})${description ? `: ${markdownText(description)}` : ''}`, valid: true, url: parts[1] }
  }
  if (validUrl(parts[0])) {
    const description = parts.slice(1).join(' | ')
    return { markdown: `- [${markdownText(parts[0])}](${markdownLinkUrl(parts[0])})${description ? `: ${markdownText(description)}` : ''}`, valid: true, url: parts[0] }
  }
  return { markdown: `- ${markdownText(parts.join(' | '))}`, valid: false, url: '' }
}

function buildLlms(v: Record<string, string>): SeoOutput {
  const checks: SeoCheck[] = []
  const name = (v.name ?? '').trim()
  const description = (v.description ?? '').trim()
  const url = (v.url ?? '').trim()
  const sections: { title: string; lines: string[] }[] = []
  let linkCount = 0; let invalidLinks = 0
  const seenUrls = new Set<string>(); let duplicateLinks = 0; let privateLinks = 0
  const addSection = (title: string, raw: string | undefined) => {
    const items = lines(raw).map(llmsLinkLine)
    if (!items.length) return
    for (const item of items) {
      if (item.valid) {
        linkCount += 1
        if (seenUrls.has(item.url)) duplicateLinks += 1
        seenUrls.add(item.url)
        if (/\/(admin|login|wp-admin|private|account)(\/|$|\?)/i.test(item.url)) privateLinks += 1
      } else invalidLinks += 1
    }
    sections.push({ title, lines: items.map(item => item.markdown) })
  }
  addSection('Important pages', v.pages)
  addSection('Resources', v.resources)
  addSection('Optional', v.optional)

  const generated = [
    `# ${markdownText(name || 'Website name')}`,
    description ? `> ${description.replace(/\s*\n\s*/g, ' ')}` : '',
    url ? `Website: ${url}` : '',
    (v.purpose ?? '').trim() ? `## Purpose\n\n${v.purpose.trim()}` : '',
    ...sections.map(section => `## ${section.title}\n\n${section.lines.join('\n')}`),
    (v.custom ?? '').trim(),
  ].filter(Boolean).join('\n\n')
  const text = v.useEdited === '1' && (v.edited ?? '').trim() ? v.edited : generated

  const editedMode = v.useEdited === '1' && (v.edited ?? '').trim().length > 0
  if (editedMode) {
    if (!/^#\s+\S/m.test(text)) checks.push(check('error', 'Your edited llms.txt needs an H1 heading: # Website name.'))
    if (!/^>\s+\S/m.test(text)) checks.push(check('warn', 'Add a > blockquote summary under the H1 — AI tools read it first.'))
    if (!/- \[[^\]]+\]\(https?:\/\/[^)]+\)/.test(text)) checks.push(check('warn', 'No Markdown links found — add your important pages as - [Title](https://…).'))
  } else {
  if (!name) checks.push(check('error', 'Add your website name — it becomes the H1 heading.'))
  if (!description) checks.push(check('warn', 'Add a one or two sentence description — it becomes the blockquote summary AI tools read first.'))
  if (url && !validUrl(url)) checks.push(check('error', 'Website URL must be an absolute HTTP or HTTPS URL.'))
  if (!linkCount) checks.push(check('warn', 'Add your important pages (Title | URL | description) so AI tools get a curated map, not just a summary.'))
  if (invalidLinks) checks.push(check('error', `${invalidLinks} link line${invalidLinks === 1 ? '' : 's'} without a valid URL shown as plain text — use Title | https://… | description.`))
  if (duplicateLinks) checks.push(check('warn', `${duplicateLinks} duplicate link${duplicateLinks === 1 ? '' : 's'} — keep each page once.`))
  if (privateLinks) checks.push(check('warn', 'Some links look like admin/login/private pages. Only list public pages you want quoted.'))
  }
  if (editedMode) {
    if (!checks.some(item => item.level === 'error')) checks.unshift(check('ok', 'You are editing the output manually. Reset to the generated draft any time in Check.'))
  } else if (!checks.some(item => item.level === 'error')) checks.unshift(check('ok', 'Generated only from your entries. Upload as llms.txt at your domain root.'))
  checks.push(check('warn', 'Llms.txt is an emerging convention, not a formal standard or ranking factor. It does not guarantee AI citations or visibility.'))

  const words = text.split(/\s+/).filter(Boolean).length
  return {
    text, filename: 'llms.txt', mime: 'text/plain',
    headline: name ? `${name} — llms.txt` : 'llms.txt',
    detail: `${linkCount} curated link${linkCount === 1 ? '' : 's'} · ${words} words · ${text.length} characters.`,
    stats: [
      { label: 'Links', value: String(linkCount) },
      { label: 'Sections', value: String(sections.length + ((v.purpose ?? '').trim() ? 1 : 0)) },
      { label: 'Words', value: String(words) },
      { label: 'Characters', value: String(text.length) },
    ],
    checks,
    rows: sections.map(section => ({ label: section.title, value: `${section.lines.length} link${section.lines.length === 1 ? '' : 's'}` })),
    variants: [{ label: 'Copy generated draft', text: generated }],
    summary: `LLMs.txt Generator: ${linkCount} curated links in a ${words}-word llms.txt, generated free at tools.digitalivez.com.`,
    ready: !checks.some(item => item.level === 'error'),
  }
}

/* ------------------------------------------------------------------ */
/* UTM builder                                                         */
/* ------------------------------------------------------------------ */

export const UTM_PARAMETERS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
  'utm_id', 'utm_source_platform', 'utm_creative_format', 'utm_marketing_tactic',
] as const

export function buildUtmUrl(destination: string, v: Record<string, string>): string {
  const url = new URL(destination.trim())
  for (const parameter of UTM_PARAMETERS) url.searchParams.delete(parameter)
  const entries: [string, string][] = [
    ['utm_source', v.source ?? ''], ['utm_medium', v.medium ?? ''], ['utm_campaign', v.campaign ?? ''],
    ['utm_term', v.term ?? ''], ['utm_content', v.content ?? ''], ['utm_id', v.id ?? ''],
    ['utm_source_platform', v.sourcePlatform ?? ''], ['utm_creative_format', v.creativeFormat ?? ''],
    ['utm_marketing_tactic', v.marketingTactic ?? ''],
  ]
  for (const [parameter, value] of entries) {
    const formatted = formatUtmValue(value, v.lowercase === '1', v.hyphens === '1')
    if (formatted) url.searchParams.set(parameter, formatted)
  }
  return url.toString()
}

function buildUtm(v: Record<string, string>): SeoOutput {
  const checks: SeoCheck[] = []
  const destination = (v.url ?? '').trim()
  const destinationValid = Boolean(destination) && validUrl(destination)
  const requiredReady = Boolean((v.source ?? '').trim() && (v.medium ?? '').trim() && (v.campaign ?? '').trim())
  const generated = destinationValid && requiredReady ? buildUtmUrl(destination, v) : ''

  if (!destination) checks.push(check('error', 'Add the destination website URL visitors should land on.'))
  else if (!destinationValid) checks.push(check('error', 'Enter a valid website URL starting with https:// or http://.'))
  for (const [key, label] of [['source', 'Campaign source'], ['medium', 'Campaign medium'], ['campaign', 'Campaign name']] as const) {
    if (!(v[key] ?? '').trim()) checks.push(check('error', `${label} is required (utm_${key === 'campaign' ? 'campaign' : key}).`))
  }
  if (destinationValid) {
    const existing = UTM_PARAMETERS.filter(parameter => new URL(destination).searchParams.has(parameter))
    if (existing.length) checks.push(check('warn', `Destination already had ${existing.join(', ')} — replaced with your new values. Non-UTM parameters are preserved.`))
    const kept = [...new URL(destination).searchParams.keys()].filter(key => !(UTM_PARAMETERS as readonly string[]).includes(key))
    if (kept.length) checks.push(check('ok', `Existing non-UTM parameter${kept.length === 1 ? '' : 's'} preserved: ${kept.join(', ')}.`))
  }
  const rawValues = [v.source, v.medium, v.campaign, v.term, v.content, v.id, v.sourcePlatform, v.creativeFormat, v.marketingTactic].filter(Boolean).join(' ')
  if (v.lowercase !== '1' && /[A-Z]/.test(rawValues)) {
    checks.push(check('warn', 'Uppercase letters split analytics reports (Email ≠ email). Lowercase formatting is recommended.'))
  }
  if (v.hyphens !== '1' && /\s/.test(rawValues.trim())) {
    checks.push(check('warn', 'Spaces become %20 in links and split naming. Hyphens keep campaign names readable.'))
  }
  if (generated && generated.length > 2000) checks.push(check('warn', 'This URL is over 2,000 characters — some platforms and browsers may truncate it.'))
  if (generated && !checks.some(item => item.level === 'error')) {
    checks.unshift(check('ok', 'Ready. Copy the link, test it, or save it to history on this device.'))
  }

  const bulkDestinations = lines(v.bulkUrls)
  const bulkValid = [...new Set(bulkDestinations.filter(validUrl))]
  const bulkDuplicates = bulkDestinations.filter(validUrl).length - bulkValid.length
  if (bulkDuplicates) checks.push(check('warn', `${bulkDuplicates} duplicate bulk destination${bulkDuplicates === 1 ? '' : 's'} removed.`))
  const bulkLinks = requiredReady ? bulkValid.map(item => buildUtmUrl(item, v)) : []
  if (bulkDestinations.length > bulkValid.length) {
    checks.push(check('warn', `${bulkDestinations.length - bulkValid.length} bulk destination${bulkDestinations.length - bulkValid.length === 1 ? '' : 's'} invalid and skipped.`))
  }

  const paramRows: SeoStat[] = generated
    ? [...new URL(generated).searchParams.entries()].map(([key, value]) => ({ label: key, value }))
    : []
  const variants: SeoVariant[] = []
  if (generated) {
    const utmParams = [...new URL(generated).searchParams.entries()]
      .filter(([key]) => (UTM_PARAMETERS as readonly string[]).includes(key))
    const paramsOnly = utmParams.length ? `?${new URLSearchParams(utmParams).toString()}` : ''
    variants.push(
      { label: 'Copy parameters only', text: paramsOnly },
      { label: 'Copy Markdown link', text: `[${markdownText(formatUtmValue(v.campaign ?? '', v.lowercase === '1', v.hyphens === '1') || 'Campaign link')}](${markdownLinkUrl(generated)})` },
      { label: 'Copy HTML link', text: `<a href="${escapeXml(generated)}">${escapeHtmlText((v.campaign ?? '').trim() || 'Campaign link')}</a>` },
    )
  }
  if (bulkLinks.length) {
    variants.push(
      { label: `Copy ${bulkLinks.length} bulk links`, text: bulkLinks.join('\n') },
      {
        label: 'Download bulk links CSV', filename: 'utm-links.csv',
        text: ['destination,campaign_url', ...bulkValid.map((item, index) => `"${item.replace(/"/g, '""')}","${bulkLinks[index].replace(/"/g, '""')}"`)].join('\n'),
      },
    )
  }

  return {
    text: generated || 'Your campaign URL will appear here once the destination, source, medium and campaign name are filled in.',
    filename: 'utm-link.txt', mime: 'text/plain',
    headline: generated ? 'Campaign URL ready' : 'Build your tracked URL',
    detail: generated
      ? `${generated.length} characters · ${paramRows.length} parameter${paramRows.length === 1 ? '' : 's'}${bulkLinks.length ? ` · ${bulkLinks.length} bulk link${bulkLinks.length === 1 ? '' : 's'}` : ''}.`
      : 'Add a valid destination URL plus source, medium and campaign name.',
    stats: [
      { label: 'Source', value: formatUtmValue(v.source ?? '', v.lowercase === '1', v.hyphens === '1') || '—' },
      { label: 'Medium', value: formatUtmValue(v.medium ?? '', v.lowercase === '1', v.hyphens === '1') || '—' },
      { label: 'Campaign', value: formatUtmValue(v.campaign ?? '', v.lowercase === '1', v.hyphens === '1') || '—' },
      { label: 'URL length', value: generated ? `${generated.length} chars` : '—' },
    ],
    checks, rows: paramRows, variants,
    summary: generated
      ? `UTM Link Builder: ${generated}`
      : 'UTM Link Builder: build trackable campaign URLs free at tools.digitalivez.com.',
    ready: Boolean(generated),
  }
}

export function buildSeoOutput(slug: SeoSlug, values: Record<string, string>): SeoOutput {
  const v = { ...SEO_DEFAULTS[slug], ...values }
  switch (slug) {
    case 'schema-markup-generator': return buildSchema(v)
    case 'robots-txt-generator': return buildRobots(v)
    case 'sitemap-xml-generator': return buildSitemap(v)
    case 'llms-txt-generator': return buildLlms(v)
    case 'utm-builder': return buildUtm(v)
  }
}
