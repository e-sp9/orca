import { describe, expect, it } from 'vitest'
import {
  POD_SPEECH_FIRST_CHARS,
  POD_SPEECH_MAX_SENTENCES,
  POD_SPEECH_SENTENCE_CHARS,
  POD_SPEECH_TAIL_MARKS,
  podSpeechSentences
} from './pod-speech-sentences'
import { podSpeechText } from './pod-speech-text'

describe('podSpeechText', () => {
  it('reads a realistic reply as plain sentences', () => {
    const reply = [
      '## 修正の報告',
      '**ログイン画面**の不具合を直しました。詳しくは[修正の説明](https://github.com/e-sp9/orca/pull/25)を見てください。',
      '',
      '- `mobile/src/bot-client-poc/ui/PodChatPane.tsx` を更新',
      '- コミット 03b0e3594149aef4309d4d87051c3b4108d2a6d8 を作成',
      '',
      '```ts',
      "const secret = 'never read this'",
      '```',
      '',
      '> 確認は https://example.com/very/long/path?query=1 から。',
      '',
      '---',
      '| 項目 | 状態 |',
      '|---|---|',
      '| テスト | ~~失敗~~ 成功 |'
    ].join('\n')
    expect(podSpeechText(reply).split('\n')).toEqual([
      '修正の報告。',
      'ログイン画面の不具合を直しました。詳しくは修正の説明を見てください。',
      'PodChatPane を更新。',
      'コミットを作成。',
      'コードは画面で確認してください。',
      '確認はリンクから。',
      '項目、状態。',
      'テスト、成功。'
    ])
  })

  it('never reads code, and says so once for a code-only reply', () => {
    const code = '```bash\npnpm install\n```\n\n```json\n{"a": 1}\n```'
    expect(podSpeechText(code)).toBe('コードは画面で確認してください。')
    expect(podSpeechText('```\nunclosed fence keeps going\nrm -rf /')).toBe(
      'コードは画面で確認してください。'
    )
  })

  it('keeps short inline code and drops paths, hashes and commands to what a voice can say', () => {
    expect(podSpeechText('`CHANGELOG.md` にあります')).toBe('CHANGELOG にあります。')
    expect(podSpeechText('`pnpm install --frozen-lockfile && pnpm test` を実行')).toBe(
      'コードを実行。'
    )
    expect(podSpeechText('`git` で `abc1234` を戻す')).toBe('git でを戻す。')
    expect(podSpeechText('設定は ~/.zshrc と C:\\Users\\me\\notes.txt にあります')).toBe(
      '設定は zshrc と notes にあります。'
    )
    expect(podSpeechText('日付 12/21 と比率 1/4、TCP/IP はそのまま')).toBe(
      '日付 12/21 と比率 1/4、TCP/IP はそのまま。'
    )
  })

  it.each([
    ['次に C:\\work\\report.mdを更新します。', '次に report を更新します。'],
    ['C:\\work\\app.tsxを確認して', 'app を確認して。'],
    ['C:\\work\\report.test.tsの修正', 'report test の修正。'],
    ['C:\\作業.md資料\\報告書.mdを確認', '報告書を確認。'],
    ['C:\\作業\\報告書.MDを確認！', '報告書を確認！'],
    ['C:\\work\\report.mdを確認、次へ。', 'report を確認、次へ。']
  ])('keeps the Japanese prose immediately after %s', (input, spoken) => {
    expect(podSpeechText(input)).toBe(spoken)
  })

  it.each([
    ['C:\\work\\report.md を確認。', 'report を確認。'],
    ['C:\\work\\report.md、次へ。', 'report、次へ。'],
    ['C:\\work\\report.md。', 'report。'],
    ['（C:\\work\\report.md）を確認。', '（report）を確認。'],
    ['C:\\work\\report を更新。', 'report を更新。'],
    ['C:\\work\\report.customを更新。', 'report customを更新。'],
    ['C:\\work\\file.md資料.zzz を更新。', 'file md資料 zzz を更新。'],
    ['C:\\work\\file.md-backup を更新。', 'file md backup を更新。'],
    ['C:\\work\\a.b.ts の修正。', 'a b の修正。'],
    ['次に \\\\server\\share\\report.md を確認。', '次に server share report を確認。'],
    ['`\\\\server\\share\\report.md`を確認。', 'report を確認。']
  ])('preserves existing Windows path readings for %s', (input, spoken) => {
    expect(podSpeechText(input)).toBe(spoken)
  })

  it.each([
    [String.raw`C:\\repos\\next.js\\packages\\next\\index.ts を確認`, 'index を確認。'],
    [String.raw`D:\\src\\node.js\\lib\\internal\\fs.js を確認`, 'fs を確認。'],
    [String.raw`\\\\server\\share\\three.js\\examples\\jsm\\loader.js を確認`, 'loader を確認。'],
    [String.raw`C:\\dump\\app.zip\\data\\logs\\error.log を確認`, 'error を確認。'],
    [String.raw`C:\\案件\\仕様.md資料\\2026\\12月\\報告.md を確認`, '報告を確認。'],
    [String.raw`C:\\work\\report.md を確認`, 'report を確認。'],
    [String.raw`C:\\Users\\me\\notes.txt にあります`, 'notes にあります。'],
    [String.raw`D:\\backup\\2026\\log.zip を削除しました`, 'log を削除しました。'],
    [String.raw`\\\\server\\share\\a.mdを確認`, 'a を確認。'],
    [String.raw`C:\work\\report.mdを確認`, 'report を確認。'],
    [String.raw`C:\work\\archive\2026\report.mdを確認`, 'report を確認。'],
    [String.raw`C:\\work\\a.mdとC:\\work\\b.tsを確認`, 'a と b を確認。'],
    [String.raw`\\\\server\\share\\a.mdと\\\\server\\share\\b.tsを確認`, 'a と b を確認。'],
    [String.raw`\\\\server\\share\\a.mdと\\other\share\b.tsを確認`, 'a と b を確認。'],
    [String.raw`C:\\work\\a.mdと\\other\share\b.tsを確認`, 'a と b を確認。']
  ])('reads Windows paths with Markdown-escaped separators in %s', (input, spoken) => {
    expect(podSpeechText(input)).toBe(spoken)
  })

  it.each([
    [String.raw`正規表現\\d+\\.\\d+を使う`, '正規表現 d+ . d+を使う。'],
    [String.raw`\\a\\\*b\*\\c`, 'a b c。'],
    [String.raw`\*b\* と \[x\] を使う`, 'b と [x] を使う。'],
    ['単独 \\ を残す', '単独を残す。'],
    ['`C:\\\\work\\\\report.md`を確認', 'report を確認。'],
    [
      '```text\nC:\\\\work\\\\a.mdとC:\\\\work\\\\b.ts\n```\n確認します',
      'コードは画面で確認してください。\n確認します。'
    ]
  ])('preserves Markdown escape and code readings in %s', (input, spoken) => {
    expect(podSpeechText(input)).toBe(spoken)
  })

  it.each([
    ['C:\\work\\report.md！', 'report！'],
    ['C:\\work\\report.md？', 'report？'],
    ['C:\\work\\report.md（旧版）を確認', 'report（旧版）を確認。'],
    ['C:\\work\\report.md「メモ」', 'report「メモ」。'],
    ['C:\\work\\report.md【要確認】', 'report【要確認】。'],
    ['C:\\work\\report.md：補足', 'report：補足。'],
    ['C:\\work\\report.mdをv1.2へ更新', 'report をv1.2へ更新。'],
    ['C:\\work\\report.md（v2.0）を確認', 'report（v2.0）を確認。'],
    ['C:\\work\\a.mdとC:\\work\\b.tsを確認', 'a と b を確認。'],
    ['C:\\work\\a.md・C:\\work\\b.ts・C:\\work\\c.json', 'a・ b・ c。'],
    ['\\\\server\\share\\a.mdと\\\\server\\share\\b.tsを確認', 'a と b を確認。'],
    ['C:\\work\\a.mdと\\\\other\\share\\b.tsを確認', 'a と b を確認。'],
    ['C:\\work\\report.md日本語.txt', 'report md日本語。'],
    ['C:\\work\\report.md日本語.txtを確認', 'report md日本語を確認。'],
    ['C:\\work\\report.md（案）.txt', 'report md（案）。'],
    ['C:\\work\\a.md.bakを確認', 'a md bakを確認。'],
    ['C:\\work\\report.mdfoo', 'report mdfoo。'],
    ['C:\\作業（2026）\\report.mdを確認', 'report を確認。'],
    ['C:\\work\\報告（案）.md！', '報告（案）！'],
    ['C:\\作業.md資料\\報告書.mdを確認', '報告書を確認。'],
    ['C:\\work\\report', 'report。'],
    ['C:\\work\\clip.mp4', 'clip mp4。'],
    ['C:\\work\\run.PS1を確認', 'run を確認。']
  ])('finds the Windows filename and keeps the text around %s', (input, spoken) => {
    expect(podSpeechText(input)).toBe(spoken)
  })

  it('keeps words that only look like hashes or emphasis marks', () => {
    expect(podSpeechText('decade と 1234567 と snake_case_name')).toBe(
      'decade と 1234567 と snake_case_name。'
    )
    expect(podSpeechText('2 * 3 = 6')).toBe('2 3 6。')
  })

  it('drops HTML, entities, footnotes, emoji and directives', () => {
    expect(
      podSpeechText(
        '<details><summary>開く</summary>中身&amp;補足</details>[^1] ✅🎉\n::orca-visual{file=a.html}\n[^1]: 注'
      )
    ).toBe('開く中身&補足。')
  })

  it('is empty for nothing to say', () => {
    expect(podSpeechText('NO_REPLY')).toBe('')
    expect(podSpeechText('**NO_REPLY**')).toBe('')
    expect(podSpeechText('   \n\n  ')).toBe('')
    expect(podSpeechText('---\n***\n|---|---|')).toBe('')
    expect(podSpeechText('https://example.com')).toBe('リンク。')
  })

  it('notes code inside a quote or a list instead of reading it', () => {
    expect(podSpeechText('> ~~~sh\n> echo abc\n> ~~~')).toBe('コードは画面で確認してください。')
    expect(podSpeechText('前置きです。\n\n- 手順\n\n  ```sh\n  rm -rf build\n  ```\n- 次へ')).toBe(
      ['前置きです。', '手順。', 'コードは画面で確認してください。', '次へ。'].join('\n')
    )
  })

  it('ends a fence at a longer closing fence and reads what follows', () => {
    expect(podSpeechText('~~~js\nconst a = 1\n~~~~\n完了しました。')).toBe(
      ['コードは画面で確認してください。', '完了しました。'].join('\n')
    )
    expect(podSpeechText('```js\nconst a = 1\n~~~\nまだコード\n```\n終わりです。')).toBe(
      ['コードは画面で確認してください。', '終わりです。'].join('\n')
    )
  })

  it('drops the whole of a URL with parentheses and a path with Japanese names', () => {
    expect(podSpeechText('詳細は https://example.com/foo_(bar)?token=abc にあります')).toBe(
      '詳細はリンクにあります。'
    )
    expect(podSpeechText('詳細は www.example.com/foo_(bar)?token=abc にあります')).toBe(
      '詳細はリンクにあります。'
    )
    expect(podSpeechText('メモは /Users/me/資料/会議メモ.md に保存しました')).toBe(
      'メモは会議メモに保存しました。'
    )
    expect(podSpeechText('/Users/me/資料/会議メモ.mdにあります')).toBe('会議メモにあります。')
    // At a line's start the first part may be the reply's own words, so it is said too.
    expect(podSpeechText('資料/週次/会議メモ.md を見てください')).toBe(
      '資料会議メモを見てください。'
    )
    expect(podSpeechText('はい/いいえで答えてください')).toBe('はい/いいえで答えてください。')
  })

  it('keeps the words a path runs on from, reading the file alone', () => {
    expect(podSpeechText('この手順は本番以外でのみsrc/server.tsを更新します。')).toBe(
      'この手順は本番以外でのみ server を更新します。'
    )
    expect(podSpeechText('この手順は本番以外でのみ src/server.ts を更新します。')).toBe(
      'この手順は本番以外でのみ server を更新します。'
    )
    expect(podSpeechText('この手順は資料/会議メモ.mdにあります')).toBe(
      'この手順は資料会議メモにあります。'
    )
    expect(podSpeechText('2026年資料/会議メモ.md を開く')).toBe('2026年資料会議メモを開く。')
    expect(podSpeechText('開くのは 2026年資料/会議メモ.md です')).toBe(
      '開くのは 2026年資料会議メモです。'
    )
    expect(podSpeechText('おしらせ/予定.md を見て')).toBe('おしらせ予定を見て。')
    expect(podSpeechText('メモは /Users/me/資料/会議メモ.md に保存しました')).toBe(
      'メモは会議メモに保存しました。'
    )
  })

  it('never drops the words before a path, even where they run into its first folder', () => {
    // Nothing tells a condition from a Japanese folder run into it, so the whole run is said.
    expect(podSpeechText('承認後バックアップ/old.sqlを削除します。')).toBe(
      '承認後バックアップ old を削除します。'
    )
    expect(podSpeechText('承認後資料/old.sqlを削除します。')).toBe('承認後資料 old を削除します。')
    expect(podSpeechText('了解です。承認後バックアップ/old.sqlを削除します。')).toBe(
      '了解です。承認後バックアップ old を削除します。'
    )
    expect(podSpeechText('はい 承認後バックアップ/old.sql を削除します。')).toBe(
      'はい承認後バックアップ old を削除します。'
    )
    // A path from the root never takes the words before its first `/`.
    expect(podSpeechText('承認後/Users/me/資料/会議メモ.mdを削除します。')).toBe(
      '承認後会議メモを削除します。'
    )
    expect(podSpeechText('はい 承認後/Users/me/資料/会議メモ.md を削除します。')).toBe(
      'はい承認後会議メモを削除します。'
    )
    expect(podSpeechText('はい、承認後/tmp/backup/old.sqlを削除します。')).toBe(
      'はい、承認後 old を削除します。'
    )
    expect(podSpeechText('承認後`/Users/me/資料/会議メモ.md`を削除します。')).toBe(
      '承認後会議メモを削除します。'
    )
    expect(podSpeechText('`/Users/me/資料/会議メモ.md`')).toBe('会議メモ。')
    // Japanese before the first `/` is said even after a space or a bracket, where it may be a
    // folder too: before a path from the root it is never part of the path.
    expect(podSpeechText('必ず 承認後/資料/会議メモ.mdを削除します。')).toBe(
      '必ず承認後会議メモを削除します。'
    )
    expect(podSpeechText('必ず /資料/会議メモ.md を削除します。')).toBe(
      '必ず会議メモを削除します。'
    )
    expect(podSpeechText('必ず 承認後退避/old.sqlを削除します。')).toBe(
      '必ず承認後退避 old を削除します。'
    )
    expect(podSpeechText('はい 承認後/old.sql を削除します。')).toBe(
      'はい承認後 old を削除します。'
    )
    expect(podSpeechText('承認後に バックアップ/old.sql を削除します。')).toBe(
      '承認後にバックアップ old を削除します。'
    )
    expect(podSpeechText('「資料/会議メモ.md」を開いて')).toBe('「資料会議メモ」を開いて。')
    // Latin letters before the `/`, alone or after Japanese, are a folder; so is a path in code.
    expect(podSpeechText('この手順は本番以外でのみsrc/server.tsを更新します。')).toBe(
      'この手順は本番以外でのみ server を更新します。'
    )
    expect(podSpeechText('承認後src/server.tsを更新します。')).toBe('承認後 server を更新します。')
    expect(podSpeechText('mobile/src/core/pod-transcript.ts を直しました')).toBe(
      'pod transcript を直しました。'
    )
    expect(podSpeechText('確認後に ./scripts/build.sh を実行')).toBe('確認後に build を実行。')
    expect(podSpeechText('確認後に ../docs/readme.md を見て')).toBe('確認後に readme を見て。')
    expect(podSpeechText('`資料/会議メモ.md` を開いて')).toBe('会議メモを開いて。')
  })

  it('drops the whole of a URL with parentheses inside parentheses', () => {
    expect(podSpeechText('https://example.com/foo_(bar(baz))?token=abc')).toBe('リンク。')
    expect(podSpeechText('詳細は https://example.com/foo_(bar(baz))?token=abc にあります')).toBe(
      '詳細はリンクにあります。'
    )
    expect(podSpeechText('詳細は www.example.com/foo_(bar(baz))?token=abc にあります')).toBe(
      '詳細はリンクにあります。'
    )
    expect(podSpeechText('https://example.com/foo_(bar(baz))?token=abc、次へ')).toBe(
      'リンク、次へ。'
    )
  })

  it('drops a cut-short URL with its Japanese query, and nothing after a link that is closed', () => {
    expect(podSpeechText('https://example.com/foo_(bar(baz))?user=田中&token=abc')).toBe('リンク。')
    expect(
      podSpeechText('詳細は https://example.com/foo_(bar(baz))?user=田中&token=abc にあります')
    ).toBe('詳細はリンクにあります。')
    expect(podSpeechText('https://example.com/foo_(bar(baz))?user=田中&token=abc、次へ')).toBe(
      'リンク、次へ。'
    )
    expect(podSpeechText('https://example.com/foo_(bar(baz))/資料/週次 を見て')).toBe(
      'リンクを見て。'
    )
    // The reply's own words right after the address stay.
    expect(podSpeechText('https://example.com/foo_(bar(baz))を見て')).toBe('リンクを見て。')
    // `<…>` and `[…](…)` end where they are closed.
    expect(podSpeechText('<https://example.com>NGなら中止。')).toBe('リンク NGなら中止。')
    expect(podSpeechText('<https://example.com/foo_(bar>NGなら中止。')).toBe('リンク NGなら中止。')
    expect(podSpeechText('[https://example.com](https://example.com)NGなら中止。')).toBe(
      'リンク NGなら中止。'
    )
    expect(podSpeechText('[資料](https://example.com/foo_(bar))NGなら中止。')).toBe(
      '資料NGなら中止。'
    )
  })

  it('drops a cut-short URL whose query changes script, and no `)` after a closed one', () => {
    // A query goes on through kanji, digits, `&` and Latin letters to a space or the line's end.
    expect(podSpeechText('https://example.com/foo_(bar(baz))?user=田中2号&token=abc')).toBe(
      'リンク。'
    )
    expect(
      podSpeechText('詳細は https://example.com/foo_(bar(baz))?user=田中2号&token=abc にあります')
    ).toBe('詳細はリンクにあります。')
    expect(podSpeechText('https://example.com/foo_(bar(baz))/資料/2号?a=1#frag にあります')).toBe(
      'リンクにあります。'
    )
    expect(podSpeechText('「https://example.com/foo_(bar(baz))?a=1」を見て')).toBe(
      '「リンク」を見て。'
    )
    expect(podSpeechText('https://example.com/foo_(bar(baz))を見て')).toBe('リンクを見て。')
    // An address whose brackets are closed ends there: the `)` after it is the reply's own.
    expect(podSpeechText('(https://example.com)NGなら中止。')).toBe('( リンク )NGなら中止。')
    expect(podSpeechText('(https://example.com/a_(b))NGなら中止。')).toBe('( リンク )NGなら中止。')
    expect(podSpeechText('(https://example.com/a_(b)?x=1)NGなら中止。')).toBe(
      '( リンク )NGなら中止。'
    )
    expect(podSpeechText('(https://example.com/foo_(bar(baz)))NGなら中止。')).toBe(
      '( リンク )NGなら中止。'
    )
    expect(podSpeechText('<https://example.com>NGなら中止。')).toBe('リンク NGなら中止。')
  })

  it('keeps the lines after a struck-out passage that spans lines', () => {
    expect(podSpeechText('~~旧案\n取り消し~~\n[^1]: 出典の注\n本文')).toBe('本文。')
    expect(podSpeechText('**太字\n続き**\n[^1]: 注\n本文')).toBe(
      ['太字。', '続き。', '本文。'].join('\n')
    )
  })

  it('never reads code in a reply nested past what the parser reads', () => {
    const deep = '>'.repeat(91)
    expect(podSpeechText(`\`\`\`sh\necho abc\n\`\`\`\n\n${deep} 深い`)).toBe(
      ['コードは画面で確認してください。', '深い。'].join('\n')
    )
    expect(podSpeechText(`${deep} \`\`\`sh\n> echo abc\n> \`\`\`\n後です`)).toBe(
      ['コードは画面で確認してください。', '後です。'].join('\n')
    )
    expect(podSpeechText(`~~~\nrm -rf build\n${deep} 続き`)).toBe(
      'コードは画面で確認してください。'
    )
    expect(podSpeechText(`${deep} 前置き\n\n\`pnpm install && pnpm test\` を実行`)).toBe(
      ['前置き。', 'コードを実行。'].join('\n')
    )
  })

  it('never reads code nested past the parser in quotes and lists in any order, or across lines', () => {
    const deep = '>'.repeat(91)
    const CODE = 'コードは画面で確認してください。'
    expect(podSpeechText(`- > \`\`\`sh\n  > echo abc\n  > \`\`\`\n\n${deep} 深い`)).toBe(
      [CODE, '深い。'].join('\n')
    )
    expect(podSpeechText(`> - > 1. ~~~\n> - > echo abc\n> - > ~~~\n${deep} 深い`)).toBe(
      [CODE, '深い。'].join('\n')
    )
    expect(podSpeechText(`${deep} 深い\n\`pnpm install &&\npnpm test\``)).toBe(
      ['深い。', 'コード。'].join('\n')
    )
    expect(
      podSpeechText(`${deep} 深い\n${deep} \`pnpm install &&\n${deep} pnpm test\` を実行`)
    ).toBe(['深い。', 'コードを実行。'].join('\n'))
    expect(podSpeechText(`${deep} 深い\n\`\`pnpm install &&\n\`echo\` test\`\``)).toBe(
      ['深い。', 'コード。'].join('\n')
    )
    // A backtick left open within its paragraph is only a mark.
    expect(podSpeechText(`${deep} 深い\n\`開いたまま\n\n続き\``)).toBe(
      ['深い。', '開いたまま。', '続き。'].join('\n')
    )
  })

  it('drops a commit of letters alone only where the words before say it is one', () => {
    expect(podSpeechText('コミット deadbeef を作りました')).toBe('コミットを作りました。')
    expect(podSpeechText('commit: deadbeef pushed')).toBe('commit: pushed。')
    expect(podSpeechText('コミット `deadbeef` を戻す')).toBe('コミットを戻す。')
    expect(podSpeechText('The defaced sign and deadbeef stay')).toBe(
      'The defaced sign and deadbeef stay。'
    )
  })

  it('reads a table without outer pipes as a table, within the row limit', () => {
    const rows = Array.from({ length: 10 }, (_, index) => `行${index + 1} | 値`)
    const lines = podSpeechText(['名前 | 値', '--- | ---', ...rows].join('\n')).split('\n')
    expect(lines).toHaveLength(9)
    expect(lines[0]).toBe('名前、値。')
    expect(lines[8]).toBe('表の続きは画面で確認してください。')
  })

  it('reads at most eight table rows', () => {
    const rows = Array.from({ length: 10 }, (_, index) => `| 行${index + 1} | 値 |`)
    const lines = podSpeechText(['| 名前 | 値 |', '|---|---|', ...rows].join('\n')).split('\n')
    expect(lines).toHaveLength(9)
    expect(lines[8]).toBe('表の続きは画面で確認してください。')
  })
})

describe('podSpeechSentences', () => {
  it('splits after 。！？ and line breaks, closing brackets kept with their mark', () => {
    expect(podSpeechSentences('了解です。「行こう！」と言いました？本当に!?\n次の行')).toEqual([
      '了解です。',
      '「行こう！」と言いました？',
      '本当に!?',
      '次の行'
    ])
  })

  it('keeps the first sentence short and every sentence within its limit', () => {
    const long = `${'あいうえおかきくけこ'.repeat(6)}、${'さしすせそ'.repeat(30)}。${'たちつてと'.repeat(10)}。`
    const sentences = podSpeechSentences(long)
    expect([...(sentences[0] ?? '')].length).toBeLessThanOrEqual(POD_SPEECH_FIRST_CHARS)
    for (const sentence of sentences) {
      expect([...sentence].length).toBeLessThanOrEqual(POD_SPEECH_SENTENCE_CHARS)
    }
    expect(sentences.join('')).toBe(long)
  })

  it('falls back to 、 and then length for text without full stops', () => {
    const clauses = Array.from({ length: 12 }, (_, index) => `項目${index}を確認して`).join('、')
    const sentences = podSpeechSentences(clauses)
    expect(sentences.length).toBeGreaterThan(1)
    expect(sentences.every((each) => [...each].length <= POD_SPEECH_SENTENCE_CHARS)).toBe(true)
    expect(sentences.join('')).toBe(clauses)
  })

  it('stops a very long reply with a pointer to the screen', () => {
    const sentences = podSpeechSentences('はい。'.repeat(POD_SPEECH_MAX_SENTENCES + 5))
    expect(sentences).toHaveLength(POD_SPEECH_MAX_SENTENCES)
    expect(sentences.at(-1)).toBe('続きは画面で確認してください。')
  })

  it('keeps only the first piece of a long sentence short, and never leaves a lone mark', () => {
    const long = 'あ'.repeat(1700)
    const sentences = podSpeechSentences(long)
    expect([...(sentences[0] ?? '')]).toHaveLength(POD_SPEECH_FIRST_CHARS)
    expect(sentences.slice(1).every((each) => [...each].length <= POD_SPEECH_SENTENCE_CHARS)).toBe(
      true
    )
    expect([...(sentences[1] ?? '')]).toHaveLength(POD_SPEECH_SENTENCE_CHARS)
    expect(sentences).toHaveLength(Math.ceil((1700 - POD_SPEECH_FIRST_CHARS) / 90) + 1)
    expect(sentences.join('')).toBe(long)
    const ending = `${'い'.repeat(POD_SPEECH_FIRST_CHARS)}。」`
    expect(podSpeechSentences(ending)).toEqual([ending])
    const later = `前置き。${'う'.repeat(POD_SPEECH_SENTENCE_CHARS)}！`
    expect(podSpeechSentences(later)).toEqual([
      '前置き。',
      `${'う'.repeat(POD_SPEECH_SENTENCE_CHARS)}！`
    ])
  })

  it('says a run of marks as a few, so no piece runs far past its limit', () => {
    expect(podSpeechSentences(`あ${'！'.repeat(4000)}`)).toEqual(['あ！！！'])
    expect(podSpeechSentences(`あ${'！？'.repeat(2000)}い`)).toEqual(['あ！？！', 'い'])
    expect(podSpeechSentences(`え ${'! '.repeat(2000)}`)).toEqual(['え !!!'])
    const closed = podSpeechSentences(`あ。${'」'.repeat(4000)}`)
    expect(closed).toHaveLength(1)
    expect([...(closed[0] ?? '')].length).toBeLessThanOrEqual(
      POD_SPEECH_FIRST_CHARS + POD_SPEECH_TAIL_MARKS
    )
    const later = podSpeechSentences(
      `前置き。${'う'.repeat(POD_SPEECH_SENTENCE_CHARS)}${'」'.repeat(4000)}`
    )
    expect(later.map((each) => [...each].length)).toEqual([
      4,
      POD_SPEECH_SENTENCE_CHARS + POD_SPEECH_TAIL_MARKS
    ])
  })

  it('keeps every piece within its limit however many wordless marks come after it', () => {
    const within = (sentences: string[]) =>
      sentences.every(
        (each, index) =>
          [...each].length <=
          (index === 0 ? POD_SPEECH_FIRST_CHARS : POD_SPEECH_SENTENCE_CHARS) + POD_SPEECH_TAIL_MARKS
      )
    for (const text of [
      `あ${'、）'.repeat(4000)}`,
      `あ${', '.repeat(4000)}`,
      `あ${'、」'.repeat(4000)}`,
      `前置き。${'う'.repeat(POD_SPEECH_SENTENCE_CHARS)}${'、）'.repeat(4000)}`,
      `${'あ'.repeat(POD_SPEECH_FIRST_CHARS)}${'、）'.repeat(4000)}い`
    ]) {
      const sentences = podSpeechSentences(podSpeechText(text))
      expect(sentences.length).toBeGreaterThan(0)
      expect(within(sentences)).toBe(true)
    }
    // Marks before any words take no piece, so the first piece said is still the short one.
    const late = podSpeechSentences(`${'）、'.repeat(30)}${'い'.repeat(100)}`)
    expect([...(late[0] ?? '')]).toHaveLength(POD_SPEECH_FIRST_CHARS)
    expect(within(late)).toBe(true)
  })

  it('drops pieces without words', () => {
    expect(podSpeechSentences('。。\n、、\n…')).toEqual([])
  })
})
