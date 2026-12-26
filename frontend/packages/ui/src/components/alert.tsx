import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const alertVariants = cva(
  'relative grid w-full grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-sm',
  {
    variants: {
      variant: {
        info: 'border-info/40 bg-info/5 [&>svg]:text-info',
        destructive: 'border-destructive/50 bg-destructive/5 [&>svg]:text-destructive',
        warning:
          'border-warning/60 bg-warning/10 [&>svg]:text-warning-foreground dark:[&>svg]:text-warning',
        success: 'border-success/40 bg-success/5 [&>svg]:text-success',
      },
    },
    defaultVariants: { variant: 'info' },
  },
);

const icons = {
  info: Info,
  destructive: AlertCircle,
  warning: TriangleAlert,
  success: CheckCircle2,
};

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {
  title?: string;
}

/** Inline message with an icon (status is never conveyed by colour alone). */
export function Alert({ className, variant, title, children, role, ...props }: AlertProps) {
  const Icon = icons[variant ?? 'info'];
  return (
    <div
      role={role ?? (variant === 'destructive' ? 'alert' : 'status')}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    >
      <Icon className="mt-0.5 size-4" aria-hidden="true" />
      <div className="grid gap-1">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className="text-muted-foreground">{children}</div> : null}
      </div>
    </div>
  );
}
