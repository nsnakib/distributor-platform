import {
  invalidateApiPath,
  isApiError,
  useGetOnboardingChecklist,
  useGoLive,
  type OnboardingChecklist,
  type OnboardingStep,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  ErrorState,
  Field,
  Input,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Circle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useMe } from '../../auth/use-me';
import { usePermission, usePermissions } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { isIsoDate, todayIn } from '../../lib/dates';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { missingStepsOf, STEP_LINKS } from './onboarding-config';

function StepRow({ step }: { step: OnboardingStep }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  const link = STEP_LINKS[step.key];
  const title = t(`onboarding.steps.${step.key}.title`);
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-4">
      <div className="flex items-start gap-3">
        {step.done ? (
          <CircleCheck className="mt-0.5 size-5 text-success" aria-hidden="true" />
        ) : (
          <Circle className="mt-0.5 size-5 text-muted-foreground" aria-hidden="true" />
        )}
        <div className="grid gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{title}</h3>
            <Badge
              variant={step.done ? 'success' : 'warning'}
              data-state={step.done ? 'done' : 'todo'}
            >
              {step.done ? t('onboarding.done') : t('onboarding.todo')}
            </Badge>
            <Badge variant="outline">
              {step.required ? t('onboarding.required') : t('onboarding.optional')}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {t(`onboarding.steps.${step.key}.description`)}
          </p>
          <p className="text-sm">
            {t('onboarding.count', { count: step.count, formatted: formatters.number(step.count) })}
          </p>
        </div>
      </div>
      {permissions.has(link.permission) ? (
        <Button asChild variant={step.done ? 'outline' : 'default'} size="sm">
          <Link
            to={link.to}
            aria-label={t(step.done ? 'onboarding.reviewFor' : 'onboarding.openFor', { title })}
          >
            {step.done ? t('onboarding.review') : t('onboarding.open')}
          </Link>
        </Button>
      ) : null}
    </li>
  );
}

function GoLivePanel({ checklist }: { checklist: OnboardingChecklist }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const me = useMe();
  const queryClient = useQueryClient();
  const { allowed: canManage = false } = usePermission('settings.manage');
  const goLive = useGoLive();
  const idempotency = useFormIdempotencyKey();
  const [date, setDate] = useState(() => todayIn(me.data?.tenant.timeZone));
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);

  if (checklist.live) {
    return (
      <Alert variant="success" title={t('onboarding.live.title')}>
        {t('onboarding.live.body', {
          date: checklist.goLiveDate ? formatters.date(checklist.goLiveDate) : '—',
        })}
      </Alert>
    );
  }

  const dateInvalid = !isIsoDate(date);
  const submit = async () => {
    setProblem(null);
    setMissing([]);
    try {
      await goLive.mutateAsync({
        data: { goLiveDate: date },
        headers: { 'Idempotency-Key': idempotency.keyFor(date) },
      });
      idempotency.settle();
      await Promise.all(
        ['/api/v1/onboarding', '/api/v1/tenant-settings'].map((path) =>
          invalidateApiPath(queryClient, path),
        ),
      );
      notifySuccess(t('onboarding.went'));
    } catch (error) {
      idempotency.settle(error);
      if (isApiError(error) && error.code === 'ONBOARDING_INCOMPLETE') {
        setMissing(missingStepsOf(error.problem?.data));
        void invalidateApiPath(queryClient, '/api/v1/onboarding');
      }
      setProblem(describe(error));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('onboarding.goLive.title')}</CardTitle>
        <CardDescription>{t('onboarding.goLive.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid max-w-md gap-4">
        {!checklist.readyToGoLive ? (
          <Alert variant="info">{t('onboarding.goLive.notReady')}</Alert>
        ) : null}
        {canManage ? null : <Alert variant="info">{t('onboarding.goLive.needsManage')}</Alert>}
        <Field
          label={t('onboarding.goLive.date')}
          hint={t('onboarding.goLive.dateHint')}
          error={dateInvalid ? t('payments.issue.paidOn') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={date}
              disabled={!checklist.readyToGoLive || !canManage}
              onChange={(event) => setDate(event.target.value)}
            />
          )}
        </Field>
        {problem ? (
          <Alert variant="destructive">
            {problem}
            {missing.length > 0 ? (
              <ul className="mt-2 list-disc ps-5">
                {missing.map((key) => (
                  <li key={key}>
                    <Link
                      className="text-primary underline-offset-4 hover:underline"
                      to={STEP_LINKS[key as keyof typeof STEP_LINKS].to}
                    >
                      {t(`onboarding.steps.${key}.title`)}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </Alert>
        ) : null}
        <div>
          <Button
            disabled={!checklist.readyToGoLive || !canManage || dateInvalid}
            onClick={() => setConfirming(true)}
          >
            {t('onboarding.goLive.action')}
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('onboarding.goLive.confirmTitle')}
        description={t('onboarding.goLive.confirmBody', {
          date: dateInvalid ? date : formatters.date(date),
        })}
        confirmLabel={t('onboarding.goLive.action')}
        loading={goLive.isPending}
        onConfirm={() => void submit()}
      />
    </Card>
  );
}

/** FE-7.04: the setup checklist with deep links, and the Go live action. */
export function OnboardingPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const query = useGetOnboardingChecklist<OnboardingChecklist>({
    query: { select: (response) => response.data },
  });
  const done = query.data?.steps.filter((step) => step.required && step.done).length ?? 0;
  const required = query.data?.steps.filter((step) => step.required).length ?? 0;
  return (
    <>
      <PageHeader title={t('onboarding.title')} description={t('onboarding.description')} />
      {query.isPending ? <PageSkeleton /> : null}
      {query.isError ? (
        <ErrorState
          message={describe(query.error)}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess ? (
        <div className="grid max-w-3xl gap-6">
          <p aria-live="polite" className="text-sm font-medium">
            {t('onboarding.progress', { done, required })}
          </p>
          <ol className="grid gap-3" aria-label={t('onboarding.title')}>
            {query.data.steps.map((step) => (
              <StepRow key={step.key} step={step} />
            ))}
          </ol>
          <GoLivePanel checklist={query.data} />
        </div>
      ) : null}
    </>
  );
}
