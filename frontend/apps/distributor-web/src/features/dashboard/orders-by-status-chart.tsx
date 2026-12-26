import type { DashboardSummary } from '@distributor/api-client';
import { useFormatters } from '@distributor/ui/i18n';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

type Slice = DashboardSummary['ordersByStatus'][number];

const ROW = 28;
const LABEL = 130;
const BAR_MAX = 220;
const VALUE = 48;

/**
 * Orders per status as a horizontal bar chart in plain SVG (no charting library). The picture is
 * described for screen readers (`role="img"` with a title and a description) and the same numbers
 * are in a visually hidden table.
 */
export default function OrdersByStatusChart({ slices }: { slices: readonly Slice[] }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const id = useId();
  const max = Math.max(1, ...slices.map((slice) => slice.count));
  const height = slices.length * ROW + 4;
  const summary = slices
    .map(
      (slice) =>
        `${t(`orders.status.${slice.status}`, { defaultValue: slice.status })}: ${formatters.number(slice.count)}`,
    )
    .join(', ');

  return (
    <figure className="grid gap-2">
      <svg
        role="img"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-desc`}
        viewBox={`0 0 ${LABEL + BAR_MAX + VALUE} ${height}`}
        className="w-full max-w-xl"
      >
        <title id={`${id}-title`}>{t('dashboard.ordersByStatus')}</title>
        <desc id={`${id}-desc`}>{summary}</desc>
        {slices.map((slice, index) => {
          const y = index * ROW + 2;
          const width = Math.max(2, Math.round((slice.count / max) * BAR_MAX));
          return (
            <g key={slice.status} aria-hidden="true">
              <text
                x={LABEL - 8}
                y={y + 17}
                textAnchor="end"
                className="fill-foreground text-[11px]"
              >
                {t(`orders.status.${slice.status}`, { defaultValue: slice.status })}
              </text>
              <rect
                x={LABEL}
                y={y + 4}
                width={width}
                height={ROW - 10}
                rx={3}
                className="fill-primary"
              />
              <text x={LABEL + width + 6} y={y + 17} className="fill-muted-foreground text-[11px]">
                {formatters.number(slice.count)}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{t('dashboard.ordersByStatus')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('dashboard.status')}</th>
            <th scope="col">{t('dashboard.orders')}</th>
            <th scope="col">{t('dashboard.value')}</th>
          </tr>
        </thead>
        <tbody>
          {slices.map((slice) => (
            <tr key={slice.status}>
              <th scope="row">
                {t(`orders.status.${slice.status}`, { defaultValue: slice.status })}
              </th>
              <td>{formatters.number(slice.count)}</td>
              <td>{formatters.money(slice.total.amountMinor, slice.total.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
