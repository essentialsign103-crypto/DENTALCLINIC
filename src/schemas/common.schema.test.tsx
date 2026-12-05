import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  idempotencyKeySchema,
  nonEmptyTextSchema,
  uuidSchema,
} from './common.schema';

const diagnosticFormSchema = z.object({
  label: nonEmptyTextSchema('Label', 50),
});

function ValidationProbeForm() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof diagnosticFormSchema>>({
    resolver: zodResolver(diagnosticFormSchema),
    defaultValues: { label: '' },
  });

  return (
    <form onSubmit={handleSubmit(() => undefined)}>
      <label htmlFor="probe-label">Label</label>
      <input id="probe-label" {...register('label')} />
      {errors.label ? <p role="alert">{errors.label.message}</p> : null}
      <button type="submit">Validate</button>
    </form>
  );
}

describe('common schemas and RHF + Zod integration', () => {
  it('validates UUID and idempotency key constraints', () => {
    expect(
      uuidSchema.safeParse('550e8400-e29b-41d4-a716-446655440000').success,
    ).toBe(true);
    expect(uuidSchema.safeParse('invalid-uuid').success).toBe(false);
    expect(idempotencyKeySchema.safeParse('short').success).toBe(false);
    expect(idempotencyKeySchema.safeParse('dsd_123456789').success).toBe(true);
  });

  it('surfaces Zod validation errors through React Hook Form resolver', async () => {
    const user = userEvent.setup();
    render(<ValidationProbeForm />);

    await user.click(screen.getByRole('button', { name: 'Validate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Label is required.',
    );
  });
});
