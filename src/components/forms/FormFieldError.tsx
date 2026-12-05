import { cn } from '@/utils/cn';

interface FormFieldErrorProps {
  message?: string;
  id?: string;
  className?: string;
}

export function FormFieldError({
  message,
  id,
  className,
}: FormFieldErrorProps) {
  if (!message) {
    return null;
  }

  return (
    <p
      id={id}
      role="alert"
      className={cn('text-xs font-medium text-destructive', className)}
    >
      {message}
    </p>
  );
}
