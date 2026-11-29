import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type { AuthSession, RegisteredAccount, Room, Tenant } from '../types/cpm';
import {
  accountToSession,
  loadRegisteredAccounts,
  resolveAccountAuthentication,
  saveRegisteredAccounts,
} from '../utils/authRegistry';
import { signInWithFacebook, signInWithGoogle } from '../services/firebase';
import { DarkModeToggle } from './DarkModeToggle';

interface RolePortalGateProps {
  buildingName: string;
  buildingAddress: string;
  rooms: Room[];
  tenants: Tenant[];
  selectedTenantId: string;
  onAuthenticated: (session: AuthSession) => void;
}

export const RolePortalGate: React.FC<RolePortalGateProps> = ({
  buildingName,
  buildingAddress,
  rooms,
  tenants,
  selectedTenantId,
  onAuthenticated,
}) => {
  const activeTenants = tenants.filter((t) => t.status === 'dang_thue');
  const [accounts, setAccounts] = useState<RegisteredAccount[]>(() => loadRegisteredAccounts());

  // Landlord Email/Password Auth State
  const [landlordMode, setLandlordMode] = useState<'login' | 'register'>('login');
  const [landlordEmail, setLandlordEmail] = useState('admin@cpm-tower.vn');
  const [landlordPassword, setLandlordPassword] = useState('cpm2026');
  const [landlordName, setLandlordName] = useState('');
  const [landlordError, setLandlordError] = useState<string | null>(null);

  // Tenant OAuth + Email Fallback Auth State
  const [pickedTenantId, setPickedTenantId] = useState<string>(
    activeTenants.find((t) => t.id === selectedTenantId)?.id ??
      activeTenants.find((t) => t.id === 'ten-03')?.id ??
      activeTenants[0]?.id ??
      ''
  );
  const [showTenantEmailFallback, setShowTenantEmailFallback] = useState(false);
  const [tenantEmailMode, setTenantEmailMode] = useState<'login' | 'register'>('register');
  const [tenantEmail, setTenantEmail] = useState('');
  const [tenantPassword, setTenantPassword] = useState('');
  const [tenantFullName, setTenantFullName] = useState('');
  const [tenantAuthNotice, setTenantAuthNotice] = useState<string | null>(null);
  const [oauthLoading, setOauthLoading] = useState<'google' | 'facebook' | null>(null);

  const commitAccountAndSignIn = (account: RegisteredAccount, avatarUrl?: string) => {
    const exists = accounts.some((a) => a.id === account.id);
    if (!exists) {
      const next = [account, ...accounts];
      setAccounts(next);
      saveRegisteredAccounts(next);
    }
    onAuthenticated(accountToSession(account, avatarUrl));
  };

  const handleLandlordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLandlordError(null);
    const result = resolveAccountAuthentication({
      accounts,
      email: landlordEmail,
      password: landlordPassword,
      fullName: landlordName,
      role: 'landlord',
      provider: 'email',
      mode: landlordMode,
    });
    if (!result.ok || !result.account) {
      setLandlordError(result.error ?? 'Đăng nhập thất bại.');
      return;
    }
    commitAccountAndSignIn(result.account);
  };

  const handleTenantOAuth = async (provider: 'google' | 'facebook') => {
    setTenantAuthNotice(null);
    setOauthLoading(provider);
    try {
      const cred =
        provider === 'google' ? await signInWithGoogle() : await signInWithFacebook();
      const user = cred.user;
      const email =
        user.email ||
        `${provider}_${user.uid.slice(0, 8)}@cpm-oauth.local`;

      const result = resolveAccountAuthentication({
        accounts,
        email,
        fullName: user.displayName || 'Khách thuê An Gia',
        role: 'tenant',
        provider,
        providerId: `${provider}:${user.uid}`,
        tenantId: pickedTenantId,
        mode: 'login',
      });

      if (!result.ok || !result.account) {
        setTenantAuthNotice(result.error ?? 'Không thể xác thực tài khoản.');
        return;
      }
      commitAccountAndSignIn(result.account, user.photoURL ?? undefined);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (provider === 'facebook' && message.includes('operation-not-allowed')) {
        setTenantAuthNotice(
          'Facebook Login cần bật trong Firebase Console (Authentication → Sign-in method → Facebook). Bạn có thể dùng Google, Email/Mật khẩu bên dưới hoặc hồ sơ trải nghiệm nhanh.'
        );
      } else if (message.includes('popup-blocked') || message.includes('popup-closed')) {
        setTenantAuthNotice(
          `Cửa sổ đăng nhập ${provider === 'google' ? 'Google' : 'Facebook'} bị đóng hoặc chặn. Vui lòng thử lại hoặc dùng Email/Mật khẩu dự phòng.`
        );
      } else {
        setTenantAuthNotice(
          `Không thể kết nối ${provider === 'google' ? 'Google' : 'Facebook'} OAuth lúc này. Bạn có thể đăng ký/đăng nhập bằng Email dự phòng ngay bên dưới.`
        );
      }
      setShowTenantEmailFallback(true);
    } finally {
      setOauthLoading(null);
    }
  };

  const handleTenantEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTenantAuthNotice(null);
    const result = resolveAccountAuthentication({
      accounts,
      email: tenantEmail,
      password: tenantPassword,
      fullName: tenantFullName,
      role: 'tenant',
      provider: 'email',
      tenantId: pickedTenantId,
      mode: tenantEmailMode,
    });
    if (!result.ok || !result.account) {
      setTenantAuthNotice(result.error ?? 'Đăng nhập thất bại.');
      return;
    }
    commitAccountAndSignIn(result.account);
  };

  const handleQuickDemoTenant = () => {
    const picked = activeTenants.find((t) => t.id === pickedTenantId) ?? activeTenants[0];
    const email = picked?.email || 'thaovy.tran@gmail.com';
    const result = resolveAccountAuthentication({
      accounts,
      email,
      fullName: picked?.fullName || 'Trần Thảo Vy',
      role: 'tenant',
      provider: 'google',
      providerId: `google:demo-${picked?.id ?? 'ten-03'}`,
      tenantId: picked?.id ?? 'ten-03',
      mode: 'login',
    });
    if (result.ok && result.account) {
      commitAccountAndSignIn(result.account);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-slate-50 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 flex flex-col justify-between overflow-y-auto transition-colors duration-200">
      {/* Top Minimal Brand Header */}
      <header className="w-full bg-white dark:bg-[#0F172A] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#D4A853]/15 border border-[#D4A853]/40 flex items-center justify-center">
              <Building2 className="w-5 h-5 text-[#9A7422] dark:text-[#D4A853]" />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                An Gia Smart Home 3D
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                CPM · Quản lý tòa nhà Multi-tenant (20 · 100+ · 1.000 phòng)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200">{buildingName}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{buildingAddress}</p>
            </div>
            <DarkModeToggle showLabel />
          </div>
        </div>
      </header>

      {/* Main Split Authentication Gate */}
      <main className="w-full max-w-6xl mx-auto px-6 py-8 flex-1 flex flex-col justify-center">
        <div className="max-w-3xl mb-8">
          <p className="text-xs font-mono font-semibold uppercase tracking-[0.18em] text-[#9A7422] dark:text-[#D4A853] mb-2">
            Multi-tenant Data Isolation · Phân quyền cố định theo tài khoản
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
            Đăng nhập theo vai trò sử dụng của bạn
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-2.5 leading-relaxed">
            Mỗi Chủ nhà sở hữu không gian dữ liệu cách ly riêng (<code className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">tenant_id</code> + PostgreSQL RLS). Khách thuê chỉ thấy phòng và hóa đơn của riêng mình.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* Card 1: Tenant OAuth (Facebook + Google + Email Fallback) */}
          <section className="rounded-2xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-sm dark:shadow-none p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-sky-500/10 border border-sky-500/25 flex items-center justify-center">
                  <KeyRound className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                </div>
                <span className="text-xs font-mono text-sky-600 dark:text-sky-400">Tenant OAuth Login</span>
              </div>

              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Khách thuê (Người dùng phổ thông)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  Đăng nhập nhanh 1 chạm bằng Facebook hoặc Google. Xem chi phí phòng riêng, thanh toán online MoMo/ZaloPay/VietQR, tìm phòng gần nơi làm việc và liên hệ trực tiếp Zalo / Messenger.
                </p>
              </div>

              {/* Primary Social OAuth Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={oauthLoading !== null}
                  onClick={() => void handleTenantOAuth('google')}
                  className="py-2.5 px-3.5 rounded-xl bg-white dark:bg-slate-100 hover:bg-slate-100 dark:hover:bg-white border border-slate-300 dark:border-transparent text-slate-900 text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <span className="font-mono font-bold text-sm">G</span>
                  <span>
                    {oauthLoading === 'google' ? 'Đang kết nối...' : 'Đăng nhập với Google'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={oauthLoading !== null}
                  onClick={() => void handleTenantOAuth('facebook')}
                  className="py-2.5 px-3.5 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <span className="font-mono font-bold text-sm">f</span>
                  <span>
                    {oauthLoading === 'facebook' ? 'Đang kết nối...' : 'Đăng nhập với Facebook'}
                  </span>
                </button>
              </div>

              {/* Quick Demo Profile Selector */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700/80 space-y-2.5">
                <label className="block space-y-1.5">
                  <span className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Hồ sơ cư dân liên kết (trải nghiệm nhanh)</span>
                  </span>
                  <select
                    value={pickedTenantId}
                    onChange={(e) => setPickedTenantId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {activeTenants.map((t) => {
                      const room = rooms.find((r) => r.id === t.roomId);
                      return (
                        <option key={t.id} value={t.id}>
                          {t.fullName} — {room?.roomNumber ?? t.roomId} ({room?.name ?? 'Phòng thuê'})
                        </option>
                      );
                    })}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleQuickDemoTenant}
                  className="w-full py-2.5 px-3.5 rounded-lg bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 border border-sky-200 dark:border-sky-500/35 text-sky-700 dark:text-sky-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Vào Cổng Khách thuê (Phiên cư dân đã chọn)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Email/Password Fallback Toggle */}
              <div className="pt-1 border-t border-slate-200 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setShowTenantEmailFallback((v) => !v)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline"
                >
                  {showTenantEmailFallback
                    ? 'Ẩn đăng nhập dự phòng bằng Email'
                    : 'Mạng chặn Facebook/Google? Dùng Email & Mật khẩu dự phòng'}
                </button>

                {showTenantEmailFallback && (
                  <form onSubmit={handleTenantEmailSubmit} className="mt-3 space-y-2.5 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTenantEmailMode('register')}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          tenantEmailMode === 'register'
                            ? 'bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Đăng ký mới
                      </button>
                      <button
                        type="button"
                        onClick={() => setTenantEmailMode('login')}
                        className={`px-2.5 py-1 rounded-md font-medium ${
                          tenantEmailMode === 'login'
                            ? 'bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Đăng nhập Email
                      </button>
                    </div>
                    {tenantEmailMode === 'register' && (
                      <input
                        type="text"
                        placeholder="Họ và tên khách thuê"
                        value={tenantFullName}
                        onChange={(e) => setTenantFullName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    )}
                    <input
                      type="email"
                      required
                      placeholder="Email khách thuê (VD: thaovy.tran@gmail.com để thử chặn trùng OAuth)"
                      value={tenantEmail}
                      onChange={(e) => setTenantEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="password"
                      required
                      placeholder="Mật khẩu (tối thiểu 6 ký tự)"
                      value={tenantPassword}
                      onChange={(e) => setTenantPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white font-semibold"
                    >
                      {tenantEmailMode === 'register' ? 'Đăng ký tài khoản Khách thuê' : 'Đăng nhập bằng Email'}
                    </button>
                  </form>
                )}
              </div>

              {tenantAuthNotice && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>{tenantAuthNotice}</span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Dữ liệu riêng tư theo hồ sơ cư dân</span>
              <span className="font-mono text-sky-600 dark:text-sky-400">Vai trò cố định: Tenant</span>
            </div>
          </section>

          {/* Card 2: Landlord Email/Password Auth */}
          <section className="rounded-2xl bg-white dark:bg-[#1E293B] border border-[#D4A853]/50 shadow-sm dark:shadow-none p-6 sm:p-7 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-[#D4A853]/15 border border-[#D4A853]/35 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-[#9A7422] dark:text-[#D4A853]" />
                </div>
                <span className="text-xs font-mono font-semibold text-[#9A7422] dark:text-[#D4A853]">
                  Free 20 · Pro 100+ · Business 1.000 phòng
                </span>
              </div>

              <div>
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Chủ nhà &amp; Ban Quản lý
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  Mỗi tài khoản Chủ nhà có kho dữ liệu độc lập hoàn toàn (phòng, khách thuê, hóa đơn, sao lưu). Đăng ký tài khoản mới để khởi tạo không gian riêng không trùng lặp.
                </p>
              </div>

              {/* Landlord Login / Register Switch */}
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setLandlordMode('login');
                    setLandlordError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                    landlordMode === 'login'
                      ? 'bg-[#D4A853]/18 text-[#7C5B14] dark:text-[#F2D08B] border border-[#D4A853]/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Đăng nhập Chủ nhà
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLandlordMode('register');
                    setLandlordEmail('');
                    setLandlordPassword('');
                    setLandlordError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                    landlordMode === 'register'
                      ? 'bg-[#D4A853]/18 text-[#7C5B14] dark:text-[#F2D08B] border border-[#D4A853]/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Đăng ký Chủ nhà mới
                </button>
              </div>

              <form onSubmit={handleLandlordSubmit} className="space-y-3 text-xs">
                {landlordMode === 'register' && (
                  <label className="block space-y-1">
                    <span className="text-slate-600 dark:text-slate-400">Họ tên Chủ nhà / Đơn vị quản lý</span>
                    <input
                      type="text"
                      required
                      placeholder="VD: Nguyễn Văn Minh — Chủ nhà Quận 3"
                      value={landlordName}
                      onChange={(e) => setLandlordName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-[#D4A853]" />
                    <span>Email quản lý</span>
                  </span>
                  <input
                    type="email"
                    required
                    value={landlordEmail}
                    onChange={(e) => setLandlordEmail(e.target.value)}
                    placeholder="admin@cpm-tower.vn"
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#D4A853]" />
                    <span>Mật khẩu</span>
                  </span>
                  <input
                    type="password"
                    required
                    value={landlordPassword}
                    onChange={(e) => setLandlordPassword(e.target.value)}
                    placeholder="Nhập mật khẩu..."
                    className="w-full px-3 py-2.5 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </label>

                {landlordError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{landlordError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-3 px-4 rounded-xl bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>
                    {landlordMode === 'login' ? 'Đăng nhập Cổng Quản lý' : 'Tạo tài khoản Chủ nhà (Dữ liệu riêng)'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 pt-1">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                  <span>Gói Free: Miễn phí mãi mãi · Tối đa 20 phòng &amp; 50 khách thuê</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                  <span>Gói Pro (120k/tháng · Trial 30 ngày): 100+ phòng + OCR hóa đơn</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A853] shrink-0" />
                  <span>Gói Business (500k/tháng): 1.000 phòng + phân trang &amp; RLS</span>
                </li>
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setLandlordMode('login');
                    setLandlordEmail('admin@cpm-tower.vn');
                    setLandlordPassword('cpm2026');
                  }}
                  className="underline hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Chủ nhà A (Quận 3)
                </button>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => {
                    setLandlordMode('login');
                    setLandlordEmail('landlord2@angia-home.vn');
                    setLandlordPassword('angia2026');
                  }}
                  className="underline hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Chủ nhà B (Bình Thạnh)
                </button>
              </div>
              <span className="font-mono text-[#9A7422] dark:text-[#D4A853]">Multi-tenant Landlord</span>
            </div>
          </section>
        </div>
      </main>

      <footer className="w-full max-w-6xl mx-auto px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>An Gia Smart Home 3D — CPM</span>
        <span>White + Dark Mode · Multi-tenant RLS · Free 20 / Pro 100+ / Business 1.000 phòng</span>
      </footer>
    </div>
  );
};
