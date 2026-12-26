import {
  invalidateApiPath,
  StaffRole,
  useCreateInvitation,
  type CreateInvitationRequest,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  E164_PATTERN,
  Field,
  Input,
  normalizePhone,
  notifySuccess,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { RoleCheckboxes } from './role-checkboxes';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const inviteSchema = z
  .object({
    loginMethod: z.enum(['EMAIL_PASSWORD', 'PHONE_OTP']),
    name: z.string().trim().min(1, 'validation.required').max(200),
    email: z.string().trim().max(254),
    phone: z.string().trim().max(20),
    roles: z.array(z.enum(Object.values(StaffRole))).min(1, 'validation.rolesMin'),
  })
  .superRefine((values, ctx) => {
    if (values.loginMethod === 'EMAIL_PASSWORD' && !EMAIL.test(values.email)) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: values.email ? 'validation.email' : 'validation.required',
      });
    }
    if (values.loginMethod === 'PHONE_OTP' && !E164_PATTERN.test(normalizePhone(values.phone))) {
      ctx.addIssue({
        code: 'custom',
        path: ['phone'],
        message: values.phone ? 'validation.phone' : 'validation.required',
      });
    }
  });

type InviteValues = z.infer<typeof inviteSchema>;

const defaults: InviteValues = {
  loginMethod: 'EMAIL_PASSWORD',
  name: '',
  email: '',
  phone: '',
  roles: [],
};

/** Only the identifier for the chosen method is sent (the schema rejects unknown properties). */
const toRequest = (values: InviteValues): CreateInvitationRequest => ({
  loginMethod: values.loginMethod,
  name: values.name,
  roles: values.roles,
  ...(values.loginMethod === 'EMAIL_PASSWORD'
    ? { email: values.email }
    : { phone: normalizePhone(values.phone) }),
});

/** DW-SET-06: invite by email link or SMS link (D46). */
export function InviteUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const create = useCreateInvitation();
  const rolesHintId = useId();
  // One idempotency key per invitation attempt: a retried submit never sends two invitations.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: defaults,
  });
  const { errors, isSubmitting } = form.formState;
  const loginMethod = useWatch({ control: form.control, name: 'loginMethod' });

  const close = (next: boolean) => {
    if (!next) {
      form.reset(defaults);
      setIdempotencyKey(crypto.randomUUID());
    }
    onOpenChange(next);
  };

  const submit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync({
        data: toRequest(values),
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      notifySuccess(t('invitations.dialog.sent', { name: values.name }));
      await Promise.all([
        invalidateApiPath(queryClient, '/api/v1/invitations'),
        invalidateApiPath(queryClient, '/api/v1/users'),
      ]);
      close(false);
    } catch (error) {
      handleProblem(error, {
        setError: form.setError,
        fields: ['email', 'phone', 'name', 'roles', 'loginMethod'],
      });
    }
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('invitations.dialog.title')}</DialogTitle>
          <DialogDescription>{t('invitations.dialog.description')}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="grid gap-4">
          {errors.root?.server?.message ? (
            <Alert variant="destructive">{errors.root.server.message}</Alert>
          ) : null}
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">
              {t('invitations.dialog.loginMethod')}
            </legend>
            {(['EMAIL_PASSWORD', 'PHONE_OTP'] as const).map((method) => (
              <label
                key={method}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary"
              >
                <input
                  type="radio"
                  value={method}
                  {...form.register('loginMethod')}
                  className="mt-1 size-4 accent-[var(--color-primary)]"
                />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{t(`loginMethod.${method}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(
                      method === 'EMAIL_PASSWORD'
                        ? 'invitations.dialog.emailMethodHint'
                        : 'invitations.dialog.phoneMethodHint',
                    )}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <Field label={t('invitations.dialog.name')} error={fieldError(errors.name)}>
            {(control) => <Input {...control} {...form.register('name')} autoComplete="off" />}
          </Field>
          {loginMethod === 'EMAIL_PASSWORD' ? (
            <Field label={t('invitations.dialog.email')} error={fieldError(errors.email)}>
              {(control) => (
                <Input {...control} {...form.register('email')} type="email" dir="ltr" />
              )}
            </Field>
          ) : (
            <Field
              label={t('invitations.dialog.phone')}
              hint={t('otp.phoneHint')}
              error={fieldError(errors.phone)}
            >
              {(control) => (
                <Input
                  {...control}
                  {...form.register('phone')}
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  placeholder="+8801711000000"
                />
              )}
            </Field>
          )}
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t('invitations.dialog.roles')}</legend>
            <Controller
              control={form.control}
              name="roles"
              render={({ field }) => (
                <RoleCheckboxes
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(errors.roles)}
                  describedBy={errors.roles ? rolesHintId : undefined}
                />
              )}
            />
            {errors.roles ? (
              <p id={rolesHintId} className="text-sm font-medium text-destructive">
                {fieldError(errors.roles)}
              </p>
            ) : null}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {t('invitations.dialog.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
