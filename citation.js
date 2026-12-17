'use strict';
let copyTimeout;
$('copy-cite').onclick = async () => {
  const label = $('copy-cite').querySelector('span');
  const code = $('bib');
  try {
    await navigator.clipboard.writeText(code.textContent);
    label.textContent = 'Copied';
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(code);
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand('copy')) {
      label.textContent = 'Copied';
      selection.removeAllRanges();
    } else label.textContent = 'Select and Copy';
  }
  clearTimeout(copyTimeout);
  copyTimeout = setTimeout(() => (label.textContent = 'Copy BibTeX'), 2400);
};
