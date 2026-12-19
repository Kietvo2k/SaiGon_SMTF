import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { Building2, LayoutDashboard, Map, Moon, ShieldCheck, Sun, UserRound, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Toaster } from '@/components/ui/sonner';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

const THEME_KEY = 'smtf.theme';

function readInitialTheme(): boolean {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

const NAV_ITEMS = [
  { to: '/', key: 'nav.home', icon: Home, end: true },
  { to: '/citizen', key: 'nav.citizen', icon: UserRound, end: false },
  { to: '/officer', key: 'nav.officer', icon: ShieldCheck, end: false },
  { to: '/admin', key: 'nav.admin', icon: Building2, end: false },
  { to: '/3d', key: 'nav.threeD', icon: Map, end: false }
] as const;

export function AppShell({ children }: { children?: ReactNode }) {
  const { t, lang, toggleLang } = useT();
  const [dark, setDark] = useState<boolean>(() => readInitialTheme());
  const location = useLocation();

  useEffect(() => {
    try {
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
      localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
    } catch {
      /* không có DOM hoặc bộ nhớ bị chặn */
    }
  }, [dark]);

  const roleHint = location.pathname.startsWith('/officer')
    ? 'nav.officer'
    : location.pathname.startsWith('/citizen')
      ? 'nav.citizen'
      : location.pathname.startsWith('/admin')
        ? 'nav.admin'
        : location.pathname.startsWith('/3d')
          ? 'nav.threeD'
          : null;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-primary focus:px-3 focus:py-1 focus:text-primary-foreground"
      >
        {t('shell.skipToContent')}
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="flex min-h-14 items-center gap-3 px-3 py-2 sm:px-4">
          <LayoutDashboard className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[13px] font-semibold leading-tight sm:text-base" title={t('shell.title')}>
              {t('shell.title')}
            </h1>
            {roleHint && (
              <p className="hidden text-xs text-muted-foreground sm:block">{t(roleHint)}</p>
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleLang}
            aria-label={lang === 'vi' ? t('shell.toEnglish') : t('shell.toVietnamese')}
          >
            {lang === 'vi' ? 'EN' : 'VI'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setDark(current => !current)}
            aria-label={dark ? t('shell.toLight') : t('shell.toDark')}
            aria-pressed={dark}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        <aside className="hidden w-56 shrink-0 border-r md:block">
          <nav aria-label={t('nav.label')} className="sticky top-14 flex flex-col gap-1 p-3">
            {NAV_ITEMS.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-secondary text-secondary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  )
                }
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {t(item.key)}
              </NavLink>
            ))}
            <Separator className="my-3" />
            <p className="px-3 text-xs text-muted-foreground">{t('shell.title')}</p>
          </nav>
        </aside>

        <main id="main-content" className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 md:pb-8">
          {children ?? <Outlet />}
        </main>
      </div>

      <nav
        aria-label={t('nav.label')}
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-background/95 backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium',
                isActive ? 'text-primary' : 'text-muted-foreground'
              )
            }
          >
            <item.icon className="h-4 w-4" aria-hidden="true" />
            <span className="truncate">{t(item.key)}</span>
          </NavLink>
        ))}
      </nav>

      <Toaster />
    </div>
  );
}

export function Component() {
  return <AppShell />;
}

