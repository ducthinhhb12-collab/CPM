import React, { useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  History,
  RotateCcw,
  Server,
  Upload,
} from 'lucide-react';
import type { BackupSnapshot, CPMWorkspaceData } from '../types/cpm';

interface DeploymentBackupViewProps {
  workspace: CPMWorkspaceData;
  backups: Array<BackupSnapshot & { data?: CPMWorkspaceData }>;
  autoBackupEnabled: boolean;
  isCloudSignedIn: boolean;
  cloudUserEmail?: string | null;
  onToggleAutoBackup: () => void;
  onTriggerManualBackup: () => void;
  onRestoreBackup: (data: CPMWorkspaceData, label: string) => void;
  onSignInCloud: () => void;
  onImportJson: (raw: unknown) => { ok: boolean; message: string };
}

type InfraArtifactKey =
  | 'vercel_railway'
  | 'multi_tenant_rls'
  | 'prisma_middleware'
  | 'rust_leptos'
  | 'docker'
  | 'cicd';

const INFRA_ARTIFACTS: Record<
  InfraArtifactKey,
  { title: string; filePath: string; downloadName: string; snippet: string }
> = {
  vercel_railway: {
    title: 'Vercel + Railway + Supabase',
    filePath: 'vercel.json + railway.json + Dockerfile + .env.example',
    downloadName: 'deploy-stack-guide.txt',
    snippet: `# DEPLOY FLOW: Google Antigravity → GitHub → Vercel (Frontend) + Railway (Backend) + Supabase (DB)

# 1. Push lên GitHub (không commit .env)
git init && git add . && git commit -m "An Gia Smart Home 3D — Multi-tenant + Light/Dark"
git branch -M main && git remote add origin https://github.com/<your-user>/an-gia-smarthome.git
git push -u origin main

# 2. Frontend (React + Vite + Three.js) → Vercel (vercel.json đã cấu hình sẵn)
#    Build Command: npm run build | Output Directory: dist
npm i -g vercel && vercel --prod

# 3. Backend (Express Multi-tenant API) → Railway / Render (railway.json + Dockerfile)
#    Healthcheck: /api/health | Start Command: npm run start

# 4. PostgreSQL + RLS → Supabase (Region: Singapore)
#    Run prisma/rls_policies.sql & infra/postgres/init.sql
npx prisma migrate deploy`,
  },
  multi_tenant_rls: {
    title: 'PostgreSQL RLS',
    filePath: 'prisma/rls_policies.sql + infra/postgres/init.sql',
    downloadName: 'rls_policies.sql',
    snippet: `-- Multi-Tenant Row Level Security (Shared Schema + tenant_id + PostgreSQL RLS)
ALTER TABLE "Room" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TenantProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UtilityReading" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ContactLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Subscription" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_rooms ON "Room"
  FOR ALL USING ("tenantId" = current_setting('app.tenant_id', true));

CREATE POLICY public_published_rooms_read ON "Room"
  FOR SELECT USING ("isPublished" = true AND status = 'trong');

CREATE POLICY tenant_isolation_invoices ON "Invoice"
  FOR ALL USING ("tenantId" = current_setting('app.tenant_id', true));

-- Composite Indexes tối ưu cho gói Business 1.000 phòng / tenant
CREATE INDEX IF NOT EXISTS idx_room_tenant_floor_status ON "Room" ("tenantId", floor, status);
CREATE INDEX IF NOT EXISTS idx_invoice_tenant_period ON "Invoice" ("tenantId", period, status);`,
  },
  prisma_middleware: {
    title: 'Prisma + JWT Auth',
    filePath: 'prisma/schema.prisma + prisma/middleware/tenantIsolation.ts + server/middleware/auth.ts',
    downloadName: 'tenantIsolation.ts',
    snippet: `// prisma/middleware/tenantIsolation.ts — Tự động inject tenantId & SET LOCAL app.tenant_id
export function createTenantScopedClient(prisma: PrismaClient, tenantId: string) {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (TENANT_SCOPED_MODELS.has(model)) {
            const field = model === 'TenantProfile' ? 'landlordTenantId' : 'tenantId';
            injectTenantFilter(operation, args, field, tenantId);
          }
          return prisma.$transaction(async (tx) => {
            await tx.$executeRaw\`SELECT set_config('app.tenant_id', \${tenantId}, true)\`;
            return query(args);
          });
        },
      },
    },
  });
}`,
  },
  rust_leptos: {
    title: 'Rust · Leptos · Axum',
    filePath: 'infra/rust-leptos/src/api.rs + main.rs',
    downloadName: 'cpm-rust-api.rs',
    snippet: `// An Gia (CPM) — Rust Axum REST API + Leptos SSR + PgListener
pub fn api_router(state: ApiState) -> Router {
    Router::new()
        .route("/health", get(health_check))
        .route("/rooms", get(list_rooms).post(create_room))
        .route("/rooms/:id", delete(delete_room))
        .route("/rooms/:id/pin", post(update_room_pin).put(update_room_pin))
        .route("/invoices", get(list_invoices).post(create_invoice))
        .route("/backups", get(list_backups))
        .route("/backups/trigger", post(trigger_realtime_backup))
        .with_state(state)
}`,
  },
  docker: {
    title: 'Docker & Compose',
    filePath: 'Dockerfile + infra/rust-leptos/Dockerfile.rust + docker-compose.yml',
    downloadName: 'docker-compose.yml',
    snippet: `services:
  cpm-web:
    build: { context: ., dockerfile: Dockerfile }
    ports: ["3000:3000"]
  cpm-rust-api:
    build: { context: ./infra/rust-leptos, dockerfile: Dockerfile.rust }
    ports: ["8080:3000"]
    depends_on: { cpm-postgres: { condition: service_healthy } }
  cpm-postgres:
    image: postgres:16-alpine
    command: ["postgres", "-c", "config_file=/etc/postgresql/postgresql.conf"]
    volumes: ["cpm_pg_data:/var/lib/postgresql/data", "cpm_wal_archive:/var/lib/postgresql/wal_archive"]`,
  },
  cicd: {
    title: 'GitHub Actions CI/CD',
    filePath: '.github/workflows/ci-cd.yml',
    downloadName: 'ci-cd.yml',
    snippet: `jobs:
  verify-web-and-rules:
    steps: [npm ci, npm run lint, npx eslint firestore.rules, npx tsx --test src/utils/*.test.ts, npm run build]
  verify-rust-leptos:
    services: { postgres: { image: postgres:16-alpine } }
    steps: [psql -f infra/postgres/init.sql, cargo test --features ssr, cargo clippy --features ssr -- -D warnings]`,
  },
};

export const DeploymentBackupView: React.FC<DeploymentBackupViewProps> = ({
  workspace,
  backups,
  autoBackupEnabled,
  isCloudSignedIn,
  cloudUserEmail,
  onToggleAutoBackup,
  onTriggerManualBackup,
  onRestoreBackup,
  onSignInCloud,
  onImportJson,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [activeInfra, setActiveInfra] = useState<InfraArtifactKey>('vercel_railway');
  const [copied, setCopied] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `angia-backup-${workspace.ownerTenantId ?? 'tenant'}-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = onImportJson(parsed);
      setImportMessage(res.message);
    } catch {
      setImportMessage('Tệp JSON không hợp lệ hoặc bị hỏng cấu trúc.');
    }
  };

  const handleCopyArtifact = async () => {
    await navigator.clipboard.writeText(INFRA_ARTIFACTS[activeInfra].snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadArtifact = () => {
    const item = INFRA_ARTIFACTS[activeInfra];
    const blob = new Blob([item.snippet], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.downloadName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const artifact = INFRA_ARTIFACTS[activeInfra];

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Row: Real-Time Backup Control & Cloud Sync */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700/80 pb-3">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#D4A853]" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sao lưu Thời gian thực &amp; Đám mây
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    IndexedDB cách ly theo Tenant + Cloud Firestore
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleAutoBackup}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  autoBackupEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {autoBackupEnabled ? 'Tự động: Bật' : 'Tự động: Tắt'}
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-700/60">
                <span className="text-slate-500 dark:text-slate-400">Tenant Namespace</span>
                <span className="font-mono text-[#9A7422] dark:text-[#D4A853] font-semibold">
                  {workspace.ownerTenantId ?? 'tenant-acc-landlord-01'}
                </span>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-700/60">
                <span className="text-slate-500 dark:text-slate-400">Đồng bộ Đám mây</span>
                {isCloudSignedIn ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                    {cloudUserEmail}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={onSignInCloud}
                    className="text-[#9A7422] dark:text-[#D4A853] hover:underline font-semibold"
                  >
                    Kết nối tài khoản Google
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-700/60">
                <span className="text-slate-500 dark:text-slate-400">Phạm vi dữ liệu hiện tại</span>
                <span className="font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                  {workspace.rooms.length} phòng · {workspace.tenants.length} khách ·{' '}
                  {workspace.invoices.length} hóa đơn
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  onClick={onTriggerManualBackup}
                  className="py-2 px-3 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Sao lưu ngay</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Nhập JSON</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                  }}
                />
              </div>

              {importMessage && (
                <p className="text-emerald-600 dark:text-emerald-400 text-xs">{importMessage}</p>
              )}
            </div>
          </section>

          {/* Snapshot Timeline */}
          <section className="lg:col-span-7 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#D4A853]" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Lịch sử Bản sao lưu Thời gian thực ({backups.length})
                </h2>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-700/60 max-h-[260px] overflow-y-auto text-xs">
              {backups.length === 0 ? (
                <p className="p-6 text-center text-slate-500 dark:text-slate-400">
                  Chưa có bản sao lưu nào.
                </p>
              ) : (
                backups.map((snap) => (
                  <div key={snap.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[#9A7422] dark:text-[#D4A853] font-semibold">
                          {snap.checksum}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="text-slate-800 dark:text-slate-200 truncate">
                          {snap.label}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {new Date(snap.createdAt).toLocaleString('vi-VN')} · {snap.roomCount} phòng ·{' '}
                        {snap.invoiceCount} hóa đơn · {snap.cloudSynced ? 'Cloud + Local' : 'IndexedDB'}
                      </div>
                    </div>
                    {snap.data && (
                      <button
                        type="button"
                        onClick={() => onRestoreBackup(snap.data!, snap.checksum)}
                        className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Khôi phục</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {/* Bottom Row: Production Deployment (Antigravity -> GitHub -> Vercel / Railway / Supabase + RLS) */}
        <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-[#D4A853]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Triển khai Production &amp; Kiến trúc Multi-tenant RLS
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sẵn sàng deploy từ Antigravity → GitHub → Vercel + Railway + Supabase (PostgreSQL RLS)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-xs">
              {(Object.keys(INFRA_ARTIFACTS) as InfraArtifactKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveInfra(key)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    activeInfra === key
                      ? 'bg-[#D4A853] text-[#0F172A]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {INFRA_ARTIFACTS[key].title}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-slate-500 dark:text-slate-400">{artifact.filePath}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadArtifact}
                  className="px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#D4A853]" />
                  <span>Tải tệp</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyArtifact}
                  className="px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'Đã sao chép' : 'Sao chép cấu hình'}</span>
                </button>
              </div>
            </div>
            <pre className="p-4 rounded-lg bg-slate-900 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
              <code>{artifact.snippet}</code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
};
