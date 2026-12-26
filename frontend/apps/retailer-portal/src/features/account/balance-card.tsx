import type { PortalAccount } from '@distributor/api-client';
import { Button, Card, CardContent } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDisplay } from '../../lib/display';

/** What the retailer owes (or is owed), the credit limit when set, and the way to the statement. */
export function BalanceCard({ account }: { account: PortalAccount }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const owes = account.balance.amountMinor > 0;
  const credit = account.balance.amountMinor < 0;
  return (
    <Card>
      <CardContent className="grid gap-3 p-4">
        <h2 className="text-base font-semibold">{t('portal.account.balanceTitle')}</h2>
        <p className="text-3xl font-semibold" data-testid="balance">
          {owes
            ? t('portal.account.owe', {
                amount: display.money(account.balance),
              })
            : credit
              ? t('portal.account.credit', {
                  amount: display.money({
                    ...account.balance,
                    amountMinor: -account.balance.amountMinor,
                  }),
                })
              : t('portal.account.settled')}
        </p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
          {account.creditLimit ? (
            <>
              <dt className="text-muted-foreground">{t('portal.account.creditLimit')}</dt>
              <dd>{display.money(account.creditLimit)}</dd>
            </>
          ) : null}
          {account.availableCredit ? (
            <>
              <dt className="text-muted-foreground">{t('portal.account.availableCredit')}</dt>
              <dd>{display.money(account.availableCredit)}</dd>
            </>
          ) : null}
          {account.lastPaymentAt ? (
            <>
              <dt className="text-muted-foreground">{t('portal.account.lastPayment')}</dt>
              <dd>{display.date(account.lastPaymentAt)}</dd>
            </>
          ) : null}
        </dl>
        <div className="grid gap-2">
          <Button asChild size="touch">
            <Link to="/account/statement">{t('portal.account.statement')}</Link>
          </Button>
          <Button asChild variant="outline" size="touch">
            <Link to="/payments/new">{t('portal.payments.iPaid')}</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
