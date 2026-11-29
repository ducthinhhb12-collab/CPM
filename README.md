# An Gia Smart Home 3D (CPM)

Nền tảng SaaS quản lý tòa nhà, nhà trọ & Smart Home 3D đa người thuê (**Multi-tenant**), hỗ trợ hóa đơn điện nước OCR, thanh toán online (MoMo / ZaloPay / VietQR), giao diện **Trắng (Light Mode) + Dark Mode** và sẵn sàng triển khai **24/7 lên Cloud Hosting miễn phí**.

## Tính năng chính (v2.0)

| Gói | Giá | Hạn mức phòng | Khách thuê | Tính năng nổi bật |
|---|---|---:|---:|---|
| **Free** | Miễn phí mãi mãi | **20 phòng** | **50** | Nhập tay điện nước, hóa đơn, 3D cơ bản, dùng thử Pro 30 ngày |
| **Pro** | 120.000đ / tháng | **100+ phòng** | Không giới hạn | OCR hóa đơn (Tesseract.js), 3D đầy đủ + GLB, Zalo OA, Tìm phòng, Analytics |
| **Business** | 500.000đ / tháng | **1.000 phòng** | Không giới hạn | Toàn bộ Pro + Phân trang tốc độ cao + Indexing + PostgreSQL RLS + Backup thời gian thực |

- **Giao diện Trắng + Dark Mode**: Light mode trắng mặc định (`#FFFFFF` / `#F8FAFC` / `#0F172A`, accent Vàng Champagne `#D4A853`), chuyển Dark mode tức thì lưu trong `localStorage`, đồng bộ cả cảnh 3D Three.js.
- **Cách ly dữ liệu Multi-tenant**:
  - Frontend: Mỗi Chủ nhà có namespace lưu trữ riêng (`angia-workspace-v2::<tenantId>` + IndexedDB riêng). Khách thuê chỉ thấy phòng, hóa đơn và giao dịch của riêng mình.
  - Backend / Database (tùy chọn): Shared Schema + `tenantId` + **PostgreSQL Row Level Security (RLS)** (`prisma/schema.prisma`, `prisma/rls_policies.sql`, `prisma/middleware/tenantIsolation.ts`, `infra/postgres/init.sql`).

### Tài khoản trải nghiệm Multi-tenant
- **Chủ nhà A (Quận 3 — 12 phòng)**: `admin@cpm-tower.vn` / `cpm2026`
- **Chủ nhà B (Bình Thạnh — 2 phòng tách biệt)**: `landlord2@angia-home.vn` / `angia2026`
- **Chủ nhà mới**: Chọn tab *Đăng ký Chủ nhà mới* để khởi tạo không gian dữ liệu trống 100% tách biệt.

---

## Triển khai 24/7 lên Internet công khai (Cloud Hosting miễn phí)

Dự án chạy **100% độc lập dưới dạng Frontend SPA** (React + Vite + Three.js + OCR + Firebase Auth/Firestore) và đi kèm **Express Multi-tenant API + PostgreSQL RLS** tùy chọn. Không phụ thuộc máy tính cá nhân — tắt máy web vẫn chạy 24/7 qua HTTPS cố định.

### Phương án 1 (Khuyên dùng): Cloudflare Pages (`*.pages.dev`) — Miễn phí, không bao giờ ngủ, băng thông không giới hạn
1. Đưa mã nguồn lên GitHub (không commit `.env` / `.env.local`).
2. Vào [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Chọn repository và nhánh (`main` hoặc `an-gia-v2`), cấu hình:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
   - **Environment variables**: `NODE_VERSION = 22` (dự án đã có sẵn `.nvmrc`, `public/_redirects`, `public/_headers`, `wrangler.toml`).
4. Nhấn **Save and Deploy** → nhận link HTTPS công khai `https://<project>.pages.dev`.

### Phương án 2: Vercel (`*.vercel.app`) — Miễn phí, deploy tự động 1-click
1. Vào [vercel.com/new](https://vercel.com/new) → **Import Git Repository**.
2. Cấu hình đã sẵn trong `vercel.json` (**Framework**: `Vite`, **Build**: `npm run build`, **Output**: `dist`).
3. Nhấn **Deploy** → nhận link HTTPS công khai `https://<project>.vercel.app`.

### Phương án 3 (Full-stack Frontend + Express API): Render (`*.onrender.com`)
1. Vào [dashboard.render.com/blueprints](https://dashboard.render.com/blueprints) → **New Blueprint Instance** → chọn repo GitHub.
2. Render tự đọc `render.yaml` (Region: **Singapore**, Plan: **Free**, Build: `npm ci --include=dev && npm run build:all`, Start: `npm run start`, Healthcheck: `/api/health`).
3. Khai báo `DATABASE_URL` (nếu dùng Supabase PostgreSQL RLS) và `CORS_ORIGIN` → nhận link HTTPS công khai `https://<service>.onrender.com`.

### Gắn Tên miền riêng (Custom Domain + HTTPS miễn phí)
- **Cloudflare Pages**: Project → **Custom domains** → **Set up a custom domain** → nhập tên miền → trỏ bản ghi `CNAME` (ví dụ `app` → `<project>.pages.dev`) hoặc chuyển Nameserver sang Cloudflare → SSL tự động kích hoạt sau 1–5 phút.
- **Vercel**: Project → **Settings** → **Domains** → thêm domain → trỏ `A` (`76.76.21.21`) cho tên miền gốc hoặc `CNAME` (`cname.vercel-dns.com`) cho subdomain.
- **Render**: Service → **Settings** → **Custom Domains** → thêm domain → trỏ `CNAME` tới `<service>.onrender.com`.
- **Lưu ý sau khi gắn domain**: Thêm domain mới vào **Firebase Console → Authentication → Settings → Authorized domains** (để đăng nhập Google hoạt động) và cập nhật `CORS_ORIGIN` (nếu dùng Backend API).

---

## Kiểm thử & Build Production

```bash
npm ci
npm run lint        # Kiểm tra TypeScript (tsc --noEmit)
npm test            # Chạy toàn bộ unit tests (19/19)
npm run build       # Build Frontend SPA (dist/)
npm run build:all   # Build cả Frontend SPA (dist/) và Backend API (dist-server/server.mjs)
```
