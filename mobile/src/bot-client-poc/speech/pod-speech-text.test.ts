import { describe, expect, it } from 'vitest'
import {
  POD_SPEECH_FIRST_CHARS,
  POD_SPEECH_MAX_SENTENCES,
  POD_SPEECH_SENTENCE_CHARS,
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
    expect(podSpeechText('資料/週次/会議メモ.md を見てください')).toBe('会議メモを見てください。')
    expect(podSpeechText('はい/いいえで答えてください')).toBe('はい/いいえで答えてください。')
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

  it('drops pieces without words', () => {
    expect(podSpeechSentences('。。\n、、\n…')).toEqual([])
  })
})
