/* =========================================================
   The question.

   Three things here are easy to get wrong and are therefore
   explicit:

   1. The composer gate reads `acceptsNewAnswers`. Reaching
      maxAnswers does not move the status, so a status-derived
      gate leaves a composer that accepts text and then 400s.
      Replies are gated on lock/closed ONLY — a reanswer never
      counts toward the cap.
   2. "Top" / "Newest" is a derived RENDER order, never a sort of
      the paginated array: the list is keyset-free offset paging on
      createdAt ASC, and re-sorting the source array desynchronises
      the page counter. (There is no accepted answer any more.)
   3. `question.answers` is trusted over `answers.length`.
      Answers whose authors the question author has restricted
      are hidden from other viewers, so the two legitimately
      disagree.
   ========================================================= */
import React from 'react'
import { useTranslation } from 'react-i18next'
import { useGateText } from '@/features/qna/components/useGateText'
import { RefreshControl, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { FlashList, type FlashListRef } from '@shopify/flash-list'
import * as Clipboard from '@/shared/device/clipboard'
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api, errorText, isNotFound } from '@/shared/api'
import { useAuth, useAuthGate } from '@/shared/session/AuthContext'
import { useAsync, useEvent } from '@/shared/hooks/useAsync'
import { usePaged } from '@/shared/hooks/usePaged'
import { useTheme } from '@/shared/theme/ThemeProvider'
import { setback, shape, space } from '@/shared/theme/tokens'
import {
  ActionSheet, Chip, ConfirmSheet, Header, ListFooter, Screen, Text, Touchable,
  useSheetState, toast,
} from '@/shared/ui'
import { qna } from '@/features/qna/components/api'
import { AnswerCard } from '@/features/qna/components/AnswerCard'
import { AnswerComposerBar } from '@/features/qna/components/AnswerComposerBar'
import { CollectionPickerSheet } from '@/features/qna/components/CollectionPickerSheet'
import { emitQna, useQnaEvent } from '@/features/qna/components/events'
import {
  canManageAnswer, canManageQuestion, canRemoveAnswer, composerGate, recomputeAcceptsNewAnswers,
} from '@/features/qna/components/gate'
import { MediaLightbox, openInApp, openSourceInApp, type LightboxItem } from '@/features/qna/components/MediaLightbox'
import { QuestionHero } from '@/features/qna/components/QuestionHero'
import {
  ConnectionDot, GateBanner, QnaEmptyState, QnaErrorView, QnaSkeletons,
} from '@/features/qna/components/QnaState'
import { ReportSheet } from '@/features/qna/components/ReportSheet'
import { qnaHref } from '@/features/qna/components/routes'
import { sendQuestionToChat, useQuestionShare } from '@/features/qna/components/share'
import { toQuestion, type AnswerView, type QuestionView } from '@/features/qna/components/types'
import { useAnswerActions } from '@/features/qna/components/useAnswerActions'
import { useQuestionRealtime } from '@/features/qna/components/useQuestionRealtime'
import { useQuestionSave } from '@/features/qna/components/useQuestionSave'
import { sortAnswers, type AnswerSort } from '@/features/qna/lib/qnaView'
import { notePostDeleted } from '@/features/feeds/components/postTombstones'

const REPLY_PAGE = 50
const MAX_DEEPLINK_PAGES = 5

type Row =
  | { key: string; kind: 'answersHeader' }
  | { key: string; kind: 'answer'; answer: AnswerView }
  | { key: string; kind: 'empty' }

/* FlashList's recycle pools are keyed by item type (RenderStackManager holds
   `recycleKeyPools` per type and recycles a key when the type changes). With
   four row shapes and no getItemType they all share one pool, so scrolling
   past a group header hands its React key to an AnswerCard and React tears
   the whole subtree down — gestures, media, reply list — instead of swapping
   props. Both live at module scope; renderItem is compared by identity too. */
const keyExtractor = (r: Row) => r.key
const getItemType = (r: Row) => r.kind

export default function QuestionScreen() {
  const t = useTheme()
  const { t: tr } = useTranslation()
  const gateText = useGateText()
  const c = t.colors
  const router = useRouter()
  const navigation = useNavigation()
  const insets = useSafeAreaInsets()
  const gate = useAuthGate()
  const { user } = useAuth()
  const params = useLocalSearchParams<{ id: string; answer?: string; focus?: string }>()
  const id = params.id

  const listRef = React.useRef<FlashListRef<Row>>(null)
  const [scrolled, setScrolled] = React.useState(false)
  const [lightbox, setLightbox] = React.useState<LightboxItem | null>(null)
  const [deleted, setDeleted] = React.useState(false)
  const [pulseId, setPulseId] = React.useState<string | null>(null)
  const [newAnswers, setNewAnswers] = React.useState(0)
  const [sort, setSort] = React.useState<AnswerSort>('top')

  /* An unhydrated path param produces 400 TYPE_MISMATCH with
     details.hint 'frontend_path_param_unhydrated' — a client bug, so guard
     rather than let it become a user-facing error. */
  const question = useAsync<QuestionView>(() => qna.get(id), { enabled: !!id, deps: [id] })
  /* `sort` is applied by the server across pages (QNA_V2 §2) and re-asserted client-side on the loaded rows. */
  const answers = usePaged<AnswerView>(
    ({ page, pageSize, signal }) => qna.answers(id, { page, size: pageSize, sort, signal }),
    { mode: 'page', pageSize: 20, enabled: !!id, deps: [id, sort] },
  )

  const q = question.data
  const share = useQuestionShare(id, q?.title)

  /* ---- replies (lazy, per thread root) ---- */
  const [replies, setReplies] = React.useState<Record<string, AnswerView[]>>({})
  const [replyPage, setReplyPage] = React.useState<Record<string, number>>({})
  const [replyDone, setReplyDone] = React.useState<Record<string, boolean>>({})
  const [replyLoading, setReplyLoading] = React.useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set())
  const expandedRef = React.useRef(expanded)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref: `expandedRef` is refreshed during render so callbacks read the newest value without being re-created
  expandedRef.current = expanded

  const loadReplies = React.useCallback(async (rootId: string, reset = false) => {
    if (!id) return
    const page = reset ? 0 : (replyPage[rootId] ?? 0)
    setReplyLoading(p => ({ ...p, [rootId]: true }))
    try {
      const rows = await qna.reanswers(id, rootId, { page, size: REPLY_PAGE })
      setReplies(p => {
        const prev = reset ? [] : (p[rootId] ?? [])
        const seen = new Set(prev.map(r => r.id))
        return { ...p, [rootId]: [...prev, ...rows.filter(r => !seen.has(r.id))] }
      })
      setReplyPage(p => ({ ...p, [rootId]: page + 1 }))
      setReplyDone(p => ({ ...p, [rootId]: rows.length < REPLY_PAGE }))
    } catch (e: any) {
      toast.error(errorText(e))
      setReplyDone(p => ({ ...p, [rootId]: true }))
    } finally {
      setReplyLoading(p => ({ ...p, [rootId]: false }))
    }
  }, [id, replyPage])

  const expandReplies = (rootId: string) => {
    setExpanded(prev => new Set(prev).add(rootId))
    if (!replies[rootId]) void loadReplies(rootId, true)
  }

  /* ---- realtime ---- */
  const connection = useQuestionRealtime(id, {
    setQuestion: question.setData,
    setAnswers: answers.setItems,
    setReplies,
    setShares: share.setShares,
    expandedRoots: expandedRef,
    onQuestionDeleted: () => setDeleted(true),
    onNewAnswer: () => setNewAnswers(n => n + 1),
    onReconcile: () => {
      void question.refresh()
      void answers.refresh()
      for (const rootId of expandedRef.current) void loadReplies(rootId, true)
    },
  })

  /* ---- actions ---- */
  const patchAnswer = React.useCallback((answerId: string, parentAnswerId: string | null, fn: (a: AnswerView) => AnswerView) => {
    if (parentAnswerId) {
      setReplies(p => {
        const list = p[parentAnswerId]
        if (!list) return p
        return { ...p, [parentAnswerId]: list.map(r => (r.id === answerId ? fn(r) : r)) }
      })
      return
    }
    answers.setItems(prev => prev.map(a => (a.id === answerId ? fn(a) : a)))
  }, [answers.setItems]) // eslint-disable-line react-hooks/exhaustive-deps

  /* Rows this page has already dropped (and settled the counters for) — so the
     `answer:deleted` echo of its OWN delete is not applied a second time. */
  const removedHere = React.useRef(new Set<string>())

  const removeAnswerLocal = React.useCallback((answerId: string, parentAnswerId: string | null) => {
    removedHere.current.add(answerId)
    if (parentAnswerId) {
      setReplies(p => {
        const list = p[parentAnswerId]
        if (!list) return p
        return { ...p, [parentAnswerId]: list.filter(r => r.id !== answerId) }
      })
      return
    }
    answers.remove(answerId)
    setReplies(p => {
      if (!(answerId in p)) return p
      const { [answerId]: _gone, ...rest } = p
      return rest
    })
  }, [answers.remove]) // eslint-disable-line react-hooks/exhaustive-deps

  const patchQuestion = React.useCallback((fn: (v: QuestionView) => QuestionView) => {
    question.setData(prev => (prev ? fn(prev) : prev))
  }, [question.setData]) // eslint-disable-line react-hooks/exhaustive-deps

  const actions = useAnswerActions(id, { patchAnswer, removeAnswer: removeAnswerLocal, patchQuestion })
  const { cooldown: saveCooldown, toggle: toggleSave, save: saveInto } = useQuestionSave(
    (_id, fn) => patchQuestion(fn),
  )

  /* ---- the composer hands its result back; SSE never will ---- */
  useQnaEvent('answer:created', ({ questionId, answer }) => {
    if (questionId !== id) return
    if (answer.parentAnswerId) {
      const root = answer.parentAnswerId
      setReplies(p => (p[root] ? { ...p, [root]: [...p[root], answer] } : p))
      answers.setItems(prev => prev.map(a => (a.id === root ? { ...a, replyCount: a.replyCount + 1 } : a)))
      return
    }
    answers.setItems(prev => (prev.some(a => a.id === answer.id) ? prev : [...prev, answer]))
    patchQuestion(prev => {
      const count = prev.answers + 1
      return {
        ...prev,
        answers: count,
        status: prev.status === 'OPEN' ? 'ANSWERED' : prev.status,
        acceptsNewAnswers: prev.answersLocked ? false : prev.maxAnswers == null || count < prev.maxAnswers,
      }
    })
  })

  useQnaEvent('answer:updated', ({ questionId, answer }) => {
    if (questionId !== id) return
    patchAnswer(answer.id, answer.parentAnswerId, prev => ({ ...answer, myReaction: prev.myReaction, _liked: prev._liked }))
  })

  useQnaEvent('question:updated', updated => {
    if (updated.id !== id) return
    question.setData(prev => (prev ? { ...prev, ...updated, saved: prev.saved } : updated))
  })

  /* An answer or reply deleted on ANOTHER screen (the thread page, the answer
     editor). Your own deletes are actor-skipped on SSE, so this is the only
     word this page gets. A count is lowered only when this page still held the
     row (or, for a reply, has not loaded the thread) — if an SSE delete got
     here first, the row is already gone and so is the count. */
  useQnaEvent('answer:deleted', ({ questionId, answerId, parentAnswerId }) => {
    if (questionId !== id || removedHere.current.has(answerId)) return
    if (parentAnswerId) {
      const loaded = replies[parentAnswerId]
      const held = !loaded || loaded.some(r => r.id === answerId)
      removeAnswerLocal(answerId, parentAnswerId)
      if (held) patchAnswer(parentAnswerId, null, a => ({ ...a, replyCount: Math.max(0, a.replyCount - 1) }))
      return
    }
    const held = answers.items.some(a => a.id === answerId)
    removeAnswerLocal(answerId, null)
    if (!held) return
    patchQuestion(prev => {
      const count = Math.max(0, prev.answers - 1)
      const next: QuestionView = { ...prev, answers: count, status: count === 0 && prev.status === 'ANSWERED' ? 'OPEN' : prev.status }
      return { ...next, acceptsNewAnswers: recomputeAcceptsNewAnswers(next) }
    })
  })

  /* Leaving a deleted question: back to wherever it was opened from (that list
     has already dropped it, through the tombstone or `question:deleted`), or
     the Q&A home when this was the first screen — a deep link. */
  const leaveDeleted = useEvent(() => {
    if (router.canGoBack()) router.back()
    else router.replace(qnaHref.home())
  })
  const deletedHere = React.useRef(false)
  const leaveOnFocus = React.useRef(false)

  /* Deleted from the editor or the answer settings stacked above this page:
     show it as gone at once, and leave as soon as this page is back on top —
     the editor's own back() lands here first, and staying would leave a dead
     question in the back stack. */
  useQnaEvent('question:deleted', ({ id: goneId }) => {
    if (goneId !== id || deletedHere.current) return
    setDeleted(true)
    if (navigation.isFocused()) leaveDeleted()
    else leaveOnFocus.current = true
  })
  useFocusEffect(React.useCallback(() => {
    if (!leaveOnFocus.current) return
    leaveOnFocus.current = false
    leaveDeleted()
  }, [leaveDeleted]))

  /* ---- ?focus=1 opens the composer straight away ---- */
  const focusDone = React.useRef(false)
  React.useEffect(() => {
    if (params.focus !== '1' || focusDone.current || !q) return
    focusDone.current = true
    if (composerGate(q, user, 'ANSWER', gate === 'allow').open) router.push(qnaHref.compose(id))
  }, [params.focus, q, user, gate, id, router])

  /* ---- sheets ---- */
  const headerMenu = useSheetState()
  const answerMenu = useSheetState<AnswerView>()
  const collections = useSheetState()
  const reportQuestion = useSheetState()
  const reportAnswer = useSheetState<AnswerView>()
  const confirmDeleteQuestion = useSheetState()
  const confirmDeleteAnswer = useSheetState<AnswerView>()
  const confirmBlock = useSheetState<AnswerView>()
  const [busy, setBusy] = React.useState(false)

  const isAuthor = canManageQuestion(user, q ?? null)
  const canManage = canManageQuestion(user, q)
  const answerGate = composerGate(q, user, 'ANSWER', gate === 'allow')
  const replyGate = composerGate(q, user, 'REPLY', gate === 'allow')

  const toggleLock = async () => {
    if (!q) return
    try {
      const raw = q.answersLocked ? await qna.unlockAnswers(q.id) : await qna.lockAnswers(q.id)
      question.setData(toQuestion(raw))
      toast.ok(q.answersLocked ? 'Answers unlocked' : 'Answers locked')
    } catch (e: any) { toast.error(errorText(e)) }
  }

  const doDeleteQuestion = async () => {
    if (!q) return
    setBusy(true)
    try {
      /* A 404 means it is already gone — the outcome asked for, not an error. */
      try { await qna.remove(q.id) } catch (e: any) { if (!isNotFound(e)) throw e }
      deletedHere.current = true
      notePostDeleted(q.id)
      emitQna('question:deleted', { id: q.id })
      confirmDeleteQuestion.close()
      leaveDeleted()
    } catch (e: any) { toast.error(errorText(e)) } finally { setBusy(false) }
  }

  const doDeleteAnswer = async () => {
    const a = confirmDeleteAnswer.payload
    if (!a) return
    setBusy(true)
    const ok = await actions.removeAnswerRow(a)
    setBusy(false)
    if (ok) confirmDeleteAnswer.close()
  }

  const doBlock = async () => {
    const a = confirmBlock.payload
    if (!a) return
    setBusy(true)
    try {
      await api.users.block(a.author)
      answers.setItems(prev => prev.filter(x => x.author !== a.author))
      setReplies(p => {
        const out: Record<string, AnswerView[]> = {}
        for (const k of Object.keys(p)) out[k] = p[k].filter(r => r.author !== a.author)
        return out
      })
      confirmBlock.close()
      toast.ok(tr('qna.blockDone'))
    } catch (e: any) { toast.error(errorText(e)) } finally { setBusy(false) }
  }

  /* ---- render rows ---- */
  const rows = React.useMemo<Row[]>(() => {
    const out: Row[] = []
    /* usePaged's dedupe only covers rows IT loaded. An answer inserted via
       setItems (SSE, composer hand-back) is legitimately re-delivered by a
       later page, and a duplicate key is a hard crash in FlashList. */
    const seen = new Set<string>()
    const uniq = answers.items.filter(a => !seen.has(a.id) && (seen.add(a.id), true))
    out.push({ key: 'answers-header', kind: 'answersHeader' })
    for (const a of sortAnswers(uniq, sort)) out.push({ key: a.id, kind: 'answer', answer: a })
    if (!answers.items.length && !answers.loading) out.push({ key: 'empty', kind: 'empty' })
    return out
  }, [answers.items, answers.loading, sort])

  /* ---- deep link to one answer ----
     The index has to come from the RENDER order, not from `answers.items`:
     the sort re-orders rows, so the two disagree as soon as it is "Top". */
  const deepLinkDone = React.useRef(false)
  const deepLinkPages = React.useRef(0)
  React.useEffect(() => {
    const target = params.answer
    if (!target || deepLinkDone.current || answers.loading) return
    const idx = rows.findIndex(r => r.kind === 'answer' && r.answer.id === target)
    if (idx >= 0) {
      deepLinkDone.current = true
      setTimeout(() => listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.2 }), 260)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- derives local state from [params.answer, rows, answers.loading, answers.done]; the update must follow that change, so it runs in the effect
      setPulseId(target)
      setTimeout(() => setPulseId(null), 1200)
      return
    }
    /* Not on this page. Keep paging a bounded number of times, then give up
       silently — the id may belong to a reanswer, which never appears here. */
    if (answers.done || deepLinkPages.current >= MAX_DEEPLINK_PAGES) { deepLinkDone.current = true; return }
    deepLinkPages.current += 1
    answers.loadMore()
  }, [params.answer, rows, answers.loading, answers.done]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- row plumbing ----
     FlashList's ViewHolder memo compares renderItem AND extraData by
     identity (ViewHolder.js: children are memoized on
     [item, extraData, target, renderItem]). A renderItem arrow or a freshly
     built extraData object therefore re-renders EVERY mounted cell on every
     screen render — and this screen re-renders on every realtime frame. Both
     are memoized here, over scalars: `actions` and the gates are rebuilt each
     render, so their stable members are destructured out first. */
  const { toggleLike, likeCooldown } = actions
  const answerOpen = answerGate.open
  const answerCopy = gateText(answerGate, q?.maxAnswers)
  const replyOpen = replyGate.open
  const expand = useEvent((rootId: string) => expandReplies(rootId))
  const fetchMoreReplies = useEvent((rootId: string) => { void loadReplies(rootId) })

  const extraData = React.useMemo(
    () => ({ pulseId, expanded, replies, replyLoading, replyDone, cooldown: likeCooldown }),
    [pulseId, expanded, replies, replyLoading, replyDone, likeCooldown],
  )

  const renderItem = React.useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'answersHeader') {
      return (
        <View style={[styles.sectionHeader, { borderBottomColor: c.separator, backgroundColor: c.bg }]}>
          <Text variant="subhead" weight="700" align="ui" style={styles.flex}>{tr('qna.answersHeader', { count: q?.answers ?? 0 })}</Text>
          <Chip label={tr('qna.sortTop')} size="sm" selected={sort === 'top'} onPress={() => setSort('top')} accessibilityLabel={tr('qna.sortTopA11y')} />
          <Chip label={tr('qna.sortNewest')} size="sm" selected={sort === 'newest'} onPress={() => setSort('newest')} accessibilityLabel={tr('qna.sortNewestA11y')} />
        </View>
      )
    }
    if (item.kind === 'empty') {
      return (
        <QnaEmptyState
          compact
          glyph="comment"
          title={tr('qna.noAnswersTitle')}
          body={answerOpen ? tr('qna.empty2.beFirst') : answerCopy}
          actionLabel={answerOpen ? tr('qna.empty2.writeAnswerAction') : undefined}
          onAction={() => router.push(qnaHref.compose(id))}
        />
      )
    }

    const a = item.answer
    return (
      <AnswerCard
        answer={a}
        canReply={replyOpen}
        expandedReplies={expanded.has(a.id)}
        replies={replies[a.id] ?? []}
        repliesLoading={!!replyLoading[a.id]}
        repliesDone={!!replyDone[a.id]}
        likeCooldown={likeCooldown}
        highlighted={pulseId === a.id}
        highlightedReplyId={pulseId}
        onLike={next => toggleLike(a, next)}
        onReply={() => router.push(qnaHref.compose(id, { parentAnswerId: a.id, replyToHandle: a._author.handle }))}
        onOverflow={() => answerMenu.open(a)}
        onExpandReplies={() => expand(a.id)}
        onLoadMoreReplies={() => fetchMoreReplies(a.id)}
        onAuthorPress={userId => router.push(qnaHref.user(userId))}
        onOpenLink={url => { void openInApp(url) }}
        onMediaPress={() => a.mediaUrl && a.mediaType && setLightbox({ url: a.mediaUrl, kind: a.mediaType })}
        onSourcePress={s => openSourceInApp(s)}
        onAttachmentPress={att => {
          if ((att.mediaType === 'IMAGE' || att.mediaType === 'VIDEO') && att.url) {
            setLightbox({ url: att.url, kind: att.mediaType, caption: att.caption })
          } else if (att.url) void openInApp(att.url, { name: att.name, mime: att.mime, size: att.size })
        }}
        onReplyTo={r => router.push(qnaHref.compose(id, {
          /* parentAnswerId stays the THREAD ROOT: the server hoists a
             reply-to-a-reply to a sibling anyway and records the real
             target in replyToAnswerId. */
          parentAnswerId: a.id,
          replyToAnswerId: r.id,
          replyToHandle: r._author.handle,
        }))}
        onReplyOverflow={r => answerMenu.open(r)}
      />
    )
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    c, q, id, router, user, canManage, answerOpen, answerCopy, replyOpen, tr,
    toggleLike, likeCooldown, sort,
    expanded, replies, replyLoading, replyDone, pulseId,
    /* `answerMenu.open`, not `answerMenu`: useSheetState returns a fresh
       object literal every render, and depending on it would move renderItem
       on every render — the exact thing this useCallback exists to stop. */
    answerMenu.open, setLightbox, expand, fetchMoreReplies,
  ])

  /* The header is a ViewHolder too, and it is the heaviest thing on the
     screen — hero plate, avatar, tags, metric row. A freshly-built element
     re-renders all of it on every realtime frame, so it is memoized over the
     values it actually reads. */
  const listHeader = React.useMemo(() => (q ? (
    <View>
      <QuestionHero
        question={q}
        isAuthor={isAuthor}
        shares={share.shares}
        saveCooldown={saveCooldown}
        canAnswer={answerOpen}
        onSave={() => toggleSave(q, { undo: true })}
        onLongPressSave={collections.open}
        onShare={share.shareNow}
        onAnswer={() => router.push(qnaHref.compose(id))}
        onMore={headerMenu.open}
        onEdit={() => router.push(qnaHref.edit(id))}
        onManage={() => router.push(qnaHref.manage(id))}
        onAuthorPress={() => router.push(qnaHref.user(q.author))}
        onTagPress={tag => router.push(qnaHref.tag(tag))}
        onMentionPress={handle => router.push(qnaHref.userByHandle(handle))}
      />
      {!answerOpen && answerGate.reason ? (
        <GateBanner reason={answerGate.reason} copy={answerCopy} maxAnswers={q.maxAnswers} />
      ) : null}
      {answers.error && !answers.items.length ? (
        <QnaErrorView error={answers.error} variant="inline" onRetry={answers.reload} />
      ) : null}
    </View>
  ) : null), [
    q, isAuthor, share.shares, share.shareNow, saveCooldown, answerOpen, answerCopy,
    answerGate.reason, toggleSave, collections.open, headerMenu.open, router, id,
    answers.error, answers.items.length, answers.reload,
  ])

  /* Two states, sixty frames a second: the ref guard keeps the setState to
     the two moments the boolean actually flips. */
  const scrolledRef = React.useRef(false)
  const onScroll = useEvent((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = e.nativeEvent.contentOffset.y > 60
    if (next === scrolledRef.current) return
    scrolledRef.current = next
    setScrolled(next)
  })

  if (deleted) {
    return (
      <Screen edges={['top']}>
        <Header back title={tr('qna.question')} />
        <QnaErrorView
          error={{ status: 404, code: 'QUESTION_NOT_FOUND' }}
          onBack={() => router.replace(qnaHref.home())}
        />
      </Screen>
    )
  }

  if (question.loading) {
    return (
      <Screen edges={['top']}>
        <Header back title={tr('qna.question')} />
        <QnaSkeletons kind="hero" count={3} />
      </Screen>
    )
  }

  if (question.error || !q) {
    return (
      <Screen edges={['top']}>
        <Header back title={tr('qna.question')} />
        <QnaErrorView
          error={question.error ?? { status: 404, code: 'QUESTION_NOT_FOUND' }}
          onRetry={isNotFound(question.error) ? undefined : question.reload}
          onBack={() => router.replace(qnaHref.home())}
        />
      </Screen>
    )
  }


  return (
    <Screen edges={['top']}>
      <Header
        back
        title={scrolled ? q.title : undefined}
        border={scrolled}
        actions={[
          { icon: 'share', onPress: share.shareNow, label: 'Share question' },
          { icon: 'more', onPress: headerMenu.open, label: 'More options' },
        ]}
      />
      {/* The dot rides the header's trailing edge: it is status, not an
          action, so it must not be a tappable slot. */}
      <View style={[styles.dotDock, { top: insets.top + 23, end: 92 }]} pointerEvents="none">
        <ConnectionDot state={connection} />
      </View>

      <FlashList
        ref={listRef}
        data={rows}
        keyExtractor={keyExtractor}
        getItemType={getItemType}
        extraData={extraData}
        /* AnswerCard is the tallest cell in QnA (body + media + vote rail +
           inline replies) — the platform's 250 default is under ONE cell, so a
           fling showed blanks the question list (500) never does. */
        drawDistance={600}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onEndReached={answers.loadMore}
        onEndReachedThreshold={0.6}
        contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
        refreshControl={
          <RefreshControl
            refreshing={question.refreshing || answers.refreshing}
            onRefresh={() => {
              /* Collapse threads we can no longer verify; the reply pages are
                 refetched only for the ones still open. */
              setExpanded(new Set())
              setReplies({})
              setReplyPage({})
              setReplyDone({})
              void question.refresh()
              void answers.refresh()
            }}
            tintColor={c.textMuted}
            colors={[c.accent]}
            progressBackgroundColor={c.surface}
          />
        }
        ListHeaderComponent={listHeader}
        ListFooterComponent={
          answers.items.length ? (
            <ListFooter
              loading={answers.loadingMore}
              error={answers.error && answers.items.length ? answers.error : null}
              onRetry={answers.loadMore}
              done={answers.done}
              doneLabel="That is every answer"
            />
          ) : null
        }
        renderItem={renderItem}
      />

      {newAnswers > 0 ? (
        <Touchable
          onPress={() => { setNewAnswers(0); listRef.current?.scrollToEnd({ animated: true }) }}
          feedback="scale"
          haptic="light"
          /* No shadow — QELAT separates with a drawn rule, never a drop
             shadow (DESIGN.md §8.2). */
          style={[styles.newPill, { top: 8, backgroundColor: c.accent, borderColor: c.accentPressed, borderWidth: 1 }]}
        >
          <Text variant="footnote" weight="600" color={c.textOnAccent}>
            {newAnswers} new {newAnswers === 1 ? 'answer' : 'answers'}
          </Text>
        </Touchable>
      ) : null}

      <AnswerComposerBar
        avatarUri={user?.profileImage}
        avatarName={user?.displayName}
        avatarSeed={user?.id}
        placeholder={tr('qna.writeAnswer')}
        gate={answerGate}
        onPress={() => router.push(qnaHref.compose(id))}
        onAttachMedia={() => router.push(qnaHref.compose(id, { attach: 'media' }))}
        onAttachVoice={() => router.push(qnaHref.compose(id, { attach: 'voice' }))}
        onSignIn={() => router.push(qnaHref.signIn())}
      />

      <MediaLightbox item={lightbox} onClose={() => setLightbox(null)} />

      <ActionSheet
        visible={headerMenu.visible}
        onClose={headerMenu.close}
        actions={[
          { label: tr('qna.menu.editQuestion'), icon: 'edit', hidden: !canManage, onPress: () => router.push(qnaHref.edit(id)) },
          { label: tr('qna.menu.answerSettings'), icon: 'settings', hidden: !canManage, onPress: () => router.push(qnaHref.manage(id)) },
          {
            label: q.answersLocked ? tr('qna.menu.unlockAnswers') : tr('qna.menu.lockAnswers'),
            icon: q.answersLocked ? 'unlock' : 'lock',
            hidden: !canManage,
            onPress: () => void toggleLock(),
          },
          { label: tr('qna.menu.copyLink'), icon: 'link', onPress: () => void share.copyLink() },
          { label: tr('qna.menu.sendInMessage'), icon: 'chat', onPress: () => void sendQuestionToChat(router, id, q.title) },
          { label: tr('qna.menu.share'), icon: 'share', onPress: () => void share.shareNow() },
          {
            label: tr('qna.menu.shareToStory'),
            icon: 'add',
            /* A question has no media of its own, so the frame is the card the
               composer draws from the title — LinkCard falls back to the link
               glyph when there is no thumb. */
            onPress: () => {
              headerMenu.close()
              setTimeout(() => router.push({
                pathname: '/story/compose',
                params: { linkType: 'LINKED_QNA', mediaUrl: '', thumbnailUrl: '', title: q.title || tr('qna.aQuestion') },
              } as any), 90)
            },
          },
          {
            label: 'Report',
            icon: 'flag',
            destructive: true,
            /* Hidden on your own question and while signed out — an action the
               server would refuse is absent, not disabled. */
            hidden: !user || q.author === user.id,
            onPress: reportQuestion.open,
          },
          {
            label: 'Delete question',
            icon: 'trash',
            destructive: true,
            hidden: !canManage,
            onPress: confirmDeleteQuestion.open,
          },
        ]}
      />

      <ActionSheet
        visible={answerMenu.visible}
        onClose={answerMenu.close}
        actions={[
          {
            label: tr('qna.reply'),
            icon: 'reply',
            hidden: !replyGate.open,
            onPress: () => {
              const a = answerMenu.payload
              if (!a) return
              /* parentAnswerId stays the THREAD ROOT — the server hoists a
                 reply-to-a-reply to a sibling anyway. */
              router.push(qnaHref.compose(id, {
                parentAnswerId: a.parentAnswerId ?? a.id,
                replyToAnswerId: a.parentAnswerId ? a.id : undefined,
                replyToHandle: a._author.handle,
              }))
            },
          },
          /* Second entry on every menu in the app — post, reel, research and
             here — so the always-available action sits in one place. */
          {
            label: tr('qna.menu.copyText'),
            icon: 'copy',
            onPress: async () => {
              if (!answerMenu.payload) return
              await Clipboard.setStringAsync(answerMenu.payload.body)
              toast.ok(tr('qna.copied'))
            },
          },
          {
            label: answerMenu.payload?.parentAnswerId ? tr('qna.menu.editReply') : tr('qna.menu.editAnswer'),
            icon: 'edit',
            hidden: !canManageAnswer(user, q, answerMenu.payload?.author),
            onPress: () => answerMenu.payload && router.push(
              qnaHref.editAnswer(id, answerMenu.payload.id, answerMenu.payload.parentAnswerId),
            ),
          },
          {
            label: tr('qna.menu.manageSources'),
            icon: 'cite',
            hidden: !canManageAnswer(user, q, answerMenu.payload?.author) || !!answerMenu.payload?.parentAnswerId,
            onPress: () => answerMenu.payload && router.push(qnaHref.sources(id, answerMenu.payload.id)),
          },
          {
            label: tr('qna.menu.manageFiles'),
            icon: 'attachment',
            hidden: !canManageAnswer(user, q, answerMenu.payload?.author) || !!answerMenu.payload?.parentAnswerId,
            onPress: () => answerMenu.payload && router.push(qnaHref.files(id, answerMenu.payload.id)),
          },
          {
            label: tr('qna.menu.openThread'),
            icon: 'comment',
            hidden: !!answerMenu.payload?.parentAnswerId,
            onPress: () => answerMenu.payload && router.push(qnaHref.thread(id, answerMenu.payload.id)),
          },
          {
            label: 'Report',
            icon: 'flag',
            destructive: true,
            hidden: !user || answerMenu.payload?.author === user.id,
            onPress: () => answerMenu.payload && reportAnswer.open(answerMenu.payload),
          },
          {
            label: tr('qna.menu.blockUser'),
            icon: 'block',
            destructive: true,
            hidden: answerMenu.payload?.author === user?.id,
            onPress: () => answerMenu.payload && confirmBlock.open(answerMenu.payload),
          },
          {
            label: answerMenu.payload?.parentAnswerId ? tr('qna.menu.deleteReply') : tr('qna.menu.deleteAnswer'),
            icon: 'trash',
            destructive: true,
            hidden: !canRemoveAnswer(user, q, answerMenu.payload?.author),
            onPress: () => answerMenu.payload && confirmDeleteAnswer.open(answerMenu.payload),
          },
        ]}
      />

      <CollectionPickerSheet
        visible={collections.visible}
        onClose={collections.close}
        onPick={name => void saveInto(q, name)}
      />

      <ReportSheet visible={reportQuestion.visible} onClose={reportQuestion.close} targetType="QUESTION" targetId={id} />
      <ReportSheet
        visible={reportAnswer.visible}
        onClose={reportAnswer.close}
        targetType="ANSWER"
        targetId={reportAnswer.payload?.id ?? null}
      />

      <ConfirmSheet
        visible={confirmDeleteQuestion.visible}
        onClose={confirmDeleteQuestion.close}
        title={tr('qna.deleteQuestionTitle')}
        message={tr('qna.deleteQuestionBody')}
        confirmLabel={tr('qna.delete')}
        destructive
        loading={busy}
        onConfirm={doDeleteQuestion}
      />

      <ConfirmSheet
        visible={confirmDeleteAnswer.visible}
        onClose={confirmDeleteAnswer.close}
        title={confirmDeleteAnswer.payload?.parentAnswerId ? tr('qna.deleteReplyTitle') : tr('qna.deleteAnswerTitle')}
        message={tr('qna.deleteAnswerBody')}
        confirmLabel={tr('qna.delete')}
        destructive
        loading={busy}
        onConfirm={doDeleteAnswer}
      />

      <ConfirmSheet
        visible={confirmBlock.visible}
        onClose={confirmBlock.close}
        title={tr('qna.blockTitle', { name: confirmBlock.payload?._author.full ?? tr('qna.blockThisPerson') })}
        message={tr('qna.blockBody')}
        confirmLabel={tr('qna.block')}
        destructive
        loading={busy}
        onConfirm={doBlock}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dotDock: { position: 'absolute' },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', gap: space.sm,
    paddingHorizontal: space.lg, minHeight: 48, paddingVertical: space.xs2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  /* "N new answers" — a text-bearing plate, so it takes the chip setback.
     Pills are only unread counters and LIVE badges (DESIGN.md §8.9). */
  newPill: {
    position: 'absolute', alignSelf: 'center',
    paddingHorizontal: space.md2, height: 32, ...setback(shape.chip), borderCurve: 'continuous',
    alignItems: 'center', justifyContent: 'center',
  },
})
