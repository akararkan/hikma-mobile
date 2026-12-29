/* Contracts for suggested accounts (docs/suggestions/BRIEF.md §7). The server ranks; the app shows. */
import type { SuggestedAccount } from '../lib/suggestion'

export interface SuggestionPage {
  items: SuggestedAccount[]
  nextCursor: string | null
}

export interface SuggestionSettings {
  suggestMe: boolean
  followBack: boolean
  friendJoined: boolean
  weeklySuggestions: boolean
  popularPick: boolean
  quietStartHour: number
  quietEndHour: number
  timeZone: string | null
}

export interface SuggestionsGateway {
  /** People you may know. `refresh` rebuilds the server's cached list (pull to refresh). */
  people(opts?: { limit?: number; cursor?: string | null; refresh?: boolean }): Promise<SuggestionPage>
  /** Popular accounts, biggest first. */
  popular(opts?: { limit?: number; cursor?: string | null }): Promise<SuggestionPage>
  /** People who follow you and whom you do not follow. */
  followBack(opts?: { limit?: number; cursor?: string | null }): Promise<SuggestionPage>
  /** X (60 days) or "Don't suggest again" (forever). */
  dismiss(id: string, forever?: boolean): Promise<void>
  /** Undo a dismissal. */
  undoDismiss(id: string): Promise<void>
  /** "Clear my dismissed suggestions". Resolves the number cleared. */
  clearDismissals(): Promise<number>
  settings(): Promise<SuggestionSettings>
  updateSettings(patch: Partial<SuggestionSettings>): Promise<SuggestionSettings>
}

declare module '@/shared/api/registry' {
  interface Gateways {
    suggestions: SuggestionsGateway
  }
}
