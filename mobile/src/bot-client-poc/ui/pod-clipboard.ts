// Copies a code block's text on the phone.
import * as Clipboard from 'expo-clipboard'

export async function podCopyText(text: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(text)
  } catch {
    return false
  }
}
