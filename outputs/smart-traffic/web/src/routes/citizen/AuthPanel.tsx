import { FormEvent, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useT } from '@/i18n';
import { CitizenDataError, loginCitizen, registerCitizen } from '@/data/citizen';
import { errorText } from './labels';

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
const EMAIL_RE = /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,20}$/;
const PHONE_RE = /^0[0-9]{8,10}$/;

interface Props {
  onLoggedIn: (token: string) => void;
}

export function AuthPanel({ onLoggedIn }: Props) {
  const { t, lang } = useT();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const signIn = async (user: string, pw: string) => {
    const body = await loginCitizen(user, pw);
    if (body.role !== 'citizen') throw new CitizenDataError('NOT_CITIZEN', 'Trang này dành cho công dân');
    onLoggedIn(body.access_token);
  };

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(username.trim(), password);
    } catch (err) {
      setError(errorText(t, lang, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const submitRegister = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const user = username.trim();
    try {
      await registerCitizen({
        username: user,
        password,
        full_name: fullName.trim(),
        email: email.trim(),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      await signIn(user, password);
    } catch (err) {
      setError(errorText(t, lang, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const passwordBytes = useMemo(() => new TextEncoder().encode(password).length, [password]);
  const registerValid =
    USERNAME_RE.test(username.trim()) &&
    password.length >= 8 &&
    passwordBytes <= 72 &&
    fullName.trim().length >= 2 &&
    EMAIL_RE.test(email.trim()) &&
    (!phone.trim() || PHONE_RE.test(phone.trim()));

  return (
    <Card aria-label={t('citizen.account.title')}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{t('citizen.account.title')}</CardTitle>
        <CardDescription>{t('citizen.account.intro')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label={t('citizen.account.title')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={
              mode === 'login'
                ? 'rounded-md bg-background px-3 py-1.5 text-sm font-medium text-foreground shadow-sm'
                : 'rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground'
            }
          >
            {t('citizen.account.loginTab')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
            className={
              mode === 'register'
                ? 'rounded-md bg-background px-3 py-1.5 text-sm font-medium text-foreground shadow-sm'
                : 'rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground'
            }
          >
            {t('citizen.account.registerTab')}
          </button>
        </div>

        {mode === 'login' ? (
          <form className="max-w-md space-y-3" onSubmit={submitLogin}>
            <div className="space-y-1.5">
              <Label htmlFor="login-username">{t('citizen.account.username')}</Label>
              <Input
                id="login-username"
                value={username}
                onChange={event => setUsername(event.target.value)}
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
            <Button type="submit" disabled={busy}>
              {busy ? t('citizen.account.loggingIn') : t('citizen.account.login')}
            </Button>
          </form>
        ) : (
          <form className="max-w-md space-y-3" onSubmit={submitRegister}>
            <div className="space-y-1.5">
              <Label htmlFor="register-username">{t('citizen.account.username')}</Label>
              <Input
                id="register-username"
                value={username}
                onChange={event => setUsername(event.target.value)}
                autoComplete="username"
                required
              />
              <p className={username && !USERNAME_RE.test(username.trim()) ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                {t('citizen.account.usernameHint')}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-fullname">{t('citizen.account.fullName')}</Label>
              <Input
                id="register-fullname"
                value={fullName}
                onChange={event => setFullName(event.target.value)}
                autoComplete="name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-email">{t('citizen.account.email')}</Label>
              <Input
                id="register-email"
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
              <p className="text-xs text-muted-foreground">{t('citizen.account.emailHint')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="register-phone">{t('citizen.account.phoneOptional')}</Label>
              <Input
                id="register-phone"
                type="tel"
                value={phone}
                onChange={event => setPhone(event.target.value)}
                autoComplete="tel"
                placeholder="09xxxxxxxx"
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
              <p className={password && (password.length < 8 || passwordBytes > 72) ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                {t('citizen.account.passwordHint')}
              </p>
            </div>
            <Button type="submit" disabled={busy || !registerValid}>
              {busy ? t('citizen.account.registering') : t('citizen.account.registerSubmit')}
            </Button>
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
