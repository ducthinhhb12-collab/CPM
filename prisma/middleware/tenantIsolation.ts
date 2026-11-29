import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantRequestContext {
  tenantId?: string;
  userId?: string;
  role?: 'landlord' | 'tenant';
}

export const tenantContextStorage = new AsyncLocalStorage<TenantRequestContext>();

export const TENANT_SCOPED_MODELS = new Set([
  'Room',
  'TenantProfile',
  'Invoice',
  'UtilityReading',
  'ContactLog',
  'Subscription',
]);

export function getTenantFieldForModel(model: string): 'landlordTenantId' | 'tenantId' {
  return model === 'TenantProfile' ? 'landlordTenantId' : 'tenantId';
}

/**
 * Pure operation-argument injector so both Prisma middleware ($use) and Prisma Client Extensions
 * ($extends) enforce strict tenant isolation even before PostgreSQL RLS evaluates.
 */
export function applyTenantFilterToQueryArgs(params: {
  model?: string;
  action: string;
  args: Record<string, unknown>;
  context?: TenantRequestContext;
}): Record<string, unknown> {
  const { model, action, context } = params;
  const args = { ...(params.args ?? {}) };

  if (!model || !TENANT_SCOPED_MODELS.has(model)) {
    return args;
  }

  const tenantId = context?.tenantId;

  if (!tenantId) {
    // Only allow anonymous/public search of explicitly published vacant rooms
    if (model === 'Room' && action === 'findMany') {
      args.where = {
        ...((args.where as Record<string, unknown>) ?? {}),
        isPublished: true,
        status: 'trong',
      };
      return args;
    }
    throw new Error('Tenant context required for tenant-scoped query');
  }

  const field = getTenantFieldForModel(model);

  switch (action) {
    case 'findMany':
    case 'findFirst':
    case 'findUnique':
    case 'count':
    case 'aggregate':
    case 'update':
    case 'updateMany':
    case 'delete':
    case 'deleteMany':
      args.where = {
        ...((args.where as Record<string, unknown>) ?? {}),
        [field]: tenantId,
      };
      break;
    case 'create':
      args.data = {
        ...((args.data as Record<string, unknown>) ?? {}),
        [field]: tenantId,
      };
      break;
    case 'createMany':
      if (Array.isArray(args.data)) {
        args.data = args.data.map((row) => ({
          ...(row as Record<string, unknown>),
          [field]: tenantId,
        }));
      }
      break;
    case 'upsert':
      args.where = {
        ...((args.where as Record<string, unknown>) ?? {}),
        [field]: tenantId,
      };
      args.create = {
        ...((args.create as Record<string, unknown>) ?? {}),
        [field]: tenantId,
      };
      break;
    default:
      break;
  }

  return args;
}

/**
 * Attaches multi-tenant isolation to a PrismaClient instance.
 * Supports both legacy `$use` middleware and transaction-scoped `SET LOCAL app.tenant_id` for PostgreSQL RLS.
 */
export function tenantIsolationMiddleware(prisma: {
  $use?: (
    cb: (
      params: { model?: string; action: string; args?: Record<string, unknown>; context?: TenantRequestContext },
      next: (params: unknown) => Promise<unknown>
    ) => Promise<unknown>
  ) => void;
}) {
  if (typeof prisma.$use !== 'function') return;

  prisma.$use(async (params, next) => {
    const context = params.context ?? tenantContextStorage.getStore();
    const scopedArgs = applyTenantFilterToQueryArgs({
      model: params.model,
      action: params.action,
      args: params.args ?? {},
      context,
    });
    return next({ ...params, args: scopedArgs });
  });
}

/**
 * Executes a Prisma transaction with PostgreSQL RLS session variables configured atomically.
 */
export async function withTenantRlsTransaction<T>(
  prisma: {
    $transaction: <R>(fn: (tx: { $executeRawUnsafe: (sql: string, ...values: unknown[]) => Promise<unknown> }) => Promise<R>) => Promise<R>;
  },
  context: TenantRequestContext,
  work: (tx: unknown) => Promise<T>
): Promise<T> {
  if (!context.tenantId && !context.userId) {
    throw new Error('withTenantRlsTransaction requires tenantId or userId');
  }
  return prisma.$transaction(async (tx) => {
    if (context.tenantId) {
      await tx.$executeRawUnsafe("SELECT set_config('app.tenant_id', $1, true)", context.tenantId);
    }
    if (context.userId) {
      await tx.$executeRawUnsafe("SELECT set_config('app.user_id', $1, true)", context.userId);
    }
    return work(tx);
  });
}
