/* Tiny open/close store for the Create hub, so any screen (the "+" on your profile, the FAB, an empty state)
   can open the ONE hub sheet without owning one. */
import { requireAccount } from '@/shared/session/gatePort'

let visible = false
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }
export const hubStore = {
  isOpen: () => visible,
  /* A guest never gets the hub: the gate sheet opens instead (docs/guest). Members pass straight through. */
  open() { if (!visible && requireAccount('create', null)) { visible = true; emit() } },
  close() { if (visible) { visible = false; emit() } },
  subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb) } },
}
export const openCreateHub = () => hubStore.open()
