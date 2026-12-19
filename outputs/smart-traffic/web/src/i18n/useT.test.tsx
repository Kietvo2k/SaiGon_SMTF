import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider, setMessageSource, translate, useT } from './index';

function Probe() {
  const { t, lang } = useT();
  return <p data-lang={lang}>{t('landing.title')}|{t('greeting', { name: 'An' })}</p>;
}

afterEach(() => {
  setMessageSource(null);
});

describe('useT và từ điển VI/EN', () => {
  it('dịch theo ngôn ngữ mặc định tiếng Việt và thay biến', () => {
    expect(translate('vi', 'landing.title')).toBe('Chọn lối vào phù hợp');
    expect(translate('en', 'landing.title')).toBe('Choose your entry point');
    expect(translate('vi', 'greeting', { name: 'An' })).toBe('greeting');
    expect(translate('vi', 'shell.title', undefined, { 'shell.title': 'Xin chào {name}' })).toBe('Xin chào {name}');
  });

  it('hook đọc ngôn ngữ từ provider, kể cả tiếng Anh', () => {
    const vi = renderToStaticMarkup(
      <I18nProvider initialLang="vi"><Probe /></I18nProvider>
    );
    expect(vi).toContain('data-lang="vi"');
    expect(vi).toContain('Chọn lối vào phù hợp');

    const en = renderToStaticMarkup(
      <I18nProvider initialLang="en"><Probe /></I18nProvider>
    );
    expect(en).toContain('data-lang="en"');
    expect(en).toContain('Choose your entry point');
  });

  it('hook đọc từ điển ngoài (chuẩn bị cho chuỗi sinh từ catalog)', () => {
    setMessageSource({ vi: { 'landing.title': 'Tiêu đề từ nguồn ngoài' } });
    const html = renderToStaticMarkup(
      <I18nProvider initialLang="vi"><Probe /></I18nProvider>
    );
    expect(html).toContain('Tiêu đề từ nguồn ngoài');
  });

  it('bảng messages của provider thắng từ điển ngoài', () => {
    setMessageSource({ vi: { 'landing.title': 'Nguồn ngoài' } });
    const html = renderToStaticMarkup(
      <I18nProvider initialLang="vi" messages={{ 'landing.title': 'Từ provider' }}><Probe /></I18nProvider>
    );
    expect(html).toContain('Từ provider');
  });

  it('thiếu khóa thì trả về chính khóa đó', () => {
    expect(translate('en', 'khong.co.khoa')).toBe('khong.co.khoa');
  });
});
