import { Button, NotFoundState } from '@distributor/ui';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

/** Router errorElement: 404s get the not-found state, everything else a reload prompt. */
export function RouteError() {
  const error = useRouteError();
  const { t } = useTranslation();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return (
      <div className="p-6">
        <NotFoundState
          action={
            <Button asChild variant="outline">
              <Link to="/">{t('common.goHome')}</Link>
            </Button>
          }
        />
      </div>
    );
  }
  return <BoundaryFallback />;
}

export function BoundaryFallback() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mx-auto grid max-w-md gap-4 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('states.boundary.title')}</h1>
      <p className="text-muted-foreground">{t('states.boundary.description')}</p>
      <Button onClick={() => window.location.reload()} className="justify-self-center">
        <RotateCcw aria-hidden="true" />
        {t('states.boundary.reload')}
      </Button>
    </div>
  );
}
