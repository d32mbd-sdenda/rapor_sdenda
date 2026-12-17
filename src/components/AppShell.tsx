import React, { useState } from 'react';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  HelpCircle,
  Lock,
  LogOut,
  Menu,
  Printer,
  Sparkles,
  Table2,
  Unlock,
  UserCog,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { CloudDeployGuideModal } from './CloudDeployGuideModal';

export type NavSectionId =
  | 'admin-monitor'
  | 'admin-master'
  | 'admin-accounts'
  | 'teacher-grades'
  | 'teacher-extras'
  | 'teacher-kokurikuler'
  | 'leger-nilai'
  | 'rapor-print'
  | 'buku-induk';

interface NavItem {
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<'admin' | 'wali_kelas' | 'guru_mapel'>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'admin-monitor', label: 'Monitoring Progres', icon: BarChart3, roles: ['admin'] },
  { id: 'admin-master', label: 'Master Data Sekolah', icon: Database, roles: ['admin'] },
  { id: 'admin-accounts', label: 'Manajemen Akun Guru', icon: UserCog, roles: ['admin'] },
  { id: 'teacher-grades', label: 'Input TP & Nilai Mapel', icon: FileSpreadsheet, roles: ['admin', 'wali_kelas', 'guru_mapel'] },
  { id: 'teacher-extras', label: 'Ekskul & Absensi', icon: ClipboardCheck, roles: ['admin', 'wali_kelas'] },
  { id: 'teacher-kokurikuler', label: 'Nilai Kokurikuler', icon: Sparkles, roles: ['admin', 'wali_kelas'] },
  { id: 'leger-nilai', label: 'Leger & Rekap Nilai', icon: Table2, roles: ['admin', 'wali_kelas'] },
  { id: 'rapor-print', label: 'Cetak Rapor A4 / F4', icon: Printer, roles: ['admin', 'wali_kelas'] },
  { id: 'buku-induk', label: 'Cetak Buku Induk', icon: BookMarked, roles: ['admin', 'wali_kelas'] },
];

const ROLE_LABELS: Record<'admin' | 'wali_kelas' | 'guru_mapel', string> = {
  admin: 'Admin / Operator',
  wali_kelas: 'Wali Kelas',
  guru_mapel: 'Guru Mata Pelajaran',
};

interface AppShellProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  children: React.ReactNode;
}

export function AppShell({ activeSection, onSelectSection, children }: AppShellProps) {
  const { userProfile, schoolSettings, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  if (!userProfile) return null;

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(userProfile.role));
  const currentItem = allowedItems.find((item) => item.id === activeSection) || allowedItems[0];
  const isLocked = Boolean(schoolSettings?.isGradesLocked);

  const handleNavClick = (id: NavSectionId) => {
    onSelectSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex print:block print:min-h-0 print:bg-white">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-sm text-slate-900 truncate">
            E-Rapor SD Merdeka
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Menu utama">
          {allowedItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
                  isActive
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-slate-900 truncate">{userProfile.displayName}</p>
            <p className="text-slate-500 truncate mt-0.5">{ROLE_LABELS[userProfile.role]}</p>
            <p className="text-slate-400 truncate mt-0.5 font-mono-num">
              {userProfile.email.endsWith('@erapor-sd.local')
                ? `@${userProfile.username || userProfile.email.split('@')[0]}`
                : userProfile.email}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar Akun
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                  <BookOpen className="w-4 h-4" />
                </div>
                <span className="font-display font-bold text-sm text-slate-900">
                  E-Rapor SD
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {allowedItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors text-left ${
                      isActive
                        ? 'bg-sky-50 text-sky-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-600' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <div className="text-xs">
                <p className="font-semibold text-slate-900">{userProfile.displayName}</p>
                <p className="text-slate-500">{ROLE_LABELS[userProfile.role]}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar Akun
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 print:block">
        <header className="no-print h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Buka navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex items-center gap-2 text-sm">
              <span className="hidden sm:inline text-slate-500 truncate max-w-[200px]">
                {schoolSettings?.schoolName || 'Sekolah Dasar'}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentItem?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs">
            <div className="hidden md:flex items-center gap-2 text-slate-600 whitespace-nowrap">
              <span className="font-mono-num">
                TA {schoolSettings?.academicYear || '2026/2027'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Semester {schoolSettings?.semester === '2' ? 'Genap (2)' : 'Ganjil (1)'}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`inline-flex items-center gap-1 font-medium ${isLocked ? 'text-amber-700' : 'text-emerald-700'}`}>
                {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                {isLocked ? 'Nilai Terkunci' : 'Input Dibuka'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <HelpCircle className="w-3.5 h-3.5 text-sky-600" />
              Panduan Cloud
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto print:p-0 print:m-0 print:max-w-none print:block">
          {children}
        </main>
      </div>

      <CloudDeployGuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}
