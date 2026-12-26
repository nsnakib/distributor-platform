import { requestStaffOtp, useLogin } from '@distributor/api-client';
import {
  Alert,
  Button,
  Field,
  Input,
  PhoneRequestForm,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { useCompleteSignIn } from '../../auth/use-complete-sign-in';
import { PasswordInput } from './password-input';
import { loginSchema, type LoginValues } from './schemas';

type LoginTab = 'email' | 'phone';
const TAB_KEY = 'dp.loginTab';

const readLastTab = (): LoginTab => {
  try {
    return localStorage.getItem(TAB_KEY) === 'phone' ? 'phone' : 'email';
  } catch {
    return 'email';
  }
};

export interface LoginLocationState {
  message?: string;
  phone?: string;
}

function EmailLoginForm() {
  const { t } = useTranslation();
  const completeSignIn = useCompleteSignIn();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const login = useLogin();
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const response = await login.mutateAsync({ data: values });
      completeSignIn(response.data);
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['email', 'password'] });
    }
  });

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field label={t('auth.email')} error={fieldError(errors.email)}>
        {(control) => (
          <Input
            {...control}
            {...form.register('email')}
            type="email"
            inputMode="email"
            autoComplete="username"
            dir="ltr"
          />
        )}
      </Field>
      <Field label={t('auth.password')} error={fieldError(errors.password)}>
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('password')}
            autoComplete="current-password"
          />
        )}
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
        {t('auth.signIn')}
      </Button>
      <Link
        to="/forgot-password"
        className="text-sm text-primary underline-offset-4 hover:underline"
      >
        {t('auth.forgotPassword')}
      </Link>
    </form>
  );
}

function LoginTabs({ initialTab }: { initialTab?: LoginTab }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;
  const [tab, setTab] = useState<LoginTab>(initialTab ?? readLastTab());

  const changeTab = (value: string) => {
    const next: LoginTab = value === 'phone' ? 'phone' : 'email';
    setTab(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // ignore blocked storage
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t('auth.signInTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('auth.signInSubtitle')}</p>
      </div>
      {state.message ? <Alert variant="info">{state.message}</Alert> : null}
      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          <TabsTrigger value="email">{t('auth.tabEmail')}</TabsTrigger>
          <TabsTrigger value="phone">{t('auth.tabPhone')}</TabsTrigger>
        </TabsList>
        <TabsContent value="email">
          <EmailLoginForm />
        </TabsContent>
        <TabsContent value="phone">
          <PhoneRequestForm
            defaultPhone={state.phone ?? ''}
            onRequest={async (phone) => {
              const response = await requestStaffOtp({ phone });
              await navigate(`/login/phone/verify${location.search}`, {
                state: { phone, challenge: response.data },
              });
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** DW-AUTH-01: email + password, or phone (D46). */
export function LoginPage() {
  return <LoginTabs />;
}

/** DW-AUTH-07 step 1 (`/login/phone`). */
export function PhoneLoginPage() {
  return <LoginTabs initialTab="phone" />;
}
