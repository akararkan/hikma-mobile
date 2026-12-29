/* The hub's open/close store lives in shared/navigation (so the FAB and any screen can open it without importing
   a feature); re-exported here for the create feature's own use. */
export { hubStore, openCreateHub } from '@/shared/navigation/createHubStore'
