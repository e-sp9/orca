import * as ImagePicker from 'expo-image-picker'
import { pickMobileImages } from '../../files/attachments/mobile-image-source-picker'

const pickPhotos = () =>
  pickMobileImages('library', {
    // Let PodChat check the original header before any full-resolution decoding.
    launchLibrary: (options) =>
      ImagePicker.launchImageLibraryAsync({
        ...options,
        quality: 1,
        preferredAssetRepresentationMode:
          ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current
      })
  })

export function usePodPhotoPicker(): typeof pickPhotos {
  return pickPhotos
}
