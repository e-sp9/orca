// Copies a code block's text on the phone.
import * as Clipboard from 'expo-clipboard'

export async function podCopyText(text: string, sensitive = false): Promise<boolean> {
  try {
    return sensitive
      ? await Clipboard.setStringAsync(text, {
          android: { isSensitive: true },
          ios: { localOnly: true }
        })
      : await Clipboard.setStringAsync(text)
  } catch {
    return false
  }
}
