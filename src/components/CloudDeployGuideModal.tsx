import React, { useState } from 'react';
import { X, Database, Globe, KeyRound, Layers, ExternalLink } from 'lucide-react';
import { FIREBASE_PROJECT_ID, PRODUCTION_APP_HOST, PRODUCTION_APP_URL } from '../lib/firebase';

interface CloudDeployGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function CloudDeployGuideModal({ isOpen, onClose }: CloudDeployGuideModalProps) {
  const [activeTab, setActiveTab] = useState<'schema' | 'firebase' | 'deploy'>('schema');

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Arsitektur Database Cloud & Panduan Deploy E-Rapor
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Skema Firestore real-time, aktivasi autentikasi guru, dan publikasi gratis ke Vercel / Netlify
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Tutup panduan"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-200 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setActiveTab('schema')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'schema'
                ? 'border-sky-600 text-sky-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-4 h-4" />
            1. Skema & Relasi Database
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('firebase')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'firebase'
                ? 'border-sky-600 text-sky-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-4 h-4" />
            2. Koneksi Firebase & Auth
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('deploy')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'deploy'
                ? 'border-sky-600 text-sky-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Globe className="w-4 h-4" />
            3. Deploy Vercel / Netlify
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm text-slate-700 leading-relaxed">
          {activeTab === 'schema' && (
            <div className="space-y-4">
              <p>
                Aplikasi ini menggunakan arsitektur <strong>Cloud Firestore Real-Time</strong> yang memisahkan master data, hak akses peran (RBAC), nilai intrakurikuler, nilai kokurikuler, dan pelacak progres agar banyak guru dapat menginput nilai secara bersamaan tanpa bentrok data.
              </p>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">Koleksi / Tabel</th>
                      <th className="py-2.5 px-3 font-semibold">Relasi Kunci</th>
                      <th className="py-2.5 px-3 font-semibold">Fungsi Utama</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">schoolSettings</td>
                      <td className="py-2.5 px-3">Dokumen tunggal (main)</td>
                      <td className="py-2.5 px-3">Identitas sekolah, NPSN, Tahun Ajaran, Semester, dan status Kunci Nilai.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">users & staffInvites</td>
                      <td className="py-2.5 px-3">uid / email → classId, subjectIds</td>
                      <td className="py-2.5 px-3">Akun & hak akses Admin, Wali Kelas (1 kelas), atau Guru Mapel (lintas kelas/mapel).</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">classes & subjects</td>
                      <td className="py-2.5 px-3">classId → waliKelasUid</td>
                      <td className="py-2.5 px-3">Master Kelas (Fase A/B/C) dan Mata Pelajaran Kurikulum Merdeka.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">students</td>
                      <td className="py-2.5 px-3">studentId → classId</td>
                      <td className="py-2.5 px-3">Data peserta didik (NIS, NISN, Nama, Fase, Orang Tua).</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">learningObjectives</td>
                      <td className="py-2.5 px-3">classId + subjectId + semester</td>
                      <td className="py-2.5 px-3">Tujuan Pembelajaran (TP) dan Lingkup Materi per mata pelajaran.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">grades</td>
                      <td className="py-2.5 px-3">tahun_sem_classId_subjectId_studentId</td>
                      <td className="py-2.5 px-3">Nilai formatif per TP, sumatif, nilai akhir, dan narasi capaian otomatis.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">gradeProgress</td>
                      <td className="py-2.5 px-3">tahun_sem_classId_subjectId</td>
                      <td className="py-2.5 px-3">Ringkasan progres pengisian nilai real-time untuk Dashboard Monitoring Admin.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">studentReports</td>
                      <td className="py-2.5 px-3">tahun_sem_classId_studentId</td>
                      <td className="py-2.5 px-3">Ekstrakurikuler, ketidakhadiran (S/I/A), catatan wali kelas, dan kenaikan kelas.</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3 font-mono-num font-medium text-slate-900">kokurikulerActivities &amp; kokurikulerAssessments</td>
                      <td className="py-2.5 px-3">activityId → classId, studentId</td>
                      <td className="py-2.5 px-3">Nilai Kokurikuler penguatan 8 dimensi profil lulusan &amp; narasi otomatis.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'firebase' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-sky-50 border border-sky-200 text-sky-900 text-xs">
                <strong>Status Koneksi Saat Ini:</strong> Proyek ini sudah terhubung langsung ke Cloud Firestore & Firebase Authentication melalui berkas <code className="font-mono-num">firebase-applet-config.json</code> dan aturan keamanan <code className="font-mono-num">firestore.rules</code>.
              </div>
              <ol className="list-decimal pl-5 space-y-3">
                <li>
                  <strong>Daftarkan Domain Publish ke Authorized Domains (Wajib untuk Login Google):</strong>
                  <p className="text-slate-600 mt-1">
                    Jika muncul error <code className="font-mono-num">auth/unauthorized-domain</code> saat membuka URL publish / shared (<code className="font-mono-num">*.run.app</code>, Vercel, atau Netlify), buka{' '}
                    <a
                      href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 underline font-medium"
                    >
                      Firebase Console → Authentication → Settings → Authorized domains
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    , klik <strong>Add domain</strong>, lalu masukkan hostname URL publish Anda.
                  </p>
                </li>
                <li>
                  <strong>Aktifkan Provider Login Email/Password (Untuk Akun Username Guru):</strong>
                  <p className="text-slate-600 mt-1">
                    Buka <em>Firebase Console → Authentication → Sign-in method</em>, klik <strong>Add new provider</strong>, pilih <strong>Email/Password</strong>, lalu aktifkan (<em>Enable</em>) dan simpan.
                  </p>
                </li>
                <li>
                  <strong>Daftarkan Akun Guru oleh Admin:</strong>
                  <p className="text-slate-600 mt-1">
                    Masuk sebagai Admin, buka menu <strong>Manajemen Akun Guru</strong>, lalu buat <strong>Username</strong> singkat (misal <code className="font-mono-num">guru4a</code>), kata sandi awal, serta penugasan kelas atau mata pelajaran.
                  </p>
                </li>
                <li>
                  <strong>Alternatif Migrasi ke Supabase (Jika Diperlukan):</strong>
                  <p className="text-slate-600 mt-1">
                    Buat proyek gratis di Supabase, jalankan DDL SQL untuk tabel yang sama, aktifkan Supabase Realtime pada tabel <code className="font-mono-num">grades</code> dan <code className="font-mono-num">grade_progress</code>, serta atur Row Level Security (RLS) berbasis <code className="font-mono-num">auth.uid()</code>.
                  </p>
                </li>
              </ol>
            </div>
          )}

          {activeTab === 'deploy' && (
            <div className="space-y-4">
              <p>
                Agar seluruh Wali Kelas dan Guru Mapel dapat mengakses aplikasi E-Rapor dari laptop atau jaringan sekolah masing-masing secara bersamaan:
              </p>
              <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">Integrasi Langsung Netlify Aktif</strong>
                  <a
                    href={PRODUCTION_APP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white font-semibold hover:bg-emerald-800 transition-colors"
                  >
                    Buka {PRODUCTION_APP_HOST}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <p className="text-emerald-900 leading-relaxed">
                  Konfigurasi <code className="font-mono-num">netlify.toml</code>, <code className="font-mono-num">public/_redirects</code>, dan <code className="font-mono-num">firebase-applet-config.json</code> sudah terpasang langsung sehingga deploy ke <strong>{PRODUCTION_APP_URL}</strong> langsung terhubung ke Cloud Firestore tanpa perlu mengatur ulang variabel lingkungan atau master data.
                </p>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <KeyRound className="w-4 h-4 text-sky-600" />
                    Opsi A: Deploy ke Vercel (Gratis)
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-600">
                    <li>Push kode proyek ke repositori GitHub sekolah.</li>
                    <li>Masuk ke <strong>vercel.com</strong> dan pilih <em>Add New Project</em>.</li>
                    <li>Pilih repositori, pastikan Framework Preset adalah <strong>Vite</strong> dan Build Command <code className="font-mono-num">npm run build</code> (Output: <code className="font-mono-num">dist</code>).</li>
                    <li>Klik <strong>Deploy</strong> hingga mendapatkan URL publik (misal <code className="font-mono-num">erapor-sd.vercel.app</code>).</li>
                    <li>Tambahkan domain Vercel tersebut ke <em>Firebase Console → Authentication → Settings → Authorized domains</em> agar login Google berjalan lancar.</li>
                  </ol>
                </div>
                <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Globe className="w-4 h-4 text-emerald-600" />
                    Opsi B: Deploy ke Netlify ({PRODUCTION_APP_HOST})
                  </div>
                  <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-600">
                    <li>Masuk ke <strong>app.netlify.com</strong> → <em>Import from Git</em>.</li>
                    <li>Build Command (<code className="font-mono-num">npm run build</code>) & Publish Directory (<code className="font-mono-num">dist</code>) otomatis terbaca dari <code className="font-mono-num">netlify.toml</code>.</li>
                    <li>Klik <strong>Deploy site</strong> ke <strong>{PRODUCTION_APP_HOST}</strong> — koneksi Cloud Firestore & struktur mapel langsung aktif tanpa setting ulang.</li>
                    <li>Pastikan <code className="font-mono-num">{PRODUCTION_APP_HOST}</code> tercantum di <em>Authorized domains</em> Firebase Authentication jika memakai login Google.</li>
                    <li>Bagikan tautan URL kepada seluruh guru untuk input nilai serentak.</li>
                  </ol>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
          >
            Tutup Panduan
          </button>
        </div>
      </div>
    </div>
  );
}
