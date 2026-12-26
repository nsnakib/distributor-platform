import { Button, Input, type FieldControlProps } from '@distributor/ui';
import { Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

/** Password field with a show/hide toggle (UX DW-AUTH-01). */
export function PasswordInput(props: FieldControlProps & ComponentProps<'input'>) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? 'text' : 'password'} className="pe-11" dir="ltr" />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="absolute inset-y-0 end-0 h-full"
        aria-label={visible ? t('common.hidePassword') : t('common.showPassword')}
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  );
}
