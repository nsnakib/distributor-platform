import { useGetReturn, type Return } from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ArrowLeft, Check, PackageCheck, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePermissions } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useWarehouseLookup } from '../master/lookups';
import { BaseQuantity } from '../stock/product-info';
import { PersonName } from '../stock/people';
import { useUserNames } from '../stock/use-user-names';
import { ReturnDecisionDialog, type ReturnDecision } from './return-dialogs';
import { creditTotalMinor, returnActions } from './return-logic';
import { ConditionBadge, ReturnStatusBadge } from './return-status-badge';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function ReturnLines({ ret }: { ret: Return }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const money = (minor: number) => formatters.money(minor, ret.currency);
  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('returns.lines.title')}</caption>
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('returns.lines.product')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('returns.lines.quantity')}
              </th>
              <th scope="col" className="px-3 py-2 text-start font-medium">
                {t('returns.lines.condition')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('returns.lines.unitCredit')}
              </th>
              <th scope="col" className="px-3 py-2 text-end font-medium">
                {t('returns.lines.credit')}
              </th>
            </tr>
          </thead>
          <tbody>
            {ret.lines.map((line) => (
              <tr key={line.id} className="border-t align-top">
                <td className="px-3 py-2">
                  <span className="font-medium">{line.productName}</span>
                  <span dir="ltr" className="block text-xs text-muted-foreground">
                    {line.sku}
                  </span>
                </td>
                <td className="px-3 py-2 text-end">
                  <BaseQuantity value={line.quantityBase} />{' '}
                  <span className="text-muted-foreground">{line.baseUnit}</span>
                </td>
                <td className="px-3 py-2">
                  <ConditionBadge condition={line.condition} />
                </td>
                <td className="px-3 py-2 text-end" dir="ltr">
                  {money(line.unitCreditMinor)}
                </td>
                <td className="px-3 py-2 text-end font-medium" dir="ltr">
                  {money(line.lineCreditMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex justify-between gap-4 text-base font-semibold sm:ms-auto sm:w-full sm:max-w-xs">
        <span>{t('returns.lines.total')}</span>
        <span dir="ltr">{money(creditTotalMinor(ret.lines))}</span>
      </p>
    </div>
  );
}

/** FE-6.04: one return with its lines, who did what when, and the actions its status allows. */
export function ReturnDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  const warehouses = useWarehouseLookup();
  const names = useUserNames();
  const query = useGetReturn<Return>(id, { query: { select: (response) => response.data } });
  const [dialog, setDialog] = useState<ReturnDecision | null>(null);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/returns">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('returns.back')}
      </Link>
    </Button>
  );
  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(query.error)}
          requestId={query.error.requestId}
          onRetry={query.error.status === 404 ? undefined : () => void query.refetch()}
        />
      </div>
    );
  }

  const ret = query.data;
  const allowed = returnActions(ret.status);
  const canDecide = permissions.has('returns.approve');
  const canReceive = permissions.has('returns.receive');
  const warehouse = warehouses.byId.get(ret.warehouseId)?.name;
  const day = (value: string) => formatters.dateTime(value);

  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={<span dir="ltr">{ret.returnNo}</span>}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ReturnStatusBadge status={ret.status} />
            <span>{ret.retailerName}</span>
            {ret.selfApproved ? <Badge variant="warning">{t('returns.selfApproved')}</Badge> : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            {allowed.reject && canDecide ? (
              <Button variant="outline" onClick={() => setDialog('reject')}>
                <X aria-hidden="true" />
                {t('returns.actions.reject')}
              </Button>
            ) : null}
            {allowed.approve && canDecide ? (
              <Button onClick={() => setDialog('approve')}>
                <Check aria-hidden="true" />
                {t('returns.actions.approve')}
              </Button>
            ) : null}
            {allowed.receive && canReceive ? (
              <Button onClick={() => setDialog('receive')}>
                <PackageCheck aria-hidden="true" />
                {t('returns.actions.receive')}
              </Button>
            ) : null}
          </div>
        }
      />

      {ret.status === 'REJECTED' && ret.rejectionReason ? (
        <Alert variant="destructive" title={t('returns.rejectedTitle')}>
          {ret.rejectionReason}
        </Alert>
      ) : null}
      {ret.selfApproved ? <Alert variant="warning">{t('returns.selfApprovedBody')}</Alert> : null}
      {ret.status === 'REQUESTED' && ret.source === 'VISIT' && ret.tripNo ? (
        <Alert variant="info">{t('returns.visitHint', { trip: ret.tripNo })}</Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('returns.facts')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label={t('returns.columns.retailer')}>
              {permissions.has('retailers.read') ? (
                <Link
                  to={`/master/retailers/${ret.retailerId}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {ret.retailerName}
                </Link>
              ) : (
                ret.retailerName
              )}
            </Fact>
            <Fact label={t('returns.columns.order')}>
              <Link
                to={`/orders/${ret.orderId}`}
                className="text-primary underline-offset-4 hover:underline"
              >
                <span dir="ltr">{ret.orderNo}</span>
              </Link>
            </Fact>
            <Fact label={t('returns.columns.source')}>{t(`returns.source.${ret.source}`)}</Fact>
            {ret.tripId && ret.tripNo ? (
              <Fact label={t('returns.trip')}>
                {permissions.has('trips.read') ? (
                  <Link
                    to={`/trips/${ret.tripId}`}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    <span dir="ltr">{ret.tripNo}</span>
                  </Link>
                ) : (
                  <span dir="ltr">{ret.tripNo}</span>
                )}
              </Fact>
            ) : null}
            {warehouse ? <Fact label={t('returns.warehouse')}>{warehouse}</Fact> : null}
            {ret.reason ? <Fact label={t('returns.reason')}>{ret.reason}</Fact> : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('returns.lines.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <ReturnLines ret={ret} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('returns.history')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label={t('returns.requestedBy')}>
              {ret.requestedBy.name} · {day(ret.requestedAt)}
            </Fact>
            {ret.decidedAt ? (
              <Fact
                label={t(ret.status === 'REJECTED' ? 'returns.rejectedBy' : 'returns.approvedBy')}
              >
                {ret.decidedBy?.name ?? '—'} · {day(ret.decidedAt)}
              </Fact>
            ) : null}
            {ret.receivedAt ? (
              <Fact label={t('returns.receivedBy')}>
                <PersonName userId={ret.receivedBy} names={names} /> · {day(ret.receivedAt)}
              </Fact>
            ) : null}
            {ret.creditNote ? (
              <Fact label={t('returns.creditNote')}>
                <span dir="ltr">{ret.creditNote.documentNo}</span> ·{' '}
                <span dir="ltr">
                  {formatters.money(
                    ret.creditNote.amount.amountMinor,
                    ret.creditNote.amount.currency,
                  )}
                </span>
              </Fact>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      {dialog && ((dialog !== 'receive' && canDecide) || (dialog === 'receive' && canReceive)) ? (
        <ReturnDecisionDialog decision={dialog} ret={ret} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
