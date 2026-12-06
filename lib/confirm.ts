/**
 * アプリ共通の確認ダイアログ型。
 * ブラウザ標準の confirm() は OS 依存の白いポップアップになり
 * マイクラ GUI のテーマから浮くため、アプリ内モーダルで置き換える。
 * 実装は components/ConfirmDialog.tsx、呼び出しは AppShell の `ask`。
 */
export type AskConfirm = (opts: {
  title: string;
  body?: string;
  okLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}) => Promise<boolean>;
