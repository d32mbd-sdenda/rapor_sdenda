/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginPage } from './components/LoginPage';
import { AppShell, NavSectionId } from './components/AppShell';
import { AdminOverview } from './components/admin/AdminOverview';
import { MasterDataPanel } from './components/admin/MasterDataPanel';
import { AccountManagementPanel } from './components/admin/AccountManagementPanel';
import { GradeInputWorkspace } from './components/teacher/GradeInputWorkspace';
import { WaliKelasExtrasWorkspace } from './components/teacher/WaliKelasExtrasWorkspace';
import { KokurikulerWorkspace } from './components/teacher/KokurikulerWorkspace';
import { LegerWorkspace } from './components/report/LegerWorkspace';
import { RaporPrintView } from './components/report/RaporPrintView';
import { BukuIndukPrintView } from './components/report/BukuIndukPrintView';

function AppContent() {
  const { authReady, firebaseUser, userProfile } = useAuth();
  const [activeSection, setActiveSection] = useState<NavSectionId>('admin-monitor');

  useEffect(() => {
    if (!userProfile) return;
    if (userProfile.role === 'admin') {
      setActiveSection('admin-monitor');
    } else {
      setActiveSection('teacher-grades');
    }
  }, [userProfile?.uid, userProfile?.role]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-sky-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-500">Menghubungkan ke Cloud E-Rapor...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return <LoginPage />;
  }

  const renderSection = () => {
    if (userProfile.role === 'admin') {
      if (activeSection === 'admin-monitor') return <AdminOverview />;
      if (activeSection === 'admin-master') return <MasterDataPanel />;
      if (activeSection === 'admin-accounts') return <AccountManagementPanel />;
    }

    if (activeSection === 'teacher-grades') {
      return <GradeInputWorkspace />;
    }

    if (userProfile.role === 'admin' || userProfile.role === 'wali_kelas') {
      if (activeSection === 'teacher-extras') return <WaliKelasExtrasWorkspace />;
      if (activeSection === 'teacher-kokurikuler') return <KokurikulerWorkspace />;
      if (activeSection === 'leger-nilai') return <LegerWorkspace />;
      if (activeSection === 'rapor-print') return <RaporPrintView />;
      if (activeSection === 'buku-induk') return <BukuIndukPrintView />;
    }

    return userProfile.role === 'admin' ? <AdminOverview /> : <GradeInputWorkspace />;
  };

  return (
    <AppShell activeSection={activeSection} onSelectSection={setActiveSection}>
      {renderSection()}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ErrorBoundary>
  );
}
