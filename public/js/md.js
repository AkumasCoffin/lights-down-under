// Light formatting for the "More info" text people write about a display:
//   **bold**, *italic* or _italic_, [link text](https://…), bare https:// links,
//   lines starting "- " or "* " as a list, "1. " as a numbered list,
//   a blank line between paragraphs and a single line break kept as one.
// Built with DOM nodes, never parsed as HTML, so nothing in the text can become markup.
import { h } from './dom.js';

const INLINE = new RegExp([
  /\*\*([^*\n]+?)\*\*/.source,                                     // 1: **bold**
  /\*([^*\s][^*\n]*?)\*/.source,                                   // 2: *italic*
  /(?<![\w])_([^_\s][^_\n]*?)_(?![\w])/.source,                     // 3: _italic_, not snake_case
  /\[([^\]\n]+)\]\(([^)\s]+)\)/.source,                           // 4, 5: [text](url)
  /((?:https?:\/\/|www\.)[^\s<]+[^\s<.,;:!?)\]'"’”])/.source,      // 6: a bare link
].join('|'), 'g');

const LIST_ITEM = /^\s*(?:[-*•]|(\d{1,3})[.)])\s+(.*)$/;

/** An http(s) address, or null. "www.x.org" gets https:// added. */
export function safeUrl(raw) {
  const s = /^www\./i.test(raw) ? `https://${raw}` : raw;
  try {
    const url = new URL(s);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function link(raw, text) {
  const href = safeUrl(raw);
  if (!href) return text;
  return h('a', { href, target: '_blank', rel: 'noopener nofollow ugc' }, text);
}

function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] != null) out.push(h('strong', null, inline(m[1])));
    else if (m[2] != null || m[3] != null) out.push(h('em', null, inline(m[2] ?? m[3])));
    else if (m[4] != null) out.push(link(m[5], m[4]));
    else out.push(link(m[6], m[6]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Text with light formatting → an array of block elements (paragraphs and lists). */
export function renderMd(text) {
  const blocks = [];
  for (const chunk of String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    let para = [];
    let list = null;
    const endPara = () => {
      if (para.length) blocks.push(h('p', null, para.flatMap((line, i) => (i ? [h('br'), ...inline(line)] : inline(line)))));
      para = [];
    };
    for (const line of chunk.split('\n')) {
      const item = line.match(LIST_ITEM);
      if (item) {
        endPara();
        const tag = item[1] ? 'ol' : 'ul';
        if (!list || list.tagName.toLowerCase() !== tag) {
          list = h(tag, item[1] && item[1] !== '1' ? { start: Number(item[1]) } : null);
          blocks.push(list);
        }
        list.append(h('li', null, inline(item[2])));
      } else if (line.trim()) {
        list = null;
        para.push(line.trim());
      }
    }
    endPara();
  }
  return blocks;
}

/** The "More info" block: formatted text in a div.desc. */
export const mdBlock = (text) => h('div', { class: 'desc md' }, renderMd(text));
