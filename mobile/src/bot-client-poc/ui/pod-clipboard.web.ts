// The web preview copies through the browser (headless runs may refuse; the button then says nothing).
export async function podCopyText(text: string, _sensitive = false): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
