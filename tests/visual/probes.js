/* In-page integrity probes — TEST ONLY (docs/ui-audit/REPORT.md §5).
   Evaluated inside the page by run.mjs; returns plain JSON.
   Adapted from the audit brief §5.1–5.4 for react-native-web output. */
(() => {
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  const ARABIC = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/
  const visible = el => {
    const s = getComputedStyle(el)
    if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const hiddenByAncestor = el => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) === 0) return true
      if (n.getAttribute('aria-hidden') === 'true') return true
    }
    return false
  }
  const clippedX = el => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (/hidden|clip|auto|scroll/.test(s.overflowX)) return true
    }
    return false
  }
  const label = el => {
    const t = (el.getAttribute('aria-label') || el.getAttribute('data-testid') || el.textContent || '').trim().replace(/\s+/g, ' ')
    return `${el.tagName.toLowerCase()}${el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : ''} "${t.slice(0, 40)}"`
  }
  const directText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue).join('').trim()

  /* §5.1 horizontal overflow: page-level and unclipped off-viewport elements */
  const root = document.documentElement
  const pageHScroll = root.scrollWidth > root.clientWidth + 1 || document.body.scrollWidth > root.clientWidth + 1
  const offscreen = []
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || hiddenByAncestor(el)) continue
    const r = el.getBoundingClientRect()
    if ((r.right > vw + 1 || r.left < -1) && !clippedX(el)) {
      const s = getComputedStyle(el)
      if (s.position === 'fixed' && (r.right <= 0 || r.left >= vw)) continue // parked off-canvas drawer
      offscreen.push({ el: label(el), left: Math.round(r.left), right: Math.round(r.right) })
    }
  }

  /* Clipped text: content wider than its box, clipped, with no ellipsis/line-clamp */
  const clippedText = []
  for (const el of document.querySelectorAll('div, span')) {
    if (!directText(el) || !visible(el) || hiddenByAncestor(el)) continue
    const s = getComputedStyle(el)
    const over = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2
    if (!over) continue
    const clips = /hidden|clip/.test(s.overflowX + s.overflowY)
    const intended = s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none' && s.webkitLineClamp !== ''
    if (clips && !intended) clippedText.push({ el: label(el), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight })
  }

  /* §9 contrast for text on solid backgrounds (skips text over media) */
  const parseRGB = c => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
  const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const blend = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 })
  const bgOf = el => {
    let acc = null
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n)
      if (s.backgroundImage !== 'none') return null
      const c = parseRGB(s.backgroundColor)
      if (c && c.a > 0) { acc = acc ? blend(acc, c) : c; if (acc.a >= 0.999 || c.a >= 0.999) return acc.a >= 0.999 ? acc : blend(acc, { r: 255, g: 255, b: 255, a: 1 }) }
    }
    return acc ? blend(acc, { r: 255, g: 255, b: 255, a: 1 }) : { r: 255, g: 255, b: 255, a: 1 }
  }
  const overMedia = el => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > vw || y > vh) return true
    return document.elementsFromPoint(x, y).some(n => /^(IMG|VIDEO|CANVAS|PICTURE|svg)$/i.test(n.tagName) || getComputedStyle(n).backgroundImage !== 'none')
  }
  const contrast = []
  for (const el of document.querySelectorAll('div, span, a')) {
    const txt = directText(el)
    if (!txt || !visible(el) || hiddenByAncestor(el) || overMedia(el)) continue
    const s = getComputedStyle(el)
    const fg = parseRGB(s.color); if (!fg) continue
    const bg = bgOf(el); if (!bg) continue
    const f = fg.a < 1 ? blend(fg, bg) : fg
    const L1 = lum(f), L2 = lum(bg)
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)
    const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight, 10) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const need = large ? 3 : 4.5
    if (ratio + 1e-6 < need) contrast.push({ el: label(el), ratio: Math.round(ratio * 100) / 100, need, color: s.color, size })
  }

  /* §3.7 interactive: accessible name, target size, hit-target (covered?) */
  const interactive = [...document.querySelectorAll('[role=button],[role=link],[role=tab],[role=switch],[role=checkbox],[role=radio],[role=menuitem],button,a[href],input,textarea,[tabindex="0"]')]
    .filter(el => visible(el) && !hiddenByAncestor(el))
  const unnamed = [], small = [], covered = []
  for (const el of interactive) {
    const name = (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || '').trim()
    if (!name && !/^(INPUT|TEXTAREA)$/.test(el.tagName)) unnamed.push(label(el) + ' @' + Math.round(el.getBoundingClientRect().left) + ',' + Math.round(el.getBoundingClientRect().top))
    const r = el.getBoundingClientRect()
    if (r.width < 24 || r.height < 24) small.push({ el: label(el), w: Math.round(r.width), h: Math.round(r.height) })
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x > 0 && y > 0 && x < vw && y < vh) {
      const top = document.elementFromPoint(x, y)
      if (top && top !== el && !el.contains(top) && !top.contains(el)) covered.push({ el: label(el), by: label(top) })
    }
  }

  /* §4.3 Arabic-script typography */
  const arabicType = []
  let arabicFaces = new Set()
  for (const el of document.querySelectorAll('div, span')) {
    const txt = directText(el)
    if (!txt || !ARABIC.test(txt) || !visible(el)) continue
    const s = getComputedStyle(el)
    const ls = s.letterSpacing
    arabicFaces.add(s.fontFamily.split(',')[0].trim())
    const problems = []
    if (ls !== 'normal' && Math.abs(parseFloat(ls)) > 0.01) problems.push('letter-spacing ' + ls)
    if (s.fontStyle === 'italic') problems.push('synthetic italic')
    if (s.textTransform === 'uppercase') problems.push('uppercase')
    const lh = parseFloat(s.lineHeight), fs = parseFloat(s.fontSize)
    if (lh && fs && lh / fs < 1.2) problems.push('line-height ' + (lh / fs).toFixed(2))
    if (problems.length) arabicType.push({ el: label(el), problems })
  }

  /* §5.6 fonts */
  const fonts = { status: document.fonts.status, faces: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family) }

  const cls = (window.__clsEntries || []).reduce((a, e) => a + e, 0)
  return {
    url: location.pathname, dir: document.documentElement.dir || getComputedStyle(document.body).direction,
    pageHScroll, offscreen: offscreen.slice(0, 30), offscreenCount: offscreen.length,
    clippedText: clippedText.slice(0, 30), clippedTextCount: clippedText.length,
    contrast: contrast.slice(0, 40), contrastCount: contrast.length,
    unnamed: unnamed.slice(0, 40), unnamedCount: unnamed.length,
    small: small.slice(0, 40), smallCount: small.length,
    covered: covered.slice(0, 20), coveredCount: covered.length,
    arabicType: arabicType.slice(0, 30), arabicTypeCount: arabicType.length, arabicFaces: [...arabicFaces],
    fonts, cls: Math.round(cls * 10000) / 10000, clsSources: (window.__clsSources || []).slice(0, 12), interactiveCount: interactive.length,
  }
})()
