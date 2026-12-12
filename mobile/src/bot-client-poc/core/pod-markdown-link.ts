import { podMediaTarget } from './pod-media'
import { botItemReferenceNumber } from '../../../../src/shared/bots/bot-item-references'
import type { PodLinkTarget } from './pod-markdown-model'

const UNSAFE_CHARS = new RegExp(
  String.raw`[\\\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufffd]`
)
const FILE_PATH = /^(?:\/|~\/|\.{1,2}\/|[a-z]:[\\/])/i
const NATIVE_FILE_HREF = '#orca-native-chat-file'
const WEB_AUTHORITY =
  /^https?:\/\/(?:[\w.!~%$&'()*+,;=:-]+@)?(\[[\da-f:.]+\]|[^:/?#@]+)(?::(\d{1,5}))?(?=[/?#]|$)/i
const HOST_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i
const MAILBOX = /^[\w.!$%&'*+/=^`{|}~-]+@([^@]+)$/

export function podHasUnsafeLinkChars(href: string): boolean {
  return UNSAFE_CHARS.test(href)
}

function isIpv4(host: string): boolean {
  const parts = host.split('.')
  return (
    parts.length === 4 &&
    parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
  )
}

function isWebHost(host: string): boolean {
  // React Native's URL shim does not validate host syntax.
  if (host.startsWith('[') && host.endsWith(']')) {
    const address = host
      .slice(1, -1)
      .replace(/[^:]+\.[^:]+$/, (last) => (isIpv4(last) ? '0:0' : 'invalid'))
    const halves = address.split('::')
    const groups = halves.flatMap((half) => (half ? half.split(':') : []))
    return (
      groups.every((group) => /^[\da-f]{1,4}$/i.test(group)) &&
      (halves.length === 1 ? groups.length === 8 : halves.length === 2 && groups.length < 8)
    )
  }
  const name = host.replace(/\.$/, '')
  return /^[\d.]+$/.test(name)
    ? isIpv4(name)
    : name.length <= 253 && name.split('.').every((label) => HOST_LABEL.test(label))
}

/** What a link's target may do. Only `http:`, `https:` and `mailto:` ever open. */
export function podLinkTarget(href: string): PodLinkTarget {
  if (!href || podHasUnsafeLinkChars(href)) {
    return { kind: 'none' }
  }
  const item = botItemReferenceNumber(href)
  if (item !== null) {
    return { kind: 'item', number: item }
  }
  const media = podMediaTarget(href)
  if (media) {
    return { kind: 'file', media }
  }
  if (href.startsWith(NATIVE_FILE_HREF) || FILE_PATH.test(href) || /^file:/i.test(href)) {
    return { kind: 'file' }
  }
  if (/^mailto:/i.test(href)) {
    const recipient = href.slice(7).split(/[?#]/, 1)[0] ?? ''
    const domain = MAILBOX.exec(recipient)?.[1]
    return domain && isWebHost(domain) ? { kind: 'web', url: href } : { kind: 'none' }
  }
  const authority = WEB_AUTHORITY.exec(href)
  if (authority && isWebHost(authority[1]!) && Number(authority[2] ?? 0) <= 65535) {
    return { kind: 'web', url: href }
  }
  return { kind: 'none' }
}

export type PodLinkIcon = 'web' | 'mail'

/**
 * The small mark drawn before a link that opens: a globe for an `https:` page, an envelope for
 * mail. It is picked from the link's own scheme and drawn by the app; nothing is fetched for it
 * (no favicon). A plain `http:` link opens too, but gets no mark.
 */
export function podLinkIcon(url: string): PodLinkIcon | null {
  if (/^https:\/\//i.test(url)) {
    return 'web'
  }
  return /^mailto:/i.test(url) ? 'mail' : null
}
