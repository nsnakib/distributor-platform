import { createQueryClient } from '@distributor/api-client/react';

/** One query client per tab; keys are tenant-prefixed by the generated client. */
export const queryClient = createQueryClient();
