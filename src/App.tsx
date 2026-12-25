import { useEffect, useState } from 'react';
import SpikePage from './pages/SpikePage';
import { getDefaultApiConfig, pingApi } from './api/client';
import type { PingStatus, ThemePreference } from './types/cup';

type Tab = 'kalender' | 'statistik' | 'atur';

const THEME_STORAGE_KEY = 'cj_theme_preference';

const HARI_ID = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];
const BULAN_PENDEK_ID = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const BULAN_PANJANG_ID = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER'
];

function formatJournalDayHeader(date: Date): string {
  const dayName = HARI_ID[date.getDay()];
  const day = String(date.getDate()).padStart(2, '0');
  const month = BULAN_PENDEK_ID[date.getMonth()];
  const year = date.getFullYear();
  return `${dayName} ${day} ${month} ${year}`;
}

function applyThemePreference(pref: ThemePreference) {
  const root = document.documentElement;
  if (pref === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', pref);
  }
}

export default function App() {
  const [hash, setHash] = useState<string>(() => window.location.hash);
  const [activeTab, setActiveTab] = useState<Tab>('kalender');
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  });

  // Background prefetch ping to warm up Apps Script
  const [serverStatus, setServerStatus] = useState<'warming' | 'ready' | 'offline'>('warming');
  const [pingInfo, setPingInfo] = useState<PingStatus | null>(null);
  const [pingError, setPingError] = useState<string>('');
  const [placeholderNotice, setPlaceholderNotice] = useState<string>('');

  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    applyThemePreference(themePref);
    localStorage.setItem(THEME_STORAGE_KEY, themePref);
  }, [themePref]);

  useEffect(() => {
    if (hash.startsWith('#/spike')) return;
    const cfg = getDefaultApiConfig();
    if (!cfg.apiUrl) {
      setServerStatus('offline');
      setPingError('VITE_API_URL belum disetel.');
      return;
    }

    let cancelled = false;
    pingApi(cfg).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setServerStatus('ready');
        setPingInfo(res.data);
        setPingError('');
      } else {
        setServerStatus('offline');
        setPingError(res.error || 'Gagal terhubung ke Apps Script.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [hash]);

  if (hash.startsWith('#/spike')) {
    return <SpikePage />;
  }

  const today = new Date();
  const monthLabel = `${BULAN_PANJANG_ID[today.getMonth()]} ${today.getFullYear()}`;
  const dayJournalLabel = formatJournalDayHeader(today);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col pb-[calc(64px+env(safe-area-inset-bottom))]">
      {/* Offline / Error Banner */}
      {serverStatus === 'offline' && pingError && (
        <div className="border-b border-ink px-4 py-2 text-xs font-medium">
          ! {pingError}
        </div>
      )}

      <main className="flex-1 px-4 pt-5 pb-6">
        {activeTab === 'kalender' && (
          <div className="space-y-5">
            {/* Journal Month Header with Double Underline */}
            <header className="space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Bulan sebelumnya"
                  onClick={() => setPlaceholderNotice('Navigasi bulan hadir di Tahap 3.')}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-ink text-sm font-semibold"
                >
                  &larr;
                </button>
                <h1 className="font-display text-[32px] leading-none text-center border-b-[3px] border-double border-ink pb-1">
                  {monthLabel}
                </h1>
                <button
                  type="button"
                  aria-label="Bulan berikutnya"
                  onClick={() => setPlaceholderNotice('Navigasi bulan hadir di Tahap 3.')}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center border border-ink text-sm font-semibold"
                >
                  &rarr;
                </button>
              </div>
            </header>

            {/* Calendar Frame Skeleton (Tahap 3) */}
            <section className="border-[1.5px] border-ink p-4">
              <div className="label-kecil mb-2">Kalender Stiker (Tahap 3)</div>
              <div className="hatch-loading h-28 border border-hair flex items-center justify-center px-3 text-center text-xs text-[var(--fg-muted)]">
                Grid kalender Senin–Minggu akan tampil di Tahap 3.
              </div>
            </section>

            {/* Journal Day Header */}
            <section className="space-y-3">
              <div className="flex items-baseline justify-between border-b-[1.5px] border-ink pb-2">
                <h2 className="font-display text-[18px] leading-none">{dayJournalLabel}</h2>
                <span className="font-display text-[18px] leading-none">TOTAL 0 MG</span>
              </div>

              <div className="border-b border-hair py-6 text-center text-xs text-[var(--fg-muted)]">
                Belum ada catatan seduh hari ini.
              </div>
            </section>

            {placeholderNotice && (
              <div className="border border-ink p-2.5 text-xs">
                ! {placeholderNotice}
              </div>
            )}

            {/* Primary Block Action */}
            <button
              type="button"
              onClick={() => setPlaceholderNotice('Form Tambah Cangkir hadir di Tahap 2.')}
              className="min-h-[48px] w-full bg-[var(--fg-ink)] text-[var(--bg-paper)] font-display text-sm tracking-wider"
            >
              + TAMBAH CANGKIR
            </button>
          </div>
        )}

        {activeTab === 'statistik' && (
          <div className="space-y-4">
            <header className="border-b-[1.5px] border-ink pb-2">
              <h1 className="font-display text-[24px] leading-none">STATISTIK</h1>
            </header>
            <div className="border-[1.5px] border-ink p-4 text-xs text-[var(--fg-muted)]">
              Halaman Statistik masih berupa kerangka placeholder di Phase 1.
            </div>
          </div>
        )}

        {activeTab === 'atur' && (
          <div className="space-y-5">
            <header className="border-b-[1.5px] border-ink pb-2">
              <h1 className="font-display text-[24px] leading-none">PENGATURAN</h1>
            </header>

            <section className="border-[1.5px] border-ink p-4 space-y-3">
              <div className="label-kecil">Tema Tampilan</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'system', label: 'Sistem' },
                    { id: 'light', label: 'Susu' },
                    { id: 'dark', label: 'Hitam' }
                  ] as const
                ).map((opt) => {
                  const active = themePref === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setThemePref(opt.id)}
                      className={`min-h-[44px] border text-xs font-semibold uppercase tracking-wider ${
                        active
                          ? 'border-ink bg-[var(--fg-ink)] text-[var(--bg-paper)]'
                          : 'border-hair'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="border-[1.5px] border-ink p-4 space-y-2 text-xs">
              <div className="label-kecil">Status Backend (Prefetch)</div>
              <div>
                Koneksi:{' '}
                <strong>
                  {serverStatus === 'warming'
                    ? 'Menghangatkan...'
                    : serverStatus === 'ready'
                      ? 'Terhubung'
                      : 'Tidak terhubung'}
                </strong>
              </div>
              {pingInfo && (
                <div className="text-[var(--fg-muted)]">
                  Sheet: {pingInfo.sheetReady ? 'Siap' : 'Belum setup'} · Folder:{' '}
                  {pingInfo.folderReady ? 'Siap' : 'Belum setup'}
                </div>
              )}
            </section>

            <section className="border-[1.5px] border-ink p-4 space-y-2">
              <div className="label-kecil">Diagnostik Uji Kelayakan</div>
              <a
                href="#/spike"
                className="min-h-[44px] flex items-center justify-center border border-ink text-xs font-semibold uppercase tracking-wider"
              >
                Buka Halaman Uji (/ #/spike)
              </a>
            </section>
          </div>
        )}
      </main>

      {/* Flat Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi utama"
        className="fixed bottom-0 left-0 right-0 z-20 mx-auto max-w-md border-t-[1.5px] border-ink bg-[var(--bg-paper)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3">
          {(
            [
              { id: 'kalender', label: 'KALENDER' },
              { id: 'statistik', label: 'STATISTIK' },
              { id: 'atur', label: 'ATUR' }
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setPlaceholderNotice('');
                }}
                className="min-h-[48px] flex items-center justify-center px-2 text-[11px] font-semibold uppercase tracking-[0.08em]"
              >
                <span className={active ? 'border-b-2 border-ink pb-0.5' : 'text-[var(--fg-muted)]'}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
