import { FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { LogIn, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';
import { CONFIG, SEED_PASSWORD, seedEmail } from '@/lib/config';
import {
  SAMPLE_OFFICER_ID_HINTS,
  registerOfficerApplication,
  type OfficerAccount,
  type OfficerApplication
} from '@/data/officer';
import { SosLink } from './SosLink';
import { officerErrorText } from './labels';

interface AuthProps {
  notice?: string;
  /** true: đăng nhập/đăng ký bằng Firebase Auth (email); false: chế độ "Dữ liệu mẫu" cục bộ. */
  firebase: boolean;
  onFirebaseLogin: (email: string, password: string) => Promise<void>;
  onFirebaseRegister: (input: { email: string; password: string; fullName: string; identityNumber: string }) => Promise<void>;
  onSample: () => void;
  onLocalRegistered: (application: OfficerApplication) => void;
}

// Tài khoản mẫu của emulator (firebase/seed-data.mjs); chỉ hiện nút điền khi nối Firebase Emulator.
const EMULATOR_STAFF = (['officer1', 'commander1', 'admin1'] as const).map(label => ({ label, email: seedEmail(label) }));

export function OfficerAuth({ notice, firebase, onFirebaseLogin, onFirebaseRegister, onSample, onLocalRegistered }: AuthProps) {
  const { t } = useT();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [sampleIdNumber, setSampleIdNumber] = useState(SAMPLE_OFFICER_ID_HINTS[0]);

  const passwordBytes = useMemo(() => new TextEncoder().encode(password).length, [password]);
  const registerValid =
    (firebase
      ? /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,20}$/.test(username.trim())
      : /^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())) &&
    password.length >= 8 &&
    passwordBytes <= 72 &&
    displayName.trim().length >= 2 &&
    /^\d{9,12}$/.test(sampleIdNumber.trim());

  const usernameLabel = firebase ? t('officer.auth.emailLogin') : t('officer.auth.username');

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onFirebaseLogin(username.trim(), password);
    } catch (err) {
      setError(officerErrorText(t, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  const submitRegister = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (firebase) {
        await onFirebaseRegister({
          email: username.trim(),
          password,
          fullName: displayName.trim(),
          identityNumber: sampleIdNumber.trim()
        });
        return;
      }
      const application = registerOfficerApplication({
        username,
        password,
        displayName,
        email,
        sampleIdNumber
      });
      setPassword('');
      onLocalRegistered(application);
    } catch (err) {
      setError(officerErrorText(t, err));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4 py-1 sm:py-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">{t('officer.auth.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('officer.auth.subtitle')}</p>
        </div>
        <SosLink />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Card>
          <CardContent className="space-y-4 pt-6">
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label={t('officer.auth.title')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
                  mode === 'login' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'
                )}
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {t('officer.auth.loginTab')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => switchMode('register')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
                  mode === 'register' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'
                )}
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {t('officer.auth.registerTab')}
              </button>
            </div>

            {mode === 'login' && !firebase ? (
              <p className="rounded-lg border bg-muted px-3 py-2 text-sm text-muted-foreground" role="status" data-testid="login-needs-server">
                {t('officer.auth.loginNeedsServer')}
              </p>
            ) : mode === 'login' ? (
              <form className="max-w-md space-y-3" onSubmit={submitLogin}>
                <div className="space-y-1.5">
                  <Label htmlFor="officer-login-username">{usernameLabel}</Label>
                  <Input
                    id="officer-login-username"
                    value={username}
                    onChange={event => setUsername(event.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="officer-login-password">{t('officer.auth.password')}</Label>
                  <Input
                    id="officer-login-password"
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </div>
                {!firebase && <p className="text-xs text-muted-foreground">{t('officer.auth.loginHint')}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" disabled={busy}>
                    {busy ? t('officer.auth.loggingIn') : t('officer.auth.login')}
                  </Button>
                  {firebase && CONFIG.useEmulator && EMULATOR_STAFF.map(item => (
                    <Button
                      key={item.label}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setUsername(item.email);
                        setPassword(SEED_PASSWORD);
                      }}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </form>
            ) : (
              <form className="max-w-md space-y-3" onSubmit={submitRegister}>
                <p className="text-sm text-muted-foreground">{t('officer.auth.registerIntro')}</p>
                <div className="space-y-1.5">
                  <Label htmlFor="officer-register-username">{usernameLabel}</Label>
                  <Input
                    id="officer-register-username"
                    value={username}
                    onChange={event => setUsername(event.target.value)}
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="officer-register-name">{t('officer.auth.fullName')}</Label>
                  <Input
                    id="officer-register-name"
                    value={displayName}
                    onChange={event => setDisplayName(event.target.value)}
                    autoComplete="name"
                    required
                  />
                </div>
                {!firebase && (
                <div className="space-y-1.5">
                  <Label htmlFor="officer-register-email">{t('officer.auth.email')}</Label>
                  <Input
                    id="officer-register-email"
                    type="email"
                    value={email}
                    onChange={event => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="officer-register-sample-id">{t('officer.auth.sampleId')}</Label>
                  <Input
                    id="officer-register-sample-id"
                    value={sampleIdNumber}
                    onChange={event => setSampleIdNumber(event.target.value)}
                    inputMode="numeric"
                    maxLength={12}
                    required
                  />
                  <p className="text-xs text-muted-foreground">{t('officer.auth.sampleIdHint')}</p>
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t('officer.auth.sampleIdHints')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SAMPLE_OFFICER_ID_HINTS.map(hint => (
                        <Button
                          key={hint}
                          type="button"
                          size="sm"
                          variant={sampleIdNumber === hint ? 'default' : 'outline'}
                          onClick={() => setSampleIdNumber(hint)}
                        >
                          {hint}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="officer-register-password">{t('officer.auth.password')}</Label>
                  <Input
                    id="officer-register-password"
                    type="password"
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                    autoComplete="new-password"
                    required
                  />
                  <p className="text-xs text-muted-foreground">{t('officer.error.PASSWORD_WEAK')}</p>
                </div>
                <Button type="submit" disabled={busy || !registerValid}>
                  {busy ? t('officer.auth.registering') : t('officer.auth.register')}
                </Button>
              </form>
            )}

            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            {notice && !error && (
              <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="status">
                {notice}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{t('officer.auth.sampleTitle')}</CardTitle>
            <CardDescription>{t('officer.auth.sampleHint')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button type="button" variant="outline" className="w-full" onClick={onSample}>
              {t('officer.auth.sampleButton')}
            </Button>
            <Button asChild variant="link" size="sm" className="h-auto px-0">
              <Link to="/officer/policy">{t('officer.auth.openPolicy')}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

interface StatusScreenProps {
  account: OfficerAccount;
  onCheck: () => void;
  onSignOut: () => void;
}

export function RegistrationStatusScreen({ account, onCheck, onSignOut }: StatusScreenProps) {
  const { t } = useT();
  const pending = account.status === 'pending';
  return (
    <section className="mx-auto w-full max-w-3xl space-y-4 py-1 sm:py-2" aria-label={pending ? t('officer.auth.pendingTitle') : t('officer.auth.rejectedTitle')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {pending ? t('officer.auth.pendingTitle') : t('officer.auth.rejectedTitle')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('officer.signedInAs', {
              name: account.displayName || account.username,
              role: pending ? t('officer.application.pending') : t('officer.application.rejected')
            })}
          </p>
        </div>
        <SosLink />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">{account.displayName || account.username}</CardTitle>
            <Badge variant={pending ? 'secondary' : 'destructive'}>
              {pending ? t('officer.application.pending') : t('officer.application.rejected')}
            </Badge>
          </div>
          <CardDescription>
            {pending
              ? t('officer.auth.pendingBody', {
                  name: account.displayName || account.username,
                  sampleId: account.sampleIdNumber ?? '–'
                })
              : t('officer.auth.rejectedBody', { name: account.displayName || account.username })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          {pending && (
            <Button type="button" size="sm" onClick={onCheck}>
              {t('officer.auth.checkStatus')}
            </Button>
          )}
          {pending && (
            <Button asChild size="sm" variant="outline">
              <Link to="/admin">{t('officer.auth.openAdmin')}</Link>
            </Button>
          )}
          <Button asChild size="sm" variant="outline">
            <Link to="/officer/policy">{t('officer.policy.link')}</Link>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onSignOut}>
            {t('officer.auth.backToLogin')}
          </Button>
        </CardContent>
      </Card>
    </section>
  );
}
