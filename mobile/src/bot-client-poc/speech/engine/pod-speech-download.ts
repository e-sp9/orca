// The three model files as one download: their fractions weighed by size for the progress bar, and
// afterwards what came over the network. chibi-runtime reports progress only for a response with a
// length (words.tsv comes without one) and never for a file it reads back from Cache Storage, so the
// worker also notes each file it actually fetched.
export function createPodSpeechDownload(
  files: Readonly<Record<string, { size: number; file: string }>>,
  report: (fraction: number | null) => void
) {
  const total = Object.values(files).reduce((sum, each) => sum + each.size, 0)
  const received = new Map<string, number>()
  const fetched = new Set<string>()
  return {
    /** The progress callback for one file. */
    progress(name: string): (fraction: number) => void {
      return (fraction) => {
        received.set(name, Math.min(1, Math.max(0, fraction)) * (files[name]?.size ?? 0))
        let sum = 0
        for (const bytes of received.values()) {
          sum += bytes
        }
        report(total > 0 ? sum / total : null)
      }
    },
    /** A request went to the network: the file it names was downloaded. */
    fetched(url: string): void {
      const path = url.split('?')[0] ?? ''
      for (const [name, each] of Object.entries(files)) {
        if (path.endsWith(`/${each.file}`)) {
          fetched.add(name)
        }
      }
    },
    /** Bytes downloaded: the whole of each fetched file, which chibi-runtime checks by size. */
    summary(): { cached: boolean; bytes: number } {
      let bytes = 0
      for (const name of new Set([...fetched, ...received.keys()])) {
        bytes += files[name]?.size ?? 0
      }
      return { cached: bytes === 0, bytes }
    }
  }
}
