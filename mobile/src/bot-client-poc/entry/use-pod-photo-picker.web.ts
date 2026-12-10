import { useCallback } from 'react'
import { useMediaPicker } from '../../platform/media-picking/media-picker'

export function usePodPhotoPicker() {
  const picker = useMediaPicker()
  return useCallback(() => picker.pickImages('library'), [picker])
}
