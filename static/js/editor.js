// The add/edit dialog: opening, saving (add first, then delete the old version), deleting.

import { addFactoid, deleteFactoid } from './api.js';
import { openLoginTab } from './auth.js';
import { els } from './dom.js';
import { setStatusLoading, setStatusText } from './render.js';
import { refreshSearch } from './search.js';
import { findResult, state } from './state.js';
import { snippet } from './util.js';

let editor = null; // the text editor (js/text-editor.js), set by initEditor()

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
  editor.setText(text || '');
  els.editorTitle.textContent = mode === 'edit' ? 'Edit factoid' : 'Add factoid';
  els.editorSubtitle.textContent = mode === 'edit'
    ? 'Saving adds the new version first, then deletes the old one, so the replacement receives a fresh UUID.'
    : 'Create a new factoid in your personal store.';
  els.editorDialog.showModal();
  editor.refresh();
  requestAnimationFrame(() => editor.focus());
}

function closeEditor() {
  if (els.editorDialog.open) els.editorDialog.close();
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
    editor.setText('');
    clearEditorError();
  });

  // Don't let Esc dismiss the dialog mid-save.
  els.editorDialog.addEventListener('cancel', (event) => {
    if (state.saving) event.preventDefault();
  });

  els.addBtn.addEventListener('click', () => openEditor({ mode: 'add' }));
  els.cancelBtn.addEventListener('click', closeEditor);
  els.closeBtn.addEventListener('click', closeEditor);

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
