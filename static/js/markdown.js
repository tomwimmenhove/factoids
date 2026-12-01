// Markdown rendering (markdown-it + DOMPurify from the CDN <script> tags), code-block copy
// buttons and the post-processing of freshly rendered content.

const md = window.markdownit({
  html: false,
  linkify: true,
  breaks: true,
  typographer: true,
});

// Every link opens in a new tab, except in-page ones (#1, #2, …), which
// just scroll to the factoid.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.hasAttribute('href') && !node.getAttribute('href').startsWith('#')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

export function renderMarkdown(value) {
  return DOMPurify.sanitize(md.render(String(value ?? '')));
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path (e.g. insecure context or denied permission)
  }

  const previouslyFocused = document.activeElement;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  previouslyFocused?.focus?.();
  return ok;
}

// Wraps each code block in a small header bar with a "Copy" button that
// copies that block's contents (and nothing else).
function addCopyButtons(container) {
  for (const pre of container.querySelectorAll('pre')) {
    if (pre.parentElement?.classList.contains('code-block')) continue;

    const code = pre.querySelector('code');
    const language = (code?.className.match(/language-([\w+#.-]+)/) || [])[1] || '';

    const wrap = document.createElement('div');
    wrap.className = 'code-block';

    const bar = document.createElement('div');
    bar.className = 'code-block-bar';

    const label = document.createElement('span');
    label.className = 'code-lang';
    label.textContent = language;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link-btn';
    button.textContent = 'Copy';
    button.setAttribute('aria-label', 'Copy code to clipboard');
    button.setAttribute('aria-live', 'polite');

    let resetTimer = null;
    button.addEventListener('click', async () => {
      const ok = await copyToClipboard(pre.textContent.replace(/\n$/, ''));
      button.textContent = ok ? 'Copied' : 'Copy failed';
      button.dataset.state = ok ? 'copied' : 'failed';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        button.textContent = 'Copy';
        delete button.dataset.state;
      }, 1800);
    });

    bar.append(label, button);
    pre.replaceWith(wrap);
    wrap.append(bar, pre);
  }
}

// Post-processes freshly rendered Markdown: images become keyboard-reachable
// (they open the zoom view) and code blocks get copy buttons.
export function enhanceContent(container) {
  for (const img of container.querySelectorAll('img')) {
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', img.alt ? `Enlarge image: ${img.alt}` : 'Enlarge image');
  }
  addCopyButtons(container);
}
