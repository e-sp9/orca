export const sectionsJa = {
  newName: '新しいセクション名',
  name: 'セクション名',
  addSection: 'セクションを追加',
  add: '追加',
  createNamed: (preset: string) => `セクション「${preset}」を作成`,
  organize: 'セクションを整理',
  intro:
    'セクションを作ると、一覧の Bot を「仕事」「個人開発」のように分けて、絞り込んだり折りたたんだりできます。',
  confirmRemove: (total: number) =>
    `削除しますか？ 所属 ${total} 件の Bot は「セクションなし」に戻ります。`,
  remove: '削除する',
  deleteSection: 'このセクションを削除',
  newSection: '新しいセクション',
  all: 'すべて',
  edit: '編集',
  botSection: (name: string) => `${name} のセクション`,
  none: 'なし',
  createAndAdd: '新しいセクションを作って入れる',
  addBot: 'Bot を追加',
  hint: 'タップで入れたり外したりできます。1 つの Bot は 1 つのセクションに入ります。',
  noBots: 'Bot がまだありません',
  loadFailed: 'セクションを読み込めませんでした',
  saveFailed: 'セクションを保存できませんでした'
} as const
