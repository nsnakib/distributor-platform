import {
  ImportTypeSlug,
  invalidateApiPath,
  useCreateImport,
  useGetTenantSettings,
  type ImportJob,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  Input,
  NativeSelect,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { saveFile } from '../master/import-types';
import { useStockErrorMessage } from './stock-errors';
import { useActiveWarehouses } from './warehouse-options';

/** Header row plus an example the person can overwrite (API design 6.15: `sku,unit_name,quantity`). */
export const OPENING_STOCK_TEMPLATE = 'sku,unit_name,quantity\nCOLA-250,CASE,10\nCOLA-250,PCS,6\n';

/** True when the go-live date (`YYYY-MM-DD`, tenant calendar) is today or earlier. */
const isPast = (goLiveDate: string | null | undefined, today: Date): boolean =>
  Boolean(goLiveDate) && String(goLiveDate) <= today.toLocaleDateString('en-CA');

/**
 * DW-ST-08: load the opening stock of one warehouse from a CSV (FE-4.03). It uses the same upload
 * endpoint and job screen as the master-data imports; the extra field is the warehouse. Needs
 * `imports.opening-stock` (route guard). Only possible before the go-live date.
 */
export function OpeningStockImportPage() {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const message = useStockErrorMessage();
  const warehouses = useActiveWarehouses();
  const create = useCreateImport();
  const idempotency = useFormIdempotencyKey();
  const { allowed: canViewJobs = false } = usePermission('imports.catalogue');
  const { allowed: canReadSettings } = usePermission('settings.read');
  const settings = useGetTenantSettings({
    query: { enabled: canReadSettings === true, select: (response) => response.data },
  });
  const [chosen, setChosen] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<ImportJob | null>(null);
  const [missing, setMissing] = useState(false);

  const onlyWarehouse = warehouses.options.length === 1 ? warehouses.options[0]?.value : undefined;
  const warehouseId = chosen === '' ? (onlyWarehouse ?? '') : chosen;
  const goLiveDate = settings.data?.goLiveDate;
  const afterGoLive = isPast(goLiveDate, new Date());

  const upload = async () => {
    if (!warehouseId) {
      setMissing(true);
      return;
    }
    if (!file) return;
    setProblem(null);
    const fingerprint = `${warehouseId}:${file.name}:${file.size}:${file.lastModified}`;
    try {
      const response = await create.mutateAsync({
        type: ImportTypeSlug['opening-stock'],
        data: { file, warehouseId },
        headers: { 'Idempotency-Key': idempotency.keyFor(fingerprint) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/imports');
      // Only people who may read import jobs can open the job screen.
      if (canViewJobs) void navigate(`/master/imports/${response.data.id}`);
      else setAccepted(response.data);
    } catch (error) {
      idempotency.settle(error);
      setProblem(message(error));
    }
  };

  return (
    <>
      <PageHeader title={t('stock.opening.title')} description={t('stock.opening.description')} />
      <div className="grid max-w-3xl gap-6">
        {afterGoLive ? (
          <Alert variant="warning" title={t('stock.opening.afterGoLiveTitle')}>
            {t('stock.opening.afterGoLiveBody', {
              date: goLiveDate ? formatters.date(goLiveDate) : '',
            })}
          </Alert>
        ) : null}
        {accepted ? (
          <Alert variant="success" title={t('stock.opening.acceptedTitle')}>
            {t('stock.opening.acceptedBody', { name: accepted.fileName })}
          </Alert>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>{t('stock.opening.uploadTitle')}</CardTitle>
            <CardDescription>{t('stock.opening.uploadBody')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Alert variant="info" title={t('imports.allOrNothingTitle')}>
              {t('stock.opening.rules')}
            </Alert>
            {problem ? <Alert variant="destructive">{problem}</Alert> : null}
            {warehouses.canRead ? null : (
              <Alert variant="warning">{t('stock.needWarehouses')}</Alert>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label={t('stock.opening.warehouse')}
                hint={t('stock.opening.warehouseHint')}
                error={missing && !warehouseId ? t('validation.required') : undefined}
              >
                {(control) => (
                  <NativeSelect
                    {...control}
                    value={warehouseId}
                    onChange={(event) => {
                      setChosen(event.target.value);
                      setProblem(null);
                    }}
                  >
                    <option value="">{t('stock.choose')}</option>
                    {warehouses.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field label={t('imports.file')} hint={t('stock.opening.fileHint')}>
                {(control) => (
                  <Input
                    {...control}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => {
                      setFile(event.target.files?.[0] ?? null);
                      setProblem(null);
                    }}
                  />
                )}
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button loading={create.isPending} disabled={!file} onClick={() => void upload()}>
                <Upload aria-hidden="true" />
                {t('imports.upload.submit')}
              </Button>
              <Button
                variant="outline"
                onClick={() => saveFile(OPENING_STOCK_TEMPLATE, 'opening-stock-template.csv')}
              >
                <Download aria-hidden="true" />
                {t('imports.template')}
              </Button>
              {canViewJobs ? (
                <Button asChild variant="ghost">
                  <Link to="/master/imports">{t('stock.opening.history')}</Link>
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
