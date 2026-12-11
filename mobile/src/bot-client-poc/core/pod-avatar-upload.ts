import { podPixelsLook, type PodPictureLook } from './pod-avatar-look'
import { cutPodAvatar, podIsOpaque } from './pod-avatar-matte'
import { inspectPodPng, podPngUriBytes } from './pod-png'
import { encodePodPng } from './pod-png-encode'

export function preparePodAvatar(uri: string): (PodPictureLook & { uri: string }) | null {
  const bytes = podPngUriBytes(uri)
  if (!bytes) {
    return null
  }
  const pixels = inspectPodPng(bytes)
  if (pixels === null) {
    return null
  }
  if (!pixels) {
    return { uri, color: null, opaque: true, tone: 'mid' }
  }
  const opaque = podIsOpaque(pixels)
  const cut = opaque ? cutPodAvatar(pixels) : null
  if (cut) {
    return { uri: encodePodPng(cut), ...podPixelsLook(cut), opaque: false }
  }
  return { uri, ...podPixelsLook(pixels), opaque }
}
