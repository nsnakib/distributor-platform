import { Button } from '@distributor/ui';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** A screen crashed or a code chunk failed to load (e.g. offline on first use of a screen). */
export function BoundaryFallback() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mx-auto grid max-w-md gap-4 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('states.boundary.title')}</h1>
      <p className="text-muted-foreground">{t('states.boundary.description')}</p>
      <Button size="touch" onClick={() => window.location.reload()} className="justify-self-center">
        <RotateCcw aria-hidden="true" />
        {t('states.boundary.reload')}
      </Button>
    </div>
  );
}
