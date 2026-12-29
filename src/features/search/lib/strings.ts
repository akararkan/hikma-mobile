/* =========================================================
   Search & tag strings — English plus the backend's four-language
   sheet (docs/search/TAG_SEARCH.md §11).

   HONESTY NOTE. The app's own copy is English (Settings → Language
   says so); only the keys below the backend sheet carry Arabic /
   Sorani / Kurmanji lines, and EVERY one of those is a DRAFT that
   needs a native proofreader before release (spec §9, §16). Keys
   the backend sheet does not cover are English-only and fall back
   to English in the other languages rather than shipping invented
   translations.

   The app's language switch has three values (EN / AR / KU = Sorani);
   Kurmanji is kept in the table so it is ready when the app grows
   that language.

   Counted strings live in PLURAL_STRINGS with CLDR forms per
   language (Arabic zero/one/two/few/many/other; Sorani, Kurmanji
   and English one/other) and go through `stCount` — drafts too.
   ========================================================= */
export type SearchLang = 'en' | 'ar' | 'ckb' | 'kmr'

type Row = { en: string; ar?: string; ckb?: string; kmr?: string }

export const SEARCH_STRINGS = {
  'search.placeholder': { en: 'Search people, tags and videos', ar: 'ابحث عن أشخاص ووسوم وفيديوهات', ckb: 'بگەڕێ بۆ کەس و هاشتاگ و ڤیدیۆ', kmr: 'Li mirov, nîşan û vîdyoyan bigere' },
  'search.tab.top': { en: 'Top', ar: 'الأبرز', ckb: 'باشترین', kmr: 'Çêtirîn' },
  'search.tab.reels': { en: 'Reels', ar: 'ريلز', ckb: 'ڕیڵز', kmr: 'Reels' },
  'search.tab.posts': { en: 'Posts', ar: 'المنشورات', ckb: 'پۆستەکان', kmr: 'Şandî' },
  'search.tab.people': { en: 'People', ar: 'الأشخاص', ckb: 'خەڵک', kmr: 'Mirov' },
  'search.tab.tags': { en: 'Tags', ar: 'الوسوم', ckb: 'هاشتاگەکان', kmr: 'Nîşan' },
  'search.recent': { en: 'Recent searches', ar: 'عمليات البحث الأخيرة', ckb: 'گەڕانە دوایینەکان', kmr: 'Lêgerînên dawî' },
  'search.clear_history': { en: 'Clear history', ar: 'مسح السجل', ckb: 'سڕینەوەی مێژوو', kmr: 'Dîrokê paqij bike' },
  'search.trending': { en: 'Trending', ar: 'الرائج', ckb: 'باو', kmr: 'Trend' },
  'search.empty': { en: 'Nothing found. Try another word or one of these tags.', ar: 'لا توجد نتائج. جرّب كلمة أخرى أو أحد هذه الوسوم.', ckb: 'هیچ نەدۆزرایەوە. وشەیەکی تر یان یەکێک لەم هاشتاگانە تاقی بکەرەوە.', kmr: 'Tiştek nehat dîtin. Peyveke din an yek ji van nîşanan biceribîne.' },
  'search.showing_for': { en: 'Showing results for {query}', ar: 'عرض نتائج {query}', ckb: 'ئەنجامەکان بۆ {query} پیشان دەدرێن', kmr: 'Encamên ji bo {query} tên nîşandan' },
  'search.search_instead': { en: 'Search instead for {query}', ar: 'ابحث بدلاً من ذلك عن {query}', ckb: 'لەجیاتی ئەوە بگەڕێ بۆ {query}', kmr: 'Li şûna wê li {query} bigere' },
  'search.related': { en: 'Related searches', ar: 'عمليات بحث ذات صلة', ckb: 'گەڕانی پەیوەندیدار', kmr: 'Lêgerînên têkildar' },
  'search.matched.caption': { en: 'Matches the caption', ar: 'يطابق الوصف', ckb: 'لەگەڵ وەسفەکە دەگونجێت', kmr: 'Bi hênkirinê re li hev tê' },
  'search.matched.tags': { en: 'Matches a tag', ar: 'يطابق وسماً', ckb: 'لەگەڵ هاشتاگێک دەگونجێت', kmr: 'Bi nîşanekê re li hev tê' },
  'search.matched.ocr': { en: 'Matches text on screen', ar: 'يطابق نصاً على الشاشة', ckb: 'لەگەڵ دەقی سەر شاشە دەگونجێت', kmr: 'Bi nivîsa li ser ekranê re li hev tê' },
  'search.matched.speech': { en: 'Matches what is said', ar: 'يطابق ما يُقال', ckb: 'لەگەڵ ئەوەی دەوترێت دەگونجێت', kmr: 'Bi tiştê tê gotin re li hev tê' },
  'search.friend_liked': { en: 'A friend liked this', ar: 'أعجب هذا صديقاً', ckb: 'هاوڕێیەک ئەمەی بەدڵ بوو', kmr: 'Heval ji vê hez kir' },
  'search.settings.history': { en: 'Save my searches', ar: 'احفظ عمليات بحثي', ckb: 'گەڕانەکانم هەڵبگرە', kmr: 'Lêgerînên min tomar bike' },
  'search.settings.personalize': { en: 'Personalize results', ar: 'خصّص النتائج', ckb: 'ئەنجامەکان بۆ من تایبەت بکە', kmr: 'Encaman ji bo min taybet bike' },
  'search.settings.hide_me': { en: "Don't show me in search", ar: 'لا تُظهرني في البحث', ckb: 'من لە گەڕان پیشان مەدە', kmr: 'Min di lêgerînê de nîşan nede' },
  'tag.page.posts': { en: '{count} posts', ar: '{count} منشور', ckb: '{count} پۆست', kmr: '{count} şandî' },
  'tag.follow': { en: 'Follow tag', ar: 'متابعة الوسم', ckb: 'شوێنکەوتنی هاشتاگ', kmr: 'Nîşanê bişopîne' },
  'tag.unfollow': { en: 'Following', ar: 'تتابعه', ckb: 'شوێنکەوتووی', kmr: 'Tê şopandin' },
  'tag.status.restricted': { en: 'This tag is limited', ar: 'هذا الوسم محدود', ckb: 'ئەم هاشتاگە سنووردارە', kmr: 'Ev nîşan sînordar e' },
  'tag.status.banned': { en: "This tag can't be used", ar: 'لا يمكن استخدام هذا الوسم', ckb: 'ئەم هاشتاگە بەکارناهێنرێت', kmr: 'Ev nîşan nayê bikaranîn' },
  'tags.hint.specific': { en: 'Specific tags work better than many generic ones', ar: 'الوسوم المحددة أفضل من كثرة الوسوم العامة', ckb: 'هاشتاگی دیاریکراو باشترە لە زۆری هاشتاگی گشتی', kmr: 'Nîşanên taybet ji gelek nîşanên giştî çêtir in' },
  'error.search.rate_limited': { en: 'Too many searches. Please wait a moment.', ar: 'عدد كبير من عمليات البحث. يرجى الانتظار قليلاً.', ckb: 'گەڕانی زۆر. تکایە کەمێک چاوەڕێ بکە.', kmr: 'Pir lêgerîn. Ji kerema xwe hinekî bisekine.' },

  /* ---- English-only: the backend sheet has no line for these yet ---- */
  'search.tab.photos': { en: 'Photos' },
  'search.filter.time': { en: 'Time' },
  'search.filter.time.any': { en: 'Any time' },
  'search.filter.time.24h': { en: 'Past 24 hours' },
  'search.filter.time.7d': { en: 'Past week' },
  'search.filter.time.30d': { en: 'Past month' },
  'search.filter.sort': { en: 'Sort' },
  'search.filter.sort.relevance': { en: 'Most relevant' },
  'search.filter.sort.newest': { en: 'Newest' },
  'search.filter.sort.most_liked': { en: 'Most liked' },
  'search.filter.language': { en: 'Language' },
  'search.filter.language.any': { en: 'Any language' },
  'search.more_elsewhere': { en: 'Also in Q&A, research and sounds' },
  'search.degraded': { en: 'Some search features are slow right now. Results may be less complete.' },
  'search.hidden_for_safety': { en: 'Results are temporarily unavailable. Please try again.' },
  'search.settings.title': { en: 'Search & history' },
  'search.settings.history_hint': { en: 'Turning this off also deletes your saved searches.' },
  'search.settings.personalize_hint': { en: 'Uses your language, followed tags and interests to order results. The best answer stays visible either way.' },
  'search.settings.hide_me_hint': { en: 'Your posts and profile stop appearing in search straight away.' },
  'search.history.empty': { en: 'No saved searches.' },
  'search.history.remove': { en: 'Remove' },
  'tag.page.related': { en: 'Related tags' },
  'tag.page.top': { en: 'Top' },
  'tag.page.recent': { en: 'Recent' },
  'tag.page.reels': { en: 'Reels' },
  'tag.page.photos': { en: 'Photos' },
  'tag.page.all': { en: 'All' },
  'tag.page.empty': { en: 'No posts with this tag yet.' },
  'tag.page.elsewhere': { en: 'Questions and research with this tag' },
  'tag.status.hidden': { en: 'This tag is not available' },
  'tag.status.pending': { en: 'This tag is being reviewed' },
  'tags.composer.suggestions': { en: 'Suggested tags' },
  'tags.composer.warn.restricted': { en: '{tag} is limited and may not be promoted.' },
  'tags.composer.warn.banned': { en: '{tag} can’t be used and will be removed from your post.' },
  'tags.composer.warn.pending': { en: '{tag} is being reviewed.' },
  'tags.composer.too_many': { en: 'Only the first 30 tags are kept.' },
} as const satisfies Record<string, Row>

export type SearchStringKey = keyof typeof SEARCH_STRINGS

/** Pick the table language from the app's wire value (`EN` | `AR` | `KU`; `KMR`/`KRD` reserved). */
export function searchLangFromApp(language: string | null | undefined): SearchLang {
  switch (String(language || '').toUpperCase()) {
    case 'AR': return 'ar'
    case 'KU': case 'CKB': return 'ckb'
    case 'KMR': case 'KRD': return 'kmr'
    default: return 'en'
  }
}

/** Translate `key`; missing language rows fall back to English; `{name}` slots
 *  are replaced. Slots that receive user text should be passed through
 *  `isolate()` by the caller (bidi). */
export function st(lang: SearchLang, key: SearchStringKey, params?: Record<string, string | number>): string {
  const row = SEARCH_STRINGS[key] as Row
  const text = (row as Record<string, string | undefined>)[lang] ?? row.en
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole))
}

/* ---------------------------------------------------------
   Counted strings — CLDR plural forms (shared/lib/plural.ts).
   The Arabic / Sorani / Kurmanji forms are DRAFTS for native review.
   --------------------------------------------------------- */
export const PLURAL_STRINGS = {
  'tag.page.posts': {
    en: { one: '{count} post', other: '{count} posts' },
    ar: { zero: 'لا منشورات', one: 'منشور واحد', two: 'منشوران', few: '{count} منشورات', many: '{count} منشورًا', other: '{count} منشور' },
    ckb: { one: '{count} پۆست', other: '{count} پۆست' },
    kmr: { one: '{count} şandî', other: '{count} şandî' },
  },
} satisfies Record<string, { en: CountForms } & Partial<Record<SearchLang, CountForms>>>
export type SearchCountKey = keyof typeof PLURAL_STRINGS
/** Same shape as shared/lib/plural.ts `PluralForms` (kept import-free so `node --test` can load this file). */
type CountForms = { zero?: string; one?: string; two?: string; few?: string; many?: string; other: string }

/** The forms of a counted string in `lang` (English when the language has no row). */
export function countForms(lang: SearchLang, key: SearchCountKey): CountForms {
  const row = PLURAL_STRINGS[key] as { en: CountForms } & Partial<Record<SearchLang, CountForms>>
  return row[lang] ?? row.en
}

/** Row keys the backend support card might name; the wording is an owner
 *  decision (spec §6/§16) and is deliberately NOT written here. */
export const SUPPORT_CARD_TEXT: Record<string, Row> = {}

/** The `matchedOn` layer → string key. */
export const MATCHED_ON_KEY: Record<string, SearchStringKey> = {
  caption: 'search.matched.caption',
  tags: 'search.matched.tags',
  ocr: 'search.matched.ocr',
  speech: 'search.matched.speech',
}
