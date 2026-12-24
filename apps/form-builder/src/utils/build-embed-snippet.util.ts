import { escapeHtml } from 'src/utils/escape-html.util';

// The HTML to paste into any website: an iframe plus a listener that keeps
// its height in step with the form. A form on Twenty's own domain is sandboxed
// and has no origin, so a message is trusted for the frame it came from: all
// it can do is set that frame's height.
export const buildEmbedSnippet = (formUrl: string, title: string): string => {
  return `<iframe src="${escapeHtml(formUrl)}" title="${escapeHtml(title || 'Form')}" style="width:100%;border:0" height="600"></iframe>
<script>
window.addEventListener('message', function (event) {
  if (!event.data || event.data.type !== 'twenty-form-height' || !(event.data.height > 0)) return;
  document.querySelectorAll('iframe').forEach(function (frame) {
    if (frame.contentWindow === event.source) frame.height = event.data.height;
  });
});
</script>`;
};
