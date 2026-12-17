import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  HelpCircle,
  Lock,
  LogOut,
  Mail,
  Printer,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_PRICING_URL,
  FIRESTORE_QUOTA_UPGRADE_URL,
} from '../lib/firebase';
import { CloudDeployGuideModal } from './CloudDeployGuideModal';

export function LoginPage() {
  const {
    firebaseUser,
    needsEmailVerification,
    unregisteredEmail,
    unauthorizedDomain,
    authError,
    quotaExceeded,
    clearAuthError,
    loginWithGoogle,
    loginWithUsername,
    resendVerificationEmail,
    reloadVerificationStatus,
    refreshProfile,
    logout,
  } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retryingProfile, setRetryingProfile] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [domainCopied, setDomainCopied] = useState(false);

  const handleRetryProfile = async () => {
    setRetryingProfile(true);
    try {
      await refreshProfile();
    } finally {
      setRetryingProfile(false);
    }
  };

  const handleCopyDomain = async () => {
    if (!unauthorizedDomain || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(unauthorizedDomain);
      setDomainCopied(true);
      setTimeout(() => setDomainCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setSubmitting(true);
    try {
      await loginWithUsername(username, password);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setSubmitting(true);
    try {
      await loginWithGoogle();
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    await resendVerificationEmail();
    setVerificationSent(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract (3 zones) */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <div className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
              E-Rapor SD Kurikulum Merdeka
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
            <span className="whitespace-nowrap shrink-0">Fase A (Kelas 1–2)</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="whitespace-nowrap shrink-0">Fase B (Kelas 3–4)</span>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="whitespace-nowrap shrink-0">Fase C (Kelas 5–6)</span>
          </nav>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-4 h-4 text-sky-600" />
            Panduan Cloud & Deploy
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-8 sm:py-12">
        <div className="max-w-6xl w-full grid lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Editorial Showcase with Precision Visual Preview */}
          <div className="lg:col-span-7 bg-slate-900 text-white rounded-2xl p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden">
            {/* Subtle architectural grid lines */}
            <svg
              className="absolute inset-0 w-full h-full opacity-[0.06] pointer-events-none"
              aria-hidden="true"
            >
              <defs>
                <pattern id="login-grid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="white" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#login-grid)" />
            </svg>

            <div className="relative z-10">
              <p className="text-xs font-medium text-sky-300 tracking-wide">
                Standar Penilaian Kemendikbudristek · Sinkronisasi Real-Time Cloud
              </p>
              <h1 className="mt-3 font-display text-3xl sm:text-4xl font-bold tracking-tight text-balance leading-tight">
                Sistem Rapor Digital Sekolah Dasar yang Presisi dan Kolaboratif
              </h1>
              <p className="mt-4 text-sm text-slate-300 leading-relaxed max-w-xl">
                Wali Kelas dan Guru Mata Pelajaran dapat menginput Tujuan Pembelajaran, nilai formatif, sumatif, serta nilai kokurikuler secara bersamaan dari perangkat berbeda.
              </p>

              {/* Illustrative Mini Dashboard Preview Card */}
              <div className="mt-8 bg-slate-800/80 border border-slate-700/80 rounded-xl p-5 grid sm:grid-cols-12 gap-5 items-center">
                <div className="sm:col-span-4 flex items-center gap-4">
                  <svg viewBox="0 0 100 100" className="w-20 h-20 shrink-0" aria-hidden="true">
                    <circle cx="50" cy="50" r="38" fill="none" stroke="#334155" strokeWidth="10" />
                    <circle
                      cx="50"
                      cy="50"
                      r="38"
                      fill="none"
                      stroke="#0ea5e9"
                      strokeWidth="10"
                      strokeDasharray="195 239"
                      strokeLinecap="round"
                      transform="rotate(-90 50 50)"
                    />
                    <text
                      x="50"
                      y="54"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="18"
                      fontWeight="700"
                      className="font-mono-num"
                    >
                      82%
                    </text>
                  </svg>
                  <div>
                    <p className="text-xs font-semibold text-white">Monitoring Progres</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Pantau ketuntasan input tiap kelas secara langsung
                    </p>
                  </div>
                </div>

                <div className="sm:col-span-8 space-y-2.5 border-t sm:border-t-0 sm:border-l border-slate-700/80 pt-4 sm:pt-0 sm:pl-5">
                  {[
                    { label: 'Kelas 4A · Matematika', pct: '100%', width: '100%', color: 'bg-emerald-500' },
                    { label: 'Kelas 5B · IPAS', pct: '85%', width: '85%', color: 'bg-sky-500' },
                    { label: 'Kelas 2A · PJOK', pct: '64%', width: '64%', color: 'bg-amber-500' },
                  ].map((item) => (
                    <div key={item.label} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-200">{item.label}</span>
                        <span className="font-mono-num text-slate-300">{item.pct}</span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full ${item.color}`} style={{ width: item.width }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3 Role Pillars */}
            <div className="relative z-10 mt-8 pt-6 border-t border-slate-800 grid sm:grid-cols-3 gap-5">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Admin Sekolah</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Master data Dapodik, ekspor-impor CSV siswa, dan kunci nilai.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Users className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Wali Kelas</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Narasi capaian otomatis, ekskul, absensi, serta Nilai Kokurikuler.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Printer className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-xs font-semibold text-white">Cetak Resmi A4/F4</h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Rapor lengkap, Leger XLSX lanskap, serta Buku Induk siap cetak.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-center">
            {firebaseUser && needsEmailVerification ? (
              <div className="space-y-4">
                <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Mail className="w-6 h-6" />
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Verifikasi Alamat Email Anda
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Akun <strong>{firebaseUser.email}</strong> perlu diverifikasi terlebih dahulu. Periksa kotak masuk atau folder spam Anda.
                </p>
                {verificationSent && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Email verifikasi baru telah dikirimkan.
                  </div>
                )}
                {authError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {authError}
                  </div>
                )}
                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={reloadVerificationStatus}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Saya Sudah Verifikasi
                  </button>
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    Kirim Ulang Email
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-500 hover:text-slate-900"
                  >
                    <LogOut className="w-4 h-4" />
                    Keluar
                  </button>
                </div>
              </div>
            ) : firebaseUser && unregisteredEmail ? (
              <div className="space-y-4">
                <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Lock className="w-6 h-6" />
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Akun Belum Terdaftar di Sekolah
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Akun <strong>{unregisteredEmail}</strong> belum didaftarkan oleh Admin Sekolah pada sistem E-Rapor ini.
                </p>
                <p className="text-xs text-slate-500">
                  Minta Operator/Admin Sekolah untuk menambahkan Username atau Email Anda pada menu <em>Manajemen Akun Guru</em>.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={logout}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Ganti Akun Lain
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-sky-700">
                  <FileCheck2 className="w-4 h-4" />
                  Portal Guru & Operator Sekolah
                </div>
                <h2 className="mt-2 font-display text-2xl font-bold text-slate-900">
                  Masuk ke E-Rapor SD
                </h2>
                <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
                  Masuk menggunakan Username & Kata Sandi dari Admin, atau akun Google (Gmail / belajar.id) Anda.
                </p>

                {authError && (
                  <div className="mt-4 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium leading-relaxed">{authError}</span>
                      <button
                        type="button"
                        onClick={clearAuthError}
                        className="text-red-500 hover:text-red-800 font-semibold shrink-0"
                      >
                        Tutup
                      </button>
                    </div>
                    {firebaseUser && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={handleRetryProfile}
                          disabled={retryingProfile}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-700 hover:bg-red-800 text-white font-semibold disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${retryingProfile ? 'animate-spin' : ''}`} />
                          {retryingProfile ? 'Memuat Ulang...' : 'Coba Muat Ulang Profil'}
                        </button>
                        <button
                          type="button"
                          onClick={logout}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white border border-red-200 text-red-700 hover:bg-red-100 font-medium"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Ganti Akun
                        </button>
                      </div>
                    )}
                    {quotaExceeded && (
                      <div className="bg-white border border-red-200 rounded-md p-2.5 space-y-1.5 text-[11px] text-slate-700">
                        <p className="font-semibold text-slate-900">
                          Batas Kuota Harian Cloud Firestore Tercapai
                        </p>
                        <p className="leading-relaxed">
                          Proyek Firebase paket gratis (Spark) memiliki batas transaksi harian (50.000 baca / 40.000 tulis per hari) yang direset otomatis setiap hari sekitar pukul <strong>15.00 WIB</strong>.
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-0.5">
                          <a
                            href={FIRESTORE_QUOTA_UPGRADE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 font-semibold underline"
                          >
                            Cek / Upgrade Kuota di Firebase Console
                            <ExternalLink className="w-3 h-3" />
                          </a>
                          <a
                            href={FIRESTORE_PRICING_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 underline"
                          >
                            Info Batas Paket Spark
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    )}
                    {unauthorizedDomain && (
                      <div className="bg-white border border-red-200 rounded-md p-2.5 space-y-2 text-[11px] text-slate-700">
                        <p className="font-semibold text-slate-900">
                          Cara mengatasi untuk URL Publish ini:
                        </p>
                        <ol className="list-decimal pl-4 space-y-1">
                          <li>Salin domain berikut:</li>
                        </ol>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 px-2 py-1 rounded bg-slate-100 border border-slate-200 font-mono-num text-[11px] text-slate-900 break-all">
                            {unauthorizedDomain}
                          </code>
                          <button
                            type="button"
                            onClick={handleCopyDomain}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white hover:bg-slate-800 font-medium shrink-0"
                          >
                            {domainCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {domainCopied ? 'Tersalin' : 'Salin'}
                          </button>
                        </div>
                        <ol start={2} className="list-decimal pl-4 space-y-1">
                          <li>
                            Buka <strong>Firebase Console → Authentication → Settings → Authorized domains</strong>, klik <strong>Add domain</strong>, lalu tempel domain di atas.
                          </li>
                          <li>
                            Setelah disimpan, muat ulang halaman ini dan klik tombol login Google lagi (atau gunakan form <em>Username & Kata Sandi</em> di bawah untuk guru).
                          </li>
                        </ol>
                        <a
                          href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-sky-700 hover:text-sky-900 font-semibold underline pt-0.5"
                        >
                          Buka Authorized Domains di Firebase Console
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleUsernameSubmit} className="mt-6 space-y-4">
                  <div>
                    <label htmlFor="login-username" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Username Guru / Email
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-username"
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Misal: guru4a atau siti.aminah"
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Kata Sandi
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Masukkan kata sandi"
                        className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Memproses...' : 'Masuk dengan Username'}
                  </button>
                </form>

                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-xs text-slate-400">atau masuk dengan Google</span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                    />
                  </svg>
                  Masuk dengan Google (Gmail / belajar.id)
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      <CloudDeployGuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
