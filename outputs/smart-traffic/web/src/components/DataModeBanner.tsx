import { useT } from '@/i18n';
import { CONFIG } from '@/lib/config';
import type { ModeState } from '@/lib/backend';

/** Nhãn chế độ dữ liệu: "Dữ liệu mẫu" khi chưa nối máy chủ; nhãn nhỏ khi đang dùng Firebase. */
export function DataModeBanner({ mode }: { mode: ModeState }) {
  const { t } = useT();
  if (mode === 'checking') {
    return (
      <p className="text-xs text-muted-foreground" role="status" data-testid="data-mode" data-mode="checking">
        {t('mode.checking')}
      </p>
    );
  }
  if (mode === 'sample') {
    return (
      <p
        className="rounded-lg border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        role="note"
        data-testid="data-mode"
        data-mode="sample"
      >
        <strong>{t('mode.sample.title')}.</strong> {t('mode.sample.body')}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted-foreground" data-testid="data-mode" data-mode="firebase">
      {CONFIG.useEmulator ? t('mode.firebase.emulator') : t('mode.firebase.live')}
    </p>
  );
}
