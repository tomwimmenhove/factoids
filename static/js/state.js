// The one mutable state object shared by all modules, plus a lookup into it.

export const state = {
  mode: 'add',
  currentEditId: null,
  debounceTimer: null,
  activeQuery: '',
  searchSeq: 0,
  controller: null,
  results: [],
  nextOffset: 0,
  hasMore: false,
  loadingMore: false,
  moreController: null,
  saving: false,
  pendingUploads: 0,
  pendingJump: false,
};

export function findResult(id) {
  return state.results.find((r) => String(r.id) === String(id));
}
