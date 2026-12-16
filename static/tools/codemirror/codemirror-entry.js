// Re-exports the few CodeMirror 6 pieces the notes editor uses.
// Bundled into static/js/vendor/codemirror.js (see tools/codemirror/README.md).
export { EditorState, StateField, Transaction } from '@codemirror/state';
export { EditorView, Decoration, WidgetType, keymap, placeholder } from '@codemirror/view';
export { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
