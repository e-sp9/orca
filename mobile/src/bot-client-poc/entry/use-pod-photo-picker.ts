import { pickMobileImages } from '../../files/attachments/mobile-image-source-picker'

const pickPhotos = () => pickMobileImages('library')

export function usePodPhotoPicker(): typeof pickPhotos {
  return pickPhotos
}
