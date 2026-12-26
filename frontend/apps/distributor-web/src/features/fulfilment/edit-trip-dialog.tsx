import {
  ifMatch,
  invalidateApiPath,
  useUpdateDeliveryTrip,
  type Trip,
} from '@distributor/api-client';
import {
  Alert,
  Field,
  FormDialog,
  Input,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { changedTripFields, isIsoDate } from './trip-logic';
import { useActiveStaff } from './use-active-staff';

/** PATCH a PLANNED trip: driver, date and vehicle note, with the `If-Match` of what was loaded. */
export function EditTripDialog({
  trip,
  open,
  onOpenChange,
}: {
  trip: Trip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const staff = useActiveStaff(open);
  const update = useUpdateDeliveryTrip();
  const [driverId, setDriverId] = useState(trip.driverId);
  const [tripDate, setTripDate] = useState(trip.tripDate);
  const [vehicleNote, setVehicleNote] = useState(trip.vehicleNote ?? '');
  const [dateError, setDateError] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The current driver stays choosable even when the user list is not available.
  const options = useMemo(
    () =>
      staff.options.some((option) => option.value === trip.driverId)
        ? staff.options
        : [{ value: trip.driverId, label: trip.driverName }, ...staff.options],
    [staff.options, trip.driverId, trip.driverName],
  );

  const submit = async () => {
    if (!isIsoDate(tripDate)) {
      setDateError(true);
      return;
    }
    const patch = changedTripFields(trip, { driverId, tripDate, vehicleNote });
    if (patch === null) {
      onOpenChange(false);
      return;
    }
    setProblem(null);
    try {
      await update.mutateAsync({
        id: trip.id,
        data: patch,
        headers: { 'If-Match': ifMatch(trip.version) },
      });
      await invalidateApiPath(queryClient, '/api/v1/delivery-trips');
      notifySuccess(t('trips.edit.done'));
      onOpenChange(false);
    } catch (error) {
      setProblem(describe(error));
      // A changed or closed trip: show the current state behind the dialog.
      void invalidateApiPath(queryClient, '/api/v1/delivery-trips');
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('trips.edit.title', { trip: trip.tripNo })}
      description={t('trips.edit.body')}
      formId={formId}
      submitLabel={t('trips.edit.submit')}
      loading={update.isPending}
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
        <Field label={t('trips.fields.driver')}>
          {(control) => (
            <NativeSelect
              {...control}
              value={driverId}
              onChange={(event) => setDriverId(event.target.value)}
            >
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field
          label={t('trips.fields.date')}
          error={dateError ? t('validation.required') : undefined}
        >
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={tripDate}
              onChange={(event) => {
                setTripDate(event.target.value);
                setDateError(false);
              }}
            />
          )}
        </Field>
        <Field label={t('trips.fields.vehicle')}>
          {(control) => (
            <Input
              {...control}
              maxLength={200}
              value={vehicleNote}
              onChange={(event) => setVehicleNote(event.target.value)}
            />
          )}
        </Field>
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      </form>
    </FormDialog>
  );
}
