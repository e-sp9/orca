// What a tapped link may do. Only `http:`, `https:` and `mailto:` ever open; an Orca item link
// (`item:261`) and a desktop file (`file://…`, a path) show their words and open nothing; any other
// scheme (`javascript:`, `data:`, `intent:`, app deep links) is words only.
import { botItemReferenceNumber } from '../../../../src/shared/bots/bot-item-references'
import type { PodLinkTarget } from './pod-markdown-model'

const SCHEME = /^([a-z][a-z0-9+.-]*):/i
const WEB_SCHEMES = new Set(['http', 'https', 'mailto'])
// Whitespace or a control character anywhere in a target: browsers drop some of them while reading
// the scheme (`java\nscript:`), so such a target never opens.
const UNSAFE_CHARS = new RegExp(String.raw`[\u0000-\u0020\u007f-\u009f\u2028\u2029]`)
const FILE_PATH = /^(?:\/|~\/|\.{1,2}\/|[a-z]:[\\/])/i
const NATIVE_FILE_HREF = '#orca-native-chat-file'

/** What a link's target may do. Only `http:`, `https:` and `mailto:` ever open. */
export function podLinkTarget(href: string): PodLinkTarget {
  const target = href.trim()
  const item = botItemReferenceNumber(target)
  if (item !== null) {
    return { kind: 'item', number: item }
  }
  if (!target || UNSAFE_CHARS.test(target)) {
    return { kind: 'none' }
  }
  if (target.startsWith(NATIVE_FILE_HREF) || FILE_PATH.test(target)) {
    return { kind: 'file' }
  }
  const scheme = SCHEME.exec(target)?.[1]?.toLowerCase()
  if (scheme === 'file') {
    return { kind: 'file' }
  }
  if (scheme && WEB_SCHEMES.has(scheme)) {
    // `https:evil` or `https:/x` carry no host to open.
    return scheme === 'mailto' || /^https?:\/\/[^/]/i.test(target)
      ? { kind: 'web', url: target }
      : { kind: 'none' }
  }
  return { kind: 'none' }
}
