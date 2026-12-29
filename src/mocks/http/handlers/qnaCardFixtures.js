/* =========================================================
   Q&A card fixtures (mock mode only) — the shapes the card has to
   survive: covers at 16:9 / 4:3 / 1:1 / 9:16, an owner's cover
   still under review, no cover, a very long title, a long Arabic /
   Sorani title, an unbroken string, and a tag row with overflow.
   Applied on top of the base rows by id, so the base fixtures
   stay untouched. SVG data URIs: no network, no binary assets.
   ========================================================= */

const svg = (w, h, a, b, accent) => {
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`
    + `<rect width="${w}" height="${h}" fill="url(#g)"/>`
    + `<circle cx="${w * 0.72}" cy="${h * 0.34}" r="${Math.min(w, h) * 0.22}" fill="${accent}" opacity="0.55"/>`
    + `<rect x="${w * 0.08}" y="${h * 0.62}" width="${w * 0.5}" height="${h * 0.07}" rx="${h * 0.035}" fill="#fff" opacity="0.5"/>`
    + `<rect x="${w * 0.08}" y="${h * 0.74}" width="${w * 0.32}" height="${h * 0.07}" rx="${h * 0.035}" fill="#fff" opacity="0.3"/>`
    + `<rect x="0" y="0" width="${w}" height="${Math.max(4, h * 0.02)}" fill="#E5B84B" opacity="0.9"/>`
    + `</svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(s)
}

const cover = (w, h, a, b, accent) => ({
  mediaId: `cv-${w}x${h}`, url: svg(w, h, a, b, accent), width: w, height: h, aspectRatio: w / h,
  blurHash: null, thumbhash: null, dominantColor: a, variants: {}, status: 'APPROVED',
})

const LONG = {
  en: 'When a clear primary text exists, can a general public-interest argument still narrow how the ruling is applied in a modern setting, and who gets to decide?',
  ar: 'عندما يوجد نصٌّ صريح في المسألة، هل يجوز للمصلحة المرسلة أن تُضيّق نطاق تطبيق الحكم في الواقع المعاصر، ومن الذي يملك حق الترجيح في ذلك؟',
  ku: 'کاتێک دەقێکی ڕوون هەیە لەسەر مەسەلەکە، ئایا مەسڵەحەی مورسەلە دەتوانێت جێبەجێکردنی ئەو حوکمە لە سەردەمی ئێستادا سنووردار بکات، و کێ بڕیاری کۆتایی دەدات؟',
}
const LONG2 = {
  en: 'How should a reviewer weigh a custom that contradicts an earlier ruling but is widely followed today, when no scholar has addressed the exact case?',
  ar: 'كيف يُقدِّر المراجع عُرفاً يخالف حكماً سابقاً لكنه شائع اليوم، إذا لم يتناول أحد من العلماء هذه المسألة بعينها؟',
  ku: 'چۆن پێداچووەر ئەو عورفە هەڵدەسەنگێنێت کە لەگەڵ حوکمێکی پێشوو دژە بەڵام ئەمڕۆ بەربڵاوە، ئەگەر هیچ زانایەک ئەم حاڵەتەی نەخستبێتەڕوو؟',
}
const SHORT = { en: 'Who printed it?', ar: 'من طبعه؟', ku: 'کێ چاپی کرد؟' }
const UNBROKEN = 'Supercalifragilisticexpialidocious_Supercalifragilisticexpialidocious_manuscript_catalogue_identifier_0123456789'
const pick = (m, lang) => m[lang] || m.en

const BY_ID = {
  'q-hadith-mursal': (_, l) => ({ cover: cover(1600, 900, '#0B2A52', '#1F6F8B', '#7FD1E8'), title: pick(LONG, l), tags: ['hadith', 'usul', 'ethics', 'manuscripts', 'kurdology', 'a-rather-long-tag-name-for-overflow'] }),
  'q-kurd-chiya-press': (_, l) => ({ cover: cover(1200, 900, '#3A2A52', '#8B4F6F', '#F0B8C8'), title: pick(SHORT, l) }),
  'q-ms-watermark': () => ({ cover: cover(1000, 1000, '#16463A', '#3C8F6A', '#BFE8D2') }),
  'q-ling-ezafe': () => ({ cover: cover(900, 1600, '#2A3358', '#5560A0', '#C9CFF5') }),
  'q-usul-maslaha': () => ({ cover: { mediaId: 'cv-pending', url: '', width: null, height: null, aspectRatio: null, variants: {}, status: 'PENDING_REVIEW' } }),
  'q-usul-urf': (_, l) => ({ title: pick(LONG2, l) }),
  'q-ms-deacidification': () => ({ title: UNBROKEN }),
}

/** Returns the response row with the fixture applied (identity when the id has none). */
export function withCardFixture(row, lang) {
  const f = BY_ID[row.id]
  return f ? { ...row, ...f(row, lang) } : row
}
