import {
  ApiError,
  authSession,
  previewInvitation,
  tenantQueryKey,
  useAcceptInvitation,
  type InvitationPreview,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  PageSkeleton,
  useErrorMessage,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { clearFragment, readFragmentParam } from '../../lib/fragment';
import { PasswordInput } from './password-input';
import { newPasswordField } from './schemas';

const INVITATION_ERRORS = new Set(['INVITATION_INVALID', 'INVITATION_EXPIRED']);

const acceptSchema = (needsPassword: boolean) =>
  z
    .object({
      name: z.string().trim().min(1, 'validation.required').max(200),
      password: needsPassword ? newPasswordField : z.string().optional(),
      confirmPassword: z.string().optional(),
    })
    .refine((values) => !needsPassword || values.password === values.confirmPassword, {
      message: 'validation.passwordMatch',
      path: ['confirmPassword'],
    });

type AcceptValues = z.infer<ReturnType<typeof acceptSchema>>;

function AcceptForm({ token, preview }: { token: string; preview: InvitationPreview }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const formatters = useFormatters();
  const accept = useAcceptInvitation();
  const [fatal, setFatal] = useState<string | null>(null);
  const needsPassword = preview.loginMethod === 'EMAIL_PASSWORD';
  const schema = useMemo(() => acceptSchema(needsPassword), [needsPassword]);
  const form = useForm<AcceptValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: preview.name ?? '', password: '', confirmPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ name, password }) => {
    try {
      const response = await accept.mutateAsync({
        data: { token, name, ...(needsPassword && password ? { password } : {}) },
      });
      if (response.status === 200) {
        // EMAIL_PASSWORD: the account is created and signed in.
        authSession.setSession(response.data);
        await navigate('/', { replace: true });
      } else {
        // PHONE_OTP (204): the user signs in with a code next (D46).
        await navigate('/login/phone', {
          replace: true,
          state: { phone: preview.phone, message: t('auth.invite.acceptedPhone') },
        });
      }
    } catch (error) {
      if (error instanceof ApiError && INVITATION_ERRORS.has(error.code)) {
        setFatal(describe(error));
        return;
      }
      if (error instanceof ApiError && error.code === 'PASSWORD_POLICY_VIOLATION') {
        form.setError(
          'password',
          { type: error.code, message: describe(error) },
          { shouldFocus: true },
        );
        return;
      }
      handleProblem(error, { setError: form.setError, fields: ['name', 'password'] });
    }
  });

  if (fatal) return <Alert variant="destructive">{fatal}</Alert>;

  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">
        {t('auth.invite.title', { tenant: preview.tenantName })}
      </h1>
      <dl className="grid gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <dt className="text-muted-foreground">{t('auth.invite.roles')}:</dt>
          <dd className="flex flex-wrap gap-1">
            {preview.roles.map((role) => (
              <Badge key={role}>{t(`roles.${role}`)}</Badge>
            ))}
          </dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="text-muted-foreground">{t('auth.invite.loginMethod')}:</dt>
          <dd>
            {t(`loginMethod.${preview.loginMethod}`)}
            {(preview.email ?? preview.phone) ? (
              <span dir="ltr" className="ms-1 font-medium">
                ({preview.email ?? preview.phone})
              </span>
            ) : null}
          </dd>
        </div>
        <p className="text-muted-foreground">
          {t('auth.invite.expires', { date: formatters.dateTime(preview.expiresAt) })}
        </p>
      </dl>
      <form noValidate onSubmit={submit} className="grid gap-4">
        {errors.root?.server?.message ? (
          <Alert variant="destructive">{errors.root.server.message}</Alert>
        ) : null}
        <Field label={t('auth.invite.name')} error={fieldError(errors.name)}>
          {(control) => <Input {...control} {...form.register('name')} autoComplete="name" />}
        </Field>
        {needsPassword ? (
          <>
            <Field
              label={t('auth.invite.password')}
              hint={t('auth.reset.hint')}
              error={fieldError(errors.password)}
            >
              {(control) => (
                <PasswordInput
                  {...control}
                  {...form.register('password')}
                  autoComplete="new-password"
                />
              )}
            </Field>
            <Field
              label={t('auth.invite.confirmPassword')}
              error={fieldError(errors.confirmPassword)}
            >
              {(control) => (
                <PasswordInput
                  {...control}
                  {...form.register('confirmPassword')}
                  autoComplete="new-password"
                />
              )}
            </Field>
          </>
        ) : null}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {t('auth.invite.accept')}
        </Button>
      </form>
    </div>
  );
}

/** DW-AUTH-04 (`/invite#token=...`): preview, then accept. */
export function AcceptInvitationPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const [token] = useState(() => readFragmentParam('token'));
  useEffect(() => clearFragment(), []);

  // POST /auth/invitations/preview takes the token in the body, so it stays out of URLs and logs.
  // It is read-only, so it runs as a query; the single-use token is never refetched in the
  // background (no focus or reconnect refetch).
  const preview = useQuery<InvitationPreview, ApiError>({
    queryKey: tenantQueryKey(['invitation-preview', token ?? '']),
    queryFn: async ({ signal }) =>
      (await previewInvitation({ token: token ?? '' }, { signal })).data,
    enabled: Boolean(token),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (!token) return <Alert variant="destructive">{t('auth.invite.missingToken')}</Alert>;
  if (preview.isPending) return <PageSkeleton rows={3} label={t('auth.invite.loading')} />;
  if (preview.isError) {
    const error = preview.error;
    if (INVITATION_ERRORS.has(error.code)) {
      return (
        <div className="grid gap-4">
          <Alert variant="destructive">{describe(error)}</Alert>
          <Button asChild variant="outline">
            <Link to="/login">{t('auth.invite.goToLogin')}</Link>
          </Button>
        </div>
      );
    }
    return (
      <ErrorState
        message={describe(error)}
        requestId={error.requestId}
        onRetry={() => void preview.refetch()}
      />
    );
  }
  return <AcceptForm token={token} preview={preview.data} />;
}
