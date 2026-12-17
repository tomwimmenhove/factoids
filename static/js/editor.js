// The add/edit dialog: opening, saving (add first, then delete the old version), deleting.

import { addFactoid, deleteFactoid } from './api.js';
import { openLoginTab } from './auth.js';
import { els } from './dom.js';
import { setStatusLoading, setStatusText } from './render.js';
import { refreshSearch } from './search.js';
import { findResult, state } from './state.js';
import { snippet } from './util.js';

let editor = null; // the text editor (js/text-editor.js), set by initEditor()
let initialText = ''; // what the dialog was opened with, to tell whether anything changed

function clearEditorError() {
  els.editorError.hidden = true;
  els.editorError.replaceChildren();
}

function showEditorError(error) {
  const message = document.createElement('span');
  message.textContent = error?.message || String(error);
  els.editorError.replaceChildren(message);

  if (error?.auth) {
    const loginBtn = document.createElement('button');
    loginBtn.type = 'button';
    loginBtn.className = 'link-btn';
    loginBtn.textContent = 'Log in (new tab)';
    loginBtn.addEventListener('click', openLoginTab);
    els.editorError.appendChild(loginBtn);
  }
  els.editorError.hidden = false;
}

function setSaving(on) {
  state.saving = on;
  els.saveBtn.disabled = on;
  els.cancelBtn.disabled = on;
  els.closeBtn.disabled = on;
  els.saveBtn.textContent = on ? 'Saving…' : 'Save';
}

function openEditor({ mode, id = null, text = '' }) {
  state.mode = mode;
  state.currentEditId = id;
  clearEditorError();
  els.editorId.value = id || '';
  initialText = text || '';
  els.editorTitle.textContent = mode === 'edit' ? 'Edit factoid' : 'Add factoid';
  els.editorSubtitle.textContent = mode === 'edit'
    ? 'Saving adds the new version first, then deletes the old one, so the replacement receives a fresh UUID.'
    : 'Create a new factoid in your personal store.';
  els.editorDialog.showModal();
  // Build the editor once the dialog is visible, so it always starts from a clean slate.
  editor.setText(initialText);
  editor.focus();
}

function closeEditor() {
  if (els.editorDialog.open) els.editorDialog.close();
}

// Is there text the user would lose by closing now? (Not for a new, still-empty note, or an
// edit that hasn't been changed.)
function hasUnsavedText() {
  return editor.getText().trim() !== initialText.trim();
}

function confirmDiscard() {
  return !hasUnsavedText() || confirm('Discard your changes?');
}

// Close requested by the user (Cancel, ×, Esc). Saving closes via closeEditor() directly.
function requestClose() {
  if (state.saving) return;
  if (confirmDiscard()) closeEditor();
}

async function saveEditor() {
  if (state.saving) return;

  if (state.pendingUploads > 0) {
    showEditorError(new Error('An image is still uploading. Wait for it to finish, then save.'));
    return;
  }

  const text = editor.getText().trim();
  if (!text) {
    editor.focus();
    return;
  }

  const isEdit = state.mode === 'edit' && Boolean(state.currentEditId);
  const oldId = state.currentEditId;

  setSaving(true);
  clearEditorError();

  // Add first. If it fails the dialog stays open with the text intact, and
  // for an edit the original is untouched.
  try {
    await addFactoid(text);
  } catch (error) {
    setSaving(false);
    showEditorError(error);
    return;
  }

  let deleteError = null;
  if (isEdit) {
    try {
      await deleteFactoid(oldId);
    } catch (error) {
      deleteError = error;
    }
  }

  setSaving(false);
  closeEditor();
  if (!isEdit) els.searchInput.focus();
  await refreshSearch();

  if (deleteError) {
    setStatusText(`Saved the new version, but could not delete the old one (${deleteError.message}). You may see a duplicate.`);
  }
}

async function handleDelete(id) {
  const item = findResult(id);
  const label = item ? snippet(item.text) : id;
  if (!confirm(`Delete this factoid?\n\n${label}`)) return;

  setStatusLoading('Deleting factoid…');

  try {
    await deleteFactoid(id);
    await refreshSearch();
  } catch (error) {
    setStatusText(`Delete failed: ${error.message}`);
  }
}

function handleEdit(id) {
  const item = findResult(id);
  openEditor({ mode: 'edit', id, text: item?.text || '' });
}

export function initEditor(textEditor) {
  editor = textEditor;

  // Runs however the dialog closes (buttons, Esc), so state never goes stale.
  els.editorDialog.addEventListener('close', () => {
    state.currentEditId = null;
    state.mode = 'add';
    els.editorForm.reset();
    clearEditorError();
  });

  // Esc: not while saving, and ask first if there is text that would be lost.
  els.editorDialog.addEventListener('cancel', (event) => {
    if (state.saving || !confirmDiscard()) event.preventDefault();
  });

  els.addBtn.addEventListener('click', () => openEditor({ mode: 'add' }));
  els.cancelBtn.addEventListener('click', requestClose);
  els.closeBtn.addEventListener('click', requestClose);

  els.editorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    await saveEditor();
  });

  // Ctrl+Enter (Cmd+Enter on macOS) saves from anywhere inside the dialog.
  els.editorDialog.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      saveEditor();
    }
  });

  els.results.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, id } = target.dataset;
    if (!id) return;
    if (action === 'delete') await handleDelete(id);
    if (action === 'edit') handleEdit(id);
  });
}
