import {
  authSession,
  ifMatch,
  invalidateApiPath,
  useChangePassword,
  useUpdateMe,
  type Me,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Field,
  Input,
  NativeSelect,
  notifySuccess,
  PageSkeleton,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { changeLanguage, SUPPORTED_LANGUAGES, type Language } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { PasswordInput } from '../auth/password-input';
import { newPasswordField } from '../auth/schemas';

const profileSchema = z.object({
  displayName: z.string().trim().min(1, 'validation.required').max(200),
  language: z.enum(SUPPORTED_LANGUAGES),
});
type ProfileValues = z.infer<typeof profileSchema>;

const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'validation.required').max(200),
  newPassword: newPasswordField,
});
type PasswordValues = z.infer<typeof passwordSchema>;

function ProfileForm({ me }: { me: Me }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const update = useUpdateMe();
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      displayName: me.displayName,
      language: me.language ?? ((i18n.resolvedLanguage ?? 'en') as Language),
    },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync({ data: values, headers: { 'If-Match': ifMatch(me.version) } });
      await changeLanguage(i18n, values.language);
      notifySuccess(t('account.saved'));
      await invalidateApiPath(queryClient, '/api/v1/me');
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['displayName', 'language'] });
    }
  });

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field label={t('account.displayName')} error={fieldError(errors.displayName)}>
        {(control) => <Input {...control} {...form.register('displayName')} autoComplete="name" />}
      </Field>
      <Field label={t('account.language')} error={fieldError(errors.language)}>
        {(control) => (
          <NativeSelect {...control} {...form.register('language')}>
            {SUPPORTED_LANGUAGES.map((language) => (
              <option key={language} value={language} lang={language}>
                {t(`languageName.${language}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <p className="text-sm text-muted-foreground">
        {t('account.loginMethod')}: {t(`loginMethod.${me.loginMethod}`)}
      </p>
      <Button type="submit" className="justify-self-start" loading={isSubmitting}>
        {t('common.save')}
      </Button>
    </form>
  );
}

function ChangePasswordForm() {
  const { t } = useTranslation();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const change = useChangePassword();
  const form = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await change.mutateAsync({ data: values });
      form.reset();
      notifySuccess(t('account.passwordChanged'));
    } catch (error) {
      handleProblem(error, {
        setError: form.setError,
        fields: ['currentPassword', 'newPassword'],
      });
    }
  });

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field label={t('account.currentPassword')} error={fieldError(errors.currentPassword)}>
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('currentPassword')}
            autoComplete="current-password"
          />
        )}
      </Field>
      <Field
        label={t('account.newPassword')}
        hint={t('auth.reset.hint')}
        error={fieldError(errors.newPassword)}
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('newPassword')}
            autoComplete="new-password"
          />
        )}
      </Field>
      <Button type="submit" variant="outline" className="justify-self-start" loading={isSubmitting}>
        {t('account.changePassword')}
      </Button>
    </form>
  );
}

/** DW-AUTH-06: profile, language, password, sign out / sign out everywhere. */
export function AccountPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const handleProblem = useProblemHandler();
  const me = useMe();
  const [confirmAll, setConfirmAll] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  if (!me.data) return <PageSkeleton rows={3} />;

  const signOut = async (everywhere: boolean) => {
    setSigningOut(true);
    try {
      if (everywhere) await authSession.logoutAll();
      else await authSession.logout();
      await navigate('/login', { replace: true });
    } catch (error) {
      handleProblem(error);
    } finally {
      setSigningOut(false);
      setConfirmAll(false);
    }
  };

  return (
    <>
      <PageHeader title={t('account.title')} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('account.profile')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ProfileForm key={me.data.version} me={me.data} />
          </CardContent>
        </Card>
        <div className="grid content-start gap-6">
          {me.data.loginMethod === 'EMAIL_PASSWORD' ? (
            <Card>
              <CardHeader>
                <CardTitle>{t('account.security')}</CardTitle>
              </CardHeader>
              <CardContent>
                <ChangePasswordForm />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>{t('account.sessions')}</CardTitle>
              <CardDescription>{t('account.sessionsDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button variant="outline" loading={signingOut} onClick={() => void signOut(false)}>
                <LogOut aria-hidden="true" />
                {t('account.logout')}
              </Button>
              <Button variant="destructive" onClick={() => setConfirmAll(true)}>
                {t('account.logoutAll')}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={confirmAll}
        onOpenChange={setConfirmAll}
        destructive
        title={t('account.logoutAllConfirmTitle')}
        description={t('account.logoutAllConfirmBody')}
        confirmLabel={t('account.logoutAll')}
        loading={signingOut}
        onConfirm={() => void signOut(true)}
      />
    </>
  );
}
