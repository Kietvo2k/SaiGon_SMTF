import { FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { CONFIG, SEED_PASSWORD, seedEmail } from '@/lib/config';
import { createAccount, currentSession, signInWithEmail, type FbSession } from '@/lib/backend';
import { registerCitizenOnServer } from '@/data/citizen-firebase';
import { errorText } from './labels';

// Tài khoản mẫu của emulator (firebase/seed-data.mjs); chỉ hiện nút điền khi nối Firebase Emulator.

interface Props {
  onLoggedIn: (session: FbSession) => void;
}

export function AuthPanel({ onLoggedIn }: Props) {
  const { t, lang } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const passwordBytes = new TextEncoder().encode(password).length;
  const registerValid = displayName.trim().length >= 2 && /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,20}$/.test(email.trim())
    && password.length >= 8 && passwordBytes <= 72;

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  // Tạo tài khoản Firebase Auth (email + mật khẩu), xin vai trò công dân ở máy chủ rồi làm mới ID token để nhận claim.
  const submitRegister = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await createAccount(email.trim(), password, displayName.trim());
      await registerCitizenOnServer({ displayName: displayName.trim() });
      const session = await currentSession(true);
      if (!session) throw new Error('SESSION');
      onLoggedIn(session);
    } catch (err) {
      setError(errorText(t, lang, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLoggedIn(await signInWithEmail(email.trim(), password));
    } catch (err) {
      setError(errorText(t, lang, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <Card aria-label={t('citizen.account.title')}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('citizen.account.title')}</CardTitle>
        <CardDescription>{t('citizen.account.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid max-w-md grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label={t('citizen.account.title')}>
          {(['login', 'register'] as const).map(key => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => switchMode(key)}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium',
                mode === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground',
              )}
            >
              {key === 'login' ? t('citizen.account.loginTab') : t('citizen.account.registerTab')}
            </button>
          ))}
        </div>
        {mode === 'register' ? (
          <form className="max-w-md space-y-3" onSubmit={submitRegister} aria-label={t('citizen.account.registerTab')}>
            <p className="text-sm text-muted-foreground">{t('citizen.account.registerIntro')}</p>
            <div className="space-y-1.5">
              <Label htmlFor="register-name">{t('citizen.account.fullName')}</Label>
              <Input
                id="register-name"
                value={displayName}
                onChange={event => setDisplayName(event.target.value)}
                autoComplete="name"
                maxLength={120}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-email">{t('citizen.account.emailLogin')}</Label>
              <Input
                id="register-email"
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-password">{t('citizen.account.password')}</Label>
              <Input
                id="register-password"
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
              <p className="text-xs text-muted-foreground">{t('citizen.account.passwordHint')}</p>
            </div>
            <Button type="submit" disabled={busy || !registerValid}>
              {busy ? t('citizen.account.registering') : t('citizen.account.registerSubmit')}
            </Button>
          </form>
        ) : (
        <form className="max-w-md space-y-3" onSubmit={submitLogin}>
          <div className="space-y-1.5">
            <Label htmlFor="login-email">{t('citizen.account.emailLogin')}</Label>
            <Input
              id="login-email"
              type="email"
              value={email}
              onChange={event => setEmail(event.target.value)}
              autoComplete="username"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="login-password">{t('citizen.account.password')}</Label>
            <Input
              id="login-password"
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? t('citizen.account.loggingIn') : t('citizen.account.login')}
            </Button>
            {CONFIG.useEmulator && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEmail(seedEmail('citizen1'));
                  setPassword(SEED_PASSWORD);
                }}
              >
                {t('citizen.account.sampleFill')}
              </Button>
            )}
          </div>
        </form>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
