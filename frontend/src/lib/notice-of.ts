import type { NoticeValue } from './use-notice';

/** A screen's own message string as a Notice value: no text, no message (#1460). */
export function noticeOf(
  text: string | null | undefined,
  kind: NoticeValue['kind'] = 'error',
): NoticeValue | undefined {
  return text ? { kind, text } : undefined;
}
