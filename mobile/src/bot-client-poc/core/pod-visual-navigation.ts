// Which loads the HTML document viewer lets through. The document is handed to the WebView as a
// string on `about:blank`, so that is the only page it ever needs; every other load (a link, a form,
// a redirect, `window.open`, a custom scheme) is refused in place rather than handed to the OS.

/** The base URL the viewer loads its document on. */
export const POD_VISUAL_DOCUMENT_URL = 'about:blank'

export function podVisualDocumentForWebView(document: string): string {
  return document.replace('<base href="about:srcdoc">', `<base href="${POD_VISUAL_DOCUMENT_URL}">`)
}

/**
 * True only for the viewer's own document: `about:blank` itself, or one of its in-page anchors
 * (`about:blank#part`), which stays on the same page. Anything else is refused.
 */
export function podVisualFrameAllows(url: string): boolean {
  return url === POD_VISUAL_DOCUMENT_URL || url.startsWith(`${POD_VISUAL_DOCUMENT_URL}#`)
}
