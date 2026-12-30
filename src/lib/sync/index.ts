// Wires the notebook into account sync. Other features add their own data with
// registerSyncKind (see engine.ts), e.g. reading-plan progress as kind 'plan'.
import { applySynced, subscribeUserData, syncList, type SyncedPart } from '../userdata';
import { initAccount, accountsAvailable } from './account';
import { registerSyncKind, startSync } from './engine';

export { registerSyncKind } from './engine';

export function initSync() {
  if (!accountsAvailable()) return;
  for (const part of ['highlight', 'note', 'bookmark', 'outline'] as SyncedPart[]) {
    registerSyncKind({
      kind: part,
      list: () => syncList(part),
      apply: (changes) => applySynced(part, changes),
      subscribe: subscribeUserData,
    });
  }
  startSync();
  void initAccount();
}
