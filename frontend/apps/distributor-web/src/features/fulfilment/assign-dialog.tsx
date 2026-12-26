import {
  invalidateApiPath,
  useAssignPickTask,
  type PickTaskSummary,
} from '@distributor/api-client';
import {
  Alert,
  Field,
  FormDialog,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useActiveStaff } from './use-active-staff';

/** PUT /pick-tasks/{id}/assignee: hand the task to one of the active staff (needs picking.assign). */
export function AssignDialog({
  task,
  open,
  onOpenChange,
}: {
  task: Pick<PickTaskSummary, 'id' | 'orderNo' | 'assigneeId'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const staff = useActiveStaff(open);
  const assign = useAssignPickTask();
  const [userId, setUserId] = useState(task.assigneeId ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const submit = async () => {
    if (userId === '') {
      setMissing(true);
      return;
    }
    setProblem(null);
    try {
      await assign.mutateAsync({ id: task.id, data: { userId } });
      await invalidateApiPath(queryClient, '/api/v1/pick-tasks');
      notifySuccess(t('picking.assign.done'));
      onOpenChange(false);
    } catch (error) {
      setProblem(describe(error));
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('picking.assign.title', { order: task.orderNo })}
      description={t('picking.assign.body')}
      formId={formId}
      submitLabel={t('picking.assign.submit')}
      loading={assign.isPending}
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {staff.canRead ? (
          <Field
            label={t('picking.assign.person')}
            error={missing ? t('validation.required') : undefined}
          >
            {(control) => (
              <NativeSelect
                {...control}
                value={userId}
                disabled={staff.isLoading}
                onChange={(event) => {
                  setUserId(event.target.value);
                  setMissing(false);
                }}
              >
                <option value="">{t('picking.assign.choose')}</option>
                {staff.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : (
          <Alert variant="warning">{t('picking.assign.needUsers')}</Alert>
        )}
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      </form>
    </FormDialog>
  );
}
