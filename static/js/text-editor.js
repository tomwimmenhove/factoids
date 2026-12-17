// The editor used in the add/edit dialog: a CodeMirror 6 editor that keeps the note as plain
// Markdown text but draws each `![alt](url)` as the actual image (and each image that is still
// uploading as a small "Uploading image…" chip).
//
//  - Click an image to turn it back into its Markdown source (alt text / URL) and edit it.
//    Moving the caret out of the source turns it back into an image.
//  - Backspace / Delete next to an image removes the whole image.
//  - Pasting an image, or dropping an image file, calls `editor.onPasteImage(file)`.
//
// Public API (everything the rest of the app needs, no CodeMirror types leak out):
//   getText(), setText(text), focus(), refresh(),
//   insertAtSelection(text), replaceToken(token, replacement) -> boolean,
//   onPasteImage = async (file) => {}

import {
  Decoration,
  EditorState,
  EditorView,
  StateField,
  Transaction,
  WidgetType,
  defaultKeymap,
  history,
  historyKeymap,
  keymap,
  placeholder as placeholderExt,
} from './vendor/codemirror.js';

const IMAGE_RE = /!\[([^\]\n]*)\]\(([^)\s]+)(?:\s+"[^"\n]*")?\)/g;
const UPLOADING_RE = /__UPLOADING_IMAGE_[0-9a-f-]{36}__/g;

// Only http(s) and same-site URLs are drawn as images; anything else stays as text.
function isDrawableUrl(url) {
  return /^https?:\/\//i.test(url) || url.startsWith('/');
}

class ImageWidget extends WidgetType {
  constructor(alt, url) {
    super();
    this.alt = alt;
    this.url = url;
  }

  eq(other) {
    return other.alt === this.alt && other.url === this.url;
  }

  toDOM(view) {
    const wrap = document.createElement('span');
    wrap.className = 'cm-md-image';
    wrap.title = 'Click to edit the Markdown';

    const img = document.createElement('img');
    img.alt = this.alt;
    img.src = this.url;
    img.draggable = false;
    img.addEventListener('load', () => view.requestMeasure());
    img.addEventListener('error', () => {
      wrap.classList.add('cm-md-image-broken');
      wrap.textContent = `[image could not be loaded${this.alt ? `: ${this.alt}` : ''}]`;
      view.requestMeasure();
    });
    wrap.append(img);
    return wrap;
  }

  // Let the editor see mouse events on the widget so a click can reveal the source.
  ignoreEvent() {
    return false;
  }
}

class UploadingWidget extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const chip = document.createElement('span');
    chip.className = 'cm-md-uploading';
    chip.textContent = 'Uploading image…';
    return chip;
  }

  ignoreEvent() {
    return true;
  }
}

function buildDecorations(state) {
  const text = state.doc.toString();
  const sel = state.selection.main;
  const ranges = [];

  for (const m of text.matchAll(IMAGE_RE)) {
    const from = m.index;
    const to = from + m[0].length;
    if (!isDrawableUrl(m[2])) continue;
    // A caret inside the Markdown means "I'm editing this": show the source.
    if (sel.empty && sel.head > from && sel.head < to) continue;
    ranges.push(Decoration.replace({ widget: new ImageWidget(m[1], m[2]) }).range(from, to));
  }

  for (const m of text.matchAll(UPLOADING_RE)) {
    const from = m.index;
    ranges.push(Decoration.replace({ widget: new UploadingWidget() }).range(from, from + m[0].length));
  }

  return Decoration.set(ranges, true);
}

const imageField = StateField.define({
  create: buildDecorations,
  update(value, tr) {
    return tr.docChanged || tr.selection ? buildDecorations(tr.state) : value;
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

function imageFilesFrom(items) {
  return Array.from(items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);
}

const theme = EditorView.theme({
  '&': {
    color: 'inherit',
    backgroundColor: 'transparent',
    font: 'inherit',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    font: 'inherit',
    lineHeight: 'inherit',
    overflow: 'auto',
    minHeight: 'inherit',
    maxHeight: '60vh',
  },
  '.cm-content': {
    caretColor: 'currentColor',
    padding: '0',
    minHeight: 'inherit',
  },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'inherit', opacity: '0.5' },
  '.cm-md-image': {
    display: 'inline-block',
    maxWidth: '100%',
    verticalAlign: 'top',
    margin: '2px 0',
    cursor: 'pointer',
  },
  '.cm-md-image img': {
    display: 'block',
    maxWidth: '100%',
    maxHeight: '70vh',
    height: 'auto',
    borderRadius: '6px',
  },
  '.cm-md-image-broken, .cm-md-uploading': {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: '6px',
    border: '1px dashed color-mix(in srgb, currentColor 40%, transparent)',
    fontSize: '0.9em',
    opacity: '0.8',
  },
});

export function createTextEditor({ parent, placeholder = '' }) {
  const api = { onPasteImage: null };

  const extensions = [
    history(),
    // Ctrl/Cmd+Enter saves the dialog, so it must not also insert a blank line here.
    keymap.of([...defaultKeymap.filter((b) => b.key !== 'Mod-Enter'), ...historyKeymap]),
    EditorView.lineWrapping,
    placeholderExt(placeholder),
    imageField,
    theme,
    EditorView.contentAttributes.of({
      'aria-label': 'Factoid text',
      'aria-multiline': 'true',
      spellcheck: 'true',
      autocapitalize: 'sentences',
    }),
    EditorView.domEventHandlers({
      paste(event) {
        if (!api.onPasteImage) return false;
        const [file] = imageFilesFrom(event.clipboardData?.items);
        if (!file) return false;
        event.preventDefault();
        api.onPasteImage(file);
        return true;
      },

      drop(event, view) {
        if (!api.onPasteImage) return false;
        const files = Array.from(event.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
        if (!files.length) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos !== null) view.dispatch({ selection: { anchor: pos } });
        for (const file of files) api.onPasteImage(file);
        return true;
      },

      mousedown(event, view) {
        const el = event.target instanceof Element ? event.target.closest('.cm-md-image') : null;
        if (!el) return false;
        const pos = view.posAtDOM(el);
        const line = view.state.doc.lineAt(pos);
        for (const m of line.text.matchAll(IMAGE_RE)) {
          const from = line.from + m.index;
          if (pos >= from && pos < from + m[0].length) {
            event.preventDefault();
            view.dispatch({ selection: { anchor: from + 2 } }); // just after "![", in the alt text
            view.focus();
            return true;
          }
        }
        return false;
      },
    }),
  ];

  const createView = (doc) => new EditorView({ state: EditorState.create({ doc, extensions }), parent });
  let view = createView('');

  api.getText = () => view.state.doc.toString();

  // Replaces the whole document with a brand-new editor (fresh DOM, undo history and input
  // state). Reusing one view via setState() could leave stale content behind in the DOM when
  // it happened while the dialog was hidden; a new view can't.
  api.setText = (text) => {
    view.destroy();
    parent.replaceChildren();
    view = createView(String(text ?? ''));
  };

  api.focus = () => view.focus();

  // Call after the dialog becomes visible so the editor re-measures itself.
  api.refresh = () => view.requestMeasure();

  api.insertAtSelection = (text) => {
    view.dispatch({
      ...view.state.replaceSelection(text),
      scrollIntoView: true,
      userEvent: 'input.paste',
    });
  };

  // Swaps the first occurrence of `token` for `replacement`. Not recorded as its own undo step:
  // undoing the earlier insertion of the token then removes the replacement as well.
  api.replaceToken = (token, replacement) => {
    const idx = view.state.doc.toString().indexOf(token);
    if (idx === -1) return false;
    const end = idx + token.length;
    const sel = view.state.selection.main;
    const spec = {
      changes: { from: idx, to: end, insert: replacement },
      annotations: Transaction.addToHistory.of(false),
    };
    if (sel.empty && sel.head === end) spec.selection = { anchor: idx + replacement.length };
    view.dispatch(spec);
    return true;
  };

  api.destroy = () => view.destroy();

  return api;
}
