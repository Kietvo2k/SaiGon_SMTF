import { FormEvent, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { CONFIG, SEED_PASSWORD, seedEmail } from '@/lib/config';
import { signInWithEmail, type FbSession } from '@/lib/backend';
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
        <p className="text-xs text-muted-foreground">{t('citizen.account.registerClosed')}</p>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
