import { createInvitation, type CreateInvitationRequest } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/setup';
import { renderWithI18n } from '../../test/render';
import { Field } from '../components/field';
import { Input } from '../components/input';
import { describeError } from './messages';
import { useProblemHandler } from './use-problem-handler';

function InviteForm() {
  const form = useForm<CreateInvitationRequest>({
    defaultValues: {
      loginMethod: 'EMAIL_PASSWORD',
      name: 'Karim',
      email: '',
      roles: ['SALES_REP'],
    },
  });
  const handleProblem = useProblemHandler();
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await createInvitation(values);
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['email', 'phone', 'name'] });
    }
  });
  return (
    <form onSubmit={submit} noValidate>
      {errors.root?.server ? <p role="alert">{errors.root.server.message}</p> : null}
      <Field label="Email" error={errors.email?.message}>
        {(control) => <Input {...control} {...form.register('email')} />}
      </Field>
      <Field label="Phone" error={errors.phone?.message}>
        {(control) => <Input {...control} {...form.register('phone')} />}
      </Field>
      <button type="submit">Send</button>
    </form>
  );
}

describe('Problem Details → form fields and messages (FE-1.04)', () => {
  it('maps errors[].pointer to the matching fields with translated field codes', async () => {
    server.use(
      http.post(api('/invitations'), () =>
        problem(400, 'VALIDATION_FAILED', {
          errors: [
            { pointer: '/email', code: 'EMAIL_INVALID' },
            { pointer: '/phone', code: 'PHONE_INVALID', detail: 'Use +880…' },
          ],
        }),
      ),
    );
    await renderWithI18n(<InviteForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid phone number.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Check the highlighted fields.');
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus());
  });

  it('maps CONFLICT_DUPLICATE to the field named in data.field', async () => {
    server.use(
      http.post(api('/invitations'), () =>
        problem(409, 'CONFLICT_DUPLICATE', { data: { field: 'email' } }),
      ),
    );
    await renderWithI18n(<InviteForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByText('This email address is already used.')).toBeInTheDocument();
  });

  it('shows non-field errors on the form, translated by code', async () => {
    server.use(
      http.post(api('/invitations'), () =>
        problem(422, 'PLAN_LIMIT_REACHED', { data: { resource: 'users' } }),
      ),
    );
    await renderWithI18n(<InviteForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You've reached your plan's limit for users.",
    );
  });

  it('falls back by HTTP status for unknown codes, in Bangla too', async () => {
    server.use(http.post(api('/invitations'), () => problem(422, 'BRAND_NEW_RULE')));
    await renderWithI18n(<InviteForm />, { language: 'bn' });
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('এটি এখন করা সম্ভব নয়।');
  });

  it('describes non-API errors with the default message', async () => {
    const { i18n } = await renderWithI18n(<span />);
    const { createFormatters } = await import('../i18n/format');
    expect(describeError(i18n.t, createFormatters({ language: 'en' }), new Error('boom'))).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
