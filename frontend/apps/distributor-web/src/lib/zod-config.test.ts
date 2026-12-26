import { core, z } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import './zod-config';

describe('zod without eval (FE-9.02)', () => {
  it('is configured jitless, so it never probes new Function under the CSP', () => {
    expect(core.globalConfig.jitless).toBe(true);
  });

  it('still validates, without compiling code', () => {
    const compile = vi.spyOn(globalThis, 'Function');
    const schema = z.object({ email: z.string().email(), age: z.number().int().min(18) });
    expect(schema.safeParse({ email: 'a@b.co', age: 20 }).success).toBe(true);
    expect(schema.safeParse({ email: 'nope', age: 3 }).success).toBe(false);
    expect(compile).not.toHaveBeenCalled();
  });
});
