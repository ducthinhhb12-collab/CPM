import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  authMiddleware,
  requireRole,
  requireTenantContext,
  signJwt,
  type AuthRequest,
} from './middleware/auth';
import { SUBSCRIPTION_PLANS, canAddRoomUnderPlan } from '../src/utils/subscriptionEngine';
import { paginateItems } from '../src/utils/tenantIsolation';
import type { LandlordSubscription, Room, SubscriptionPlanId } from '../src/types/cpm';

const app = express();
app.use(express.json({ limit: '2mb' }));

// Production CORS for Cloudflare Pages / Vercel Frontend -> Render / Railway Backend
const parsedAllowedOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use((req, res, next) => {
  const requestOrigin = req.headers.origin?.replace(/\/+$/, '');
  if (parsedAllowedOrigins.includes('*')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else if (requestOrigin && parsedAllowedOrigins.includes(requestOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// In-memory tenant-partitioned store fallback when DATABASE_URL is not attached yet.
// In production with Supabase/PostgreSQL, swap these handlers with Prisma + RLS transactions.
const roomsByTenant = new Map<string, Room[]>();
const subscriptionsByTenant = new Map<string, LandlordSubscription>();

function getTenantSubscription(tenantId: string): LandlordSubscription {
  const existing = subscriptionsByTenant.get(tenantId);
  if (existing) return existing;
  const now = new Date();
  const trialEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const created: LandlordSubscription = {
    id: `sub-${tenantId}`,
    ownerTenantId: tenantId,
    planId: 'free',
    status: 'active',
    trialStartDate: now.toISOString(),
    trialEndDate: trialEnd,
    updatedAt: now.toISOString(),
  };
  subscriptionsByTenant.set(tenantId, created);
  return created;
}

// Health check endpoint (Railway / Render / Cloud Run / Docker)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'an-gia-smarthome-3d-api',
    multiTenantIsolation: 'shared-schema-tenant-id-rls',
    plans: {
      free: SUBSCRIPTION_PLANS.free.maxRooms,
      pro: SUBSCRIPTION_PLANS.pro.maxRooms,
      business: SUBSCRIPTION_PLANS.business.maxRooms,
    },
    timestamp: new Date().toISOString(),
  });
});

// Public subscription pricing table (20 / 100 / 1,000 rooms)
app.get('/api/plans', (_req, res) => {
  res.json({ plans: Object.values(SUBSCRIPTION_PLANS) });
});

// Public token issuance helper for demo / local testing (replace with OAuth / bcrypt in production)
app.post('/api/auth/token', (req, res) => {
  const { userId, role, email } = req.body as {
    userId?: string;
    role?: 'landlord' | 'tenant';
    email?: string;
  };
  if (!userId || (role !== 'landlord' && role !== 'tenant')) {
    res.status(400).json({ error: 'userId and valid role (landlord|tenant) are required' });
    return;
  }
  const tenantId = role === 'landlord' ? `tenant-${userId}` : undefined;
  const token = signJwt({ userId, tenantId, role, email });
  res.json({ token, userId, tenantId, role });
});

// Public search directory: returns ONLY explicitly published vacant rooms (zero private leakage)
app.get('/api/public/listings', (req, res) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  const allPublished: Room[] = [];
  for (const list of roomsByTenant.values()) {
    for (const room of list) {
      if (room.isPublished && room.status === 'trong') {
        allPublished.push(room);
      }
    }
  }
  res.json(paginateItems(allPublished, page, limit));
});

// Multi-tenant Landlord Rooms API — paginated for 20 / 100 / 1,000 rooms
app.get(
  '/api/rooms',
  authMiddleware,
  requireRole('landlord'),
  requireTenantContext,
  (req: AuthRequest, res) => {
    const tenantId = req.tenantId!;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);
    const floor = req.query.floor ? Number(req.query.floor) : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const scoped = (roomsByTenant.get(tenantId) ?? []).filter((room) => {
      if (floor !== undefined && room.floor !== floor) return false;
      if (status && room.status !== status) return false;
      if (q && !room.roomNumber.toLowerCase().includes(q) && !room.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    res.json({
      tenantId,
      ...paginateItems(scoped, page, limit),
    });
  }
);

app.post(
  '/api/rooms',
  authMiddleware,
  requireRole('landlord'),
  requireTenantContext,
  (req: AuthRequest, res) => {
    const tenantId = req.tenantId!;
    const currentRooms = roomsByTenant.get(tenantId) ?? [];
    const sub = getTenantSubscription(tenantId);
    const quota = canAddRoomUnderPlan(sub, currentRooms.length);

    if (!quota.allowed) {
      res.status(403).json({ error: quota.reason, maxRooms: quota.maxRooms });
      return;
    }

    const body = req.body as Partial<Room>;
    if (!body.roomNumber || !body.name) {
      res.status(400).json({ error: 'roomNumber and name are required' });
      return;
    }

    const room: Room = {
      id: `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      ownerTenantId: tenantId,
      buildingId: body.buildingId ?? `bld-${tenantId}`,
      floor: Number(body.floor ?? 1),
      roomNumber: String(body.roomNumber),
      name: String(body.name),
      type: body.type ?? 'phong_tro',
      area: Number(body.area ?? 25),
      monthlyRent: Number(body.monthlyRent ?? 4000000),
      status: body.status ?? 'trong',
      isPublished: Boolean(body.isPublished ?? false),
      pin3D: body.pin3D ?? { position: { x: 0, y: 1.6, z: 3.1 }, scale: 1 },
      lastElectricityIndex: Number(body.lastElectricityIndex ?? 0),
      lastWaterIndex: Number(body.lastWaterIndex ?? 0),
      services: body.services ?? [],
      updatedAt: new Date().toISOString(),
    };

    roomsByTenant.set(tenantId, [...currentRooms, room]);
    res.status(201).json(room);
  }
);

app.patch(
  '/api/subscription',
  authMiddleware,
  requireRole('landlord'),
  requireTenantContext,
  (req: AuthRequest, res) => {
    const tenantId = req.tenantId!;
    const { planId } = req.body as { planId?: SubscriptionPlanId };
    if (!planId || !(planId in SUBSCRIPTION_PLANS)) {
      res.status(400).json({ error: 'Valid planId (free|pro|business) required' });
      return;
    }
    const existing = getTenantSubscription(tenantId);
    const updated: LandlordSubscription = {
      ...existing,
      planId,
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
    subscriptionsByTenant.set(tenantId, updated);
    res.json({ subscription: updated, limits: SUBSCRIPTION_PLANS[planId] });
  }
);

// Serve built Vite SPA static assets when running unified full-stack production service
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), {
      maxAge: '1y',
      immutable: true,
    })
  );
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT ?? 3000);
if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    console.log(`[An Gia Smart Home 3D] Multi-tenant server listening on port ${port}`);
  });
}

export { app };
