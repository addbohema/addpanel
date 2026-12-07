import React, { useState } from 'react';
import {
  HelpCircle,
  Info,
  LifeBuoy,
  MessageSquarePlus,
  Lightbulb,
  History,
  Shield,
  FileText,
  Send,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Upload,
  User,
  Building2,
  Trash2,
  ArrowRight,
  Database,
  Check,
} from 'lucide-react';
import {
  OFFICIAL_APP_DESCRIPTION,
  INITIAL_CHANGELOG,
  getStoredHelpTickets,
  saveStoredHelpTickets,
  type HelpTicketItem,
  type HelpTicketModule,
  type HelpTicketPriority,
  type HelpTicketStatus,
  type FeatureIdeaStatus,
} from '../services/helpCenterService';
import {
  AddBrandLogo,
  ConfirmDialog,
  EmptyState,
  LoadingState,
  PageHeader,
  PageTabs,
  StatusBadge,
  type PageTabItem,
} from './ui';

type HelpTab =
  | 'about'
  | 'support'
  | 'report_issue'
  | 'suggest_feature'
  | 'my_tickets'
  | 'changelog'
  | 'admin_panel';

interface HelpCenterViewProps {
  userUid: string;
  userEmail: string;
  userName?: string;
  isAdmin: boolean;
  canManageTeam?: boolean;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

export function HelpCenterView({
  userUid,
  userEmail,
  userName = 'Użytkownik ADD',
  isAdmin,
  canManageTeam = false,
  onToast,
}: HelpCenterViewProps) {
  const effectiveIsAdmin = isAdmin || canManageTeam;
  const [activeTab, setActiveTab] = useState<HelpTab>('about');

  const [tickets, setTickets] = useState<HelpTicketItem[]>(() => getStoredHelpTickets());

  // Form state for reporting issue
  const [issueModule, setIssueModule] = useState<HelpTicketModule>('flota');
  const [issueTitle, setIssueTitle] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [issuePriority, setIssuePriority] = useState<HelpTicketPriority>('średni');
  const [issueAttachment, setIssueAttachment] = useState<string | null>(null);
  const [submittingIssue, setSubmittingIssue] = useState('');

  // Form state for suggesting feature
  const [featureModule, setFeatureModule] = useState<HelpTicketModule>('faktury');
  const [featureTitle, setFeatureTitle] = useState('');
  const [featureDescription, setFeatureDescription] = useState('');
  const [featureJustification, setFeatureJustification] = useState('');
  const [featurePriority, setFeaturePriority] = useState<HelpTicketPriority>('średni');
  const [submittingFeature, setSubmittingFeature] = useState(false);

  // Admin response modal / state
  const [selectedAdminTicket, setSelectedAdminTicket] = useState<HelpTicketItem | null>(null);
  const [adminResponseText, setAdminResponseText] = useState('');
  const [adminNextStatus, setAdminNextStatus] = useState<string>('');

  const visibleTabs: PageTabItem<HelpTab>[] = [
    { id: 'about', label: 'O aplikacji', icon: Info },
    { id: 'support', label: 'Wsparcie techniczne', icon: LifeBuoy },
    { id: 'report_issue', label: 'Zgłoś problem', icon: MessageSquarePlus },
    { id: 'suggest_feature', label: 'Zaproponuj funkcję', icon: Lightbulb },
    { id: 'my_tickets', label: 'Moje zgłoszenia', icon: HelpCircle, count: tickets.filter(t => t.ownerUid === userUid).length },
    { id: 'changelog', label: 'Co nowego', icon: History, count: INITIAL_CHANGELOG.length },
    ...(effectiveIsAdmin
      ? [{ id: 'admin_panel' as HelpTab, label: 'Panel administratora', icon: Shield, count: tickets.length }]
      : []),
  ];

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onToast?.('Plik jest za duży (maks. 2 MB).', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setIssueAttachment(reader.result as string);
      onToast?.('Załącznik został dodany.', 'info');
    };
    reader.readAsDataURL(file);
  };

  const handleCreateIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueTitle.trim() || !issueDescription.trim()) {
      onToast?.('Uzupełnij tytuł i opis zgłoszenia.', 'error');
      return;
    }
    setSubmittingIssue('true');
    try {
      const newItem: HelpTicketItem = {
        id: `ticket-${Date.now()}`,
        ownerUid: userUid,
        userEmail,
        userName,
        type: 'issue',
        module: issueModule,
        title: issueTitle.trim(),
        description: issueDescription.trim(),
        priority: issuePriority,
        status: 'nowe',
        attachmentDataUrl: issueAttachment || undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const updated = [newItem, ...tickets];
      setTickets(updated);
      saveStoredHelpTickets(updated);
      setIssueTitle('');
      setIssueDescription('');
      setIssueAttachment(null);
      onToast?.('Zgłoszenie problemu zostało wysłane do administratora.', 'info');
      setActiveTab('my_tickets');
    } catch {
      onToast?.('Nie udało się wysłać zgłoszenia.', 'error');
    } finally {
      setSubmittingIssue('');
    }
  };

  const handleCreateFeature = (e: React.FormEvent) => {
    e.preventDefault();
    if (!featureTitle.trim() || !featureDescription.trim() || !featureJustification.trim()) {
      onToast?.('Uzupełnij wszystkie wymagane pola propozycji.', 'error');
      return;
    }
    setSubmittingFeature(true);
    try {
      const newItem: HelpTicketItem = {
        id: `ticket-${Date.now()}`,
        ownerUid: userUid,
        userEmail,
        userName,
        type: 'feature',
        module: featureModule,
        title: featureTitle.trim(),
        description: featureDescription.trim(),
        businessJustification: featureJustification.trim(),
        priority: featurePriority,
        status: 'nowe',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const updated = [newItem, ...tickets];
      setTickets(updated);
      saveStoredHelpTickets(updated);
      setFeatureTitle('');
      setFeatureDescription('');
      setFeatureJustification('');
      onToast?.('Propozycja funkcji została zarejestrowana w systemie.', 'info');
      setActiveTab('my_tickets');
    } catch {
      onToast?.('Nie udało się zapisać propozycji.', 'error');
    } finally {
      setSubmittingFeature(false);
    }
  };

  const handleAdminUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAdminTicket) return;
    const updated = tickets.map((t) => {
      if (t.id === selectedAdminTicket.id) {
        return {
          ...t,
          status: (adminNextStatus || t.status) as any,
          adminResponse: adminResponseText.trim() || t.adminResponse,
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });
    setTickets(updated);
    saveStoredHelpTickets(updated);
    setSelectedAdminTicket(null);
    setAdminResponseText('');
    onToast?.('Zgłoszenie zostało zaktualizowane.', 'info');
  };

  const toggleBacklog = (ticketId: string) => {
    const updated = tickets.map((t) => {
      if (t.id === ticketId) {
        const nextBacklog = !t.inBacklog;
        return {
          ...t,
          inBacklog: nextBacklog,
          status: nextBacklog ? ('zaakceptowane' as any) : t.status,
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });
    setTickets(updated);
    saveStoredHelpTickets(updated);
    onToast?.('Zaktualizowano status w banku rozwoju.', 'info');
  };

  const myTickets = tickets.filter((t) => t.ownerUid === userUid);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        title="Centrum pomocy i rozwoju"
        description="Oficjalna baza wiedzy, zgłaszanie problemów, propozycje funkcji oraz zarządzanie systemem ADD Panel."
        actions={
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono text-[#525866] bg-[#F1F2F4] px-2.5 py-1 rounded-md border border-[#E4E5E7]">
              v2.4.0 ADD Enterprise
            </span>
          </div>
        }
      />

      <PageTabs<HelpTab>
        tabs={visibleTabs}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id)}
        ariaLabel="Centrum pomocy i rozwoju"
      />

      {/* 1. O APLIKACJI */}
      {activeTab === 'about' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-8 space-y-6 shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-[#E4E5E7]">
              <div className="flex items-center gap-4">
                <div className="p-3 bg-white rounded-lg border border-[#E4E5E7] flex items-center justify-center shadow-xs">
                  <AddBrandLogo variant="standalone" sizeClassName="h-8" />
                </div>
                <div>
                  <h1 className="font-display text-2xl font-bold text-[#1D1E20]">ADD Panel</h1>
                  <p className="text-sm font-medium text-[#4B5563]">Zintegrowana platforma zarządzania operacyjnego przedsiębiorstwem</p>
                </div>
              </div>
              <div className="flex flex-col items-start md:items-end gap-1 text-xs text-[#525866]">
                <div>Wersja systemowa: <span className="font-mono font-semibold text-[#1D1E20]">v2.4.0 (Build 2026.12)</span></div>
                <div>Architektura: <span className="font-mono font-semibold text-[#1D1E20]">ADD Corporate Minimal</span></div>
                <div>Zgodność: <span className="font-mono font-semibold text-[#047857]">Subiekt ERP & Google Workspace</span></div>
              </div>
            </div>

            <div className="prose prose-sm max-w-none text-[#374151] space-y-4 leading-relaxed whitespace-pre-line">
              {OFFICIAL_APP_DESCRIPTION}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#E4E5E7]">
              <div className="p-4 rounded-lg bg-[#FAFAFB] border border-[#E4E5E7] space-y-1">
                <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-[#E22322]" /> Baza Danych
                </div>
                <div className="text-sm font-bold text-[#1D1E20]">Firestore Enterprise</div>
                <p className="text-[11px] text-[#525866]">Szyfrowane przechowywanie danych i izolacja finansowa.</p>
              </div>
              <div className="p-4 rounded-lg bg-[#FAFAFB] border border-[#E4E5E7] space-y-1">
                <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-[#E22322]" /> Bezpieczeństwo i RODO
                </div>
                <div className="text-sm font-bold text-[#1D1E20]">RBAC & Autoryzacja</div>
                <p className="text-[11px] text-[#525866]">Kontrola uprawnień ról i minimalizacja danych osobowych.</p>
              </div>
              <div className="p-4 rounded-lg bg-[#FAFAFB] border border-[#E4E5E7] space-y-1">
                <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#E22322]" /> Integracja ERP
                </div>
                <div className="text-sm font-bold text-[#1D1E20]">Subiekt GT / nexo</div>
                <p className="text-[11px] text-[#525866]">Synchronizacja zamówień, kontrahentów i umów.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. WSPARCIE TECHNICZNE */}
      {activeTab === 'support' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-6">
            <h2 className="font-display text-lg font-bold text-[#1D1E20] flex items-center gap-2">
              <LifeBuoy className="w-5 h-5 text-[#E22322]" />
              Wsparcie techniczne i kontakt z administratorem
            </h2>
            <p className="text-sm text-[#4B5563] leading-relaxed">
              W przypadku problemów z działaniem platformy, uprawnieniami lub synchronizacją z Subiektem, skontaktuj się z administratorem systemowym lub skorzystaj z modułu zgłaszania problemów.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-lg border border-[#E4E5E7] bg-[#FAFAFB] space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">Administrator Systemu</div>
                <div className="text-sm font-semibold text-[#1D1E20] flex items-center gap-2">
                  <User className="w-4 h-4 text-[#E22322]" /> Dział Wdrożeń i IT ADD
                </div>
                <div className="text-xs text-[#374151]">
                  Główny e-mail kontaktowy:{' '}
                  <a href="mailto:add.bohema@gmail.com" className="font-mono font-semibold text-[#E22322] hover:underline">
                    add.bohema@gmail.com
                  </a>
                </div>
                <div className="text-xs text-[#525866]">
                  Godziny wsparcia: Poniedziałek – Piątek, 8:00 – 16:00
                </div>
              </div>

              <div className="p-5 rounded-lg border border-[#E4E5E7] bg-[#FAFAFB] space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">Szybka pomoc</div>
                <ul className="text-xs text-[#374151] space-y-2 list-disc list-inside">
                  <li>Użyj zakładki <span className="font-semibold text-[#1D1E20]">„Zgłoś problem”</span>, aby wysłać zgłoszenie techniczne.</li>
                  <li>Wszystkie zgłoszenia są rejestrowane w historii i monitorowane przez administratora.</li>
                  <li>Przed zgłoszeniem upewnij się, że posiadasz aktualną sesję Google Workspace.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. ZGŁOŚ PROBLEM */}
      {activeTab === 'report_issue' && (
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 max-w-3xl mx-auto space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1D1E20] flex items-center gap-2">
              <MessageSquarePlus className="w-5 h-5 text-[#E22322]" />
              Zgłoś problem lub awarię w systemie
            </h2>
            <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
              Opisz napotkany błąd lub problem operacyjny. Zgłoszenie trafi bezpośrednio do administratora systemu.
            </p>
          </div>

          <div className="p-4 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              Ostrzeżenie o poufności danych (RODO):
            </p>
            <p>
              Nie umieszczaj w opisach ani w załącznikach haseł dostępowych, numerów kart płatniczych, numerów PESEL ani innych poufnych danych osobowych niepotrzebnych do diagnozy błędu.
            </p>
          </div>

          <form onSubmit={handleCreateIssue} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Moduł systemowy</label>
                <select
                  value={issueModule}
                  onChange={(e) => setIssueModule(e.target.value as HelpTicketModule)}
                  className="w-h h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                >
                  <option value="flota">Flota pojazdów</option>
                  <option value="hikvision">Zamówienia Hikvision</option>
                  <option value="umowy">Umowy i Gwarancje</option>
                  <option value="support">Wsparcie techniczne</option>
                  <option value="faktury">Dokumenty okresowe</option>
                  <option value="paczki">Paczki zagraniczne</option>
                  <option value="ogolne">Ogólne / Interfejs</option>
                  <option value="inne">Inne</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Priorytet</label>
                <select
                  value={issuePriority}
                  onChange={(e) => setIssuePriority(e.target.value as HelpTicketPriority)}
                  className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                >
                  <option value="niski">Niski</option>
                  <option value="średni">Średni</option>
                  <option value="wysoki">Wysoki</option>
                  <option value="krytyczny">Krytyczny (Blokujący pracę)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Tytuł zgłoszenia *</label>
              <input
                type="text"
                required
                placeholder="np. Błąd podczas zapisywania przeglądu pojazdu"
                value={issueTitle}
                onChange={(e) => setIssueTitle(e.target.value)}
                className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Opis problemu i kroki do odtworzenia *</label>
              <textarea
                required
                rows={4}
                placeholder="Szczegółowo opisz co się stało, jakich danych użyto oraz jaki komunikat błędu się pojawił..."
                value={issueDescription}
                onChange={(e) => setIssueDescription(e.target.value)}
                className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Opcjonalny zrzut ekranu (maks. 2 MB)</label>
              <div className="flex items-center gap-3">
                <label className="h-9 px-3.5 rounded-md bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] font-medium text-xs inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4 text-[#525866]" />
                  Wybierz plik zrzutu
                  <input type="file" accept="image/*" onChange={handleFileUpload} className="hidden" />
                </label>
                {issueAttachment && (
                  <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Załącznik gotowy
                  </span>
                )}
              </div>
            </div>

            <div className="pt-4 flex justify-end gap-2">
              <button
                type="submit"
                disabled={Boolean(submittingIssue)}
                className="h-9 px-4 rounded-md bg-[#E22322] hover:bg-[#C91E1D] text-white font-medium text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {submittingIssue ? 'Wysyłanie...' : 'Wyślij zgłoszenie'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. ZAPROPONUJ FUNKCJĘ */}
      {activeTab === 'suggest_feature' && (
        <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 max-w-3xl mx-auto space-y-6">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1D1E20] flex items-center gap-2">
              <Lightbulb className="w-5 h-5 text-[#E22322]" />
              Zaproponuj nową funkcję lub usprawnienie
            </h2>
            <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">
              Masz pomysł na ulepszenie ADD Panel? Opisz proponowaną funkcję oraz jej uzasadnienie biznesowe. Najlepsze pomysły trafiają do banku rozwoju.
            </p>
          </div>

          <form onSubmit={handleCreateFeature} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Moduł systemowy</label>
                <select
                  value={featureModule}
                  onChange={(e) => setFeatureModule(e.target.value as HelpTicketModule)}
                  className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                >
                  <option value="flota">Flota pojazdów</option>
                  <option value="hikvision">Zamówienia Hikvision</option>
                  <option value="umowy">Umowy i Gwarancje</option>
                  <option value="support">Wsparcie techniczne</option>
                  <option value="faktury">Dokumenty okresowe</option>
                  <option value="paczki">Paczki zagraniczne</option>
                  <option value="ogolne">Ogólne / Interfejs</option>
                  <option value="inne">Inne</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Priorytet / Pilność</label>
                <select
                  value={featurePriority}
                  onChange={(e) => setFeaturePriority(e.target.value as HelpTicketPriority)}
                  className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
                >
                  <option value="niski">Niski</option>
                  <option value="średni">Średni</option>
                  <option value="wysoki">Wysoki</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Tytuł propozycji *</label>
              <input
                type="text"
                required
                placeholder="np. Automatyczne generowanie raportu miesięcznego km floty"
                value={featureTitle}
                onChange={(e) => setFeatureTitle(e.target.value)}
                className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Opis funkcjonalności *</label>
              <textarea
                required
                rows={3}
                placeholder="Opisz jak funkcja powinna działać z punktu widzenia użytkownika..."
                value={featureDescription}
                onChange={(e) => setFeatureDescription(e.target.value)}
                className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#1D1E20] mb-1">Uzasadnienie biznesowe (korzyści dla firmy) *</label>
              <textarea
                required
                rows={3}
                placeholder="Dlaczego warto to wdrożyć? Ile czasu lub kosztów to zaoszczędzi?"
                value={featureJustification}
                onChange={(e) => setFeatureJustification(e.target.value)}
                className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322]"
              />
            </div>

            <div className="pt-4 flex justify-end gap-2">
              <button
                type="submit"
                disabled={submittingFeature}
                className="h-9 px-4 rounded-md bg-[#E22322] hover:bg-[#C91E1D] text-white font-medium text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {submittingFeature ? 'Zapisywanie...' : 'Wyślij propozycję'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 5. MOJE ZGŁOSZENIA */}
      {activeTab === 'my_tickets' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#1D1E20]">Moje zgłoszenia i propozycje ({myTickets.length})</h2>
          </div>

          {myTickets.length === 0 ? (
            <EmptyState
              icon={HelpCircle}
              title="Brak własnych zgłoszeń"
              description="Nie dodałeś jeszcze żadnych zgłoszeń ani propozycji funkcji. Skorzystaj z powyższych zakładek, aby utworzyć pierwsze zgłoszenie."
            />
          ) : (
            <div className="space-y-3">
              {myTickets.map((t) => (
                <div key={t.id} className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-3 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${t.type === 'issue' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
                        {t.type === 'issue' ? 'Problem' : 'Funkcja'}
                      </span>
                      <span className="text-xs font-mono font-semibold text-[#525866] bg-[#FAFAFB] px-2 py-0.5 rounded border border-[#E4E5E7]">
                        Moduł: {t.module}
                      </span>
                      <StatusBadge
                        label={t.status}
                        tone={t.status === 'rozwiązane' || t.status === 'zaakceptowane' ? 'success' : t.status === 'w_toku' || t.status === 'analiza' ? 'info' : 'warning'}
                      />
                    </div>
                    <div className="text-xs text-[#525866]">
                      Utworzono: {new Date(t.createdAt).toLocaleDateString('pl-PL')}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-[#1D1E20]">{t.title}</h3>
                    <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">{t.description}</p>
                    {t.businessJustification && (
                      <div className="mt-2 text-xs text-[#374151] bg-[#FAFAFB] p-2.5 rounded border border-[#E4E5E7]">
                        <span className="font-semibold text-[#1D1E20]">Uzasadnienie biznesowe:</span> {t.businessJustification}
                      </div>
                    )}
                  </div>

                  {t.adminResponse && (
                    <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                      <div className="font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" /> Odpowiedź administratora:
                      </div>
                      <p>{t.adminResponse}</p>
                    </div>
                  )}

                  {t.attachmentDataUrl && (
                    <div className="pt-2">
                      <a
                        href={t.attachmentDataUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-[#E22322] font-medium hover:underline"
                      >
                        <FileText className="w-3.5 h-3.5" /> Zobacz załącznik / zrzut ekranu
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. CO NOWEGO */}
      {activeTab === 'changelog' && (
        <div className="space-y-6 max-w-4xl mx-auto">
          <div className="bg-white border border-[#E4E5E7] rounded-lg p-6 space-y-6">
            <h2 className="font-display text-lg font-bold text-[#1D1E20] flex items-center gap-2">
              <History className="w-5 h-5 text-[#E22322]" />
              Co nowego w ADD Panel — Historia wersji
            </h2>
            <p className="text-sm text-[#4B5563]">
              Śledź najnowsze aktualizacje, usprawnienia modułowe oraz nowe funkcje wprowadzane w kolejnych etapach rozwoju platformy.
            </p>

            <div className="space-y-6 pt-4 border-t border-[#E4E5E7]">
              {INITIAL_CHANGELOG.map((item, idx) => (
                <div key={idx} className="p-5 rounded-lg border border-[#E4E5E7] bg-[#FAFAFB] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-white bg-[#E22322] px-2 py-0.5 rounded">
                        {item.version}
                      </span>
                      <h3 className="text-sm font-bold text-[#1D1E20]">{item.title}</h3>
                    </div>
                    <span className="text-xs text-[#525866] font-mono">{item.date}</span>
                  </div>
                  <p className="text-xs text-[#4B5563] leading-relaxed">{item.description}</p>
                  <ul className="space-y-1 pt-2 border-t border-[#E4E5E7]">
                    {item.highlights.map((h, i) => (
                      <li key={i} className="text-xs text-[#374151] flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#E22322]" />
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 7. PANEL ADMINISTRATORA */}
      {activeTab === 'admin_panel' && effectiveIsAdmin && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#1D1E20]">Panel administratora — Rejestr zgłoszeń i bank rozwoju</h2>
              <p className="text-xs text-[#4B5563] mt-0.5">Zarządzaj zgłoszeniami użytkowników, zmieniaj statusy, odpowiadaj oraz przenieś zaakceptowane pomysły do banku rozwoju.</p>
            </div>
            <div className="text-xs font-mono text-[#525866] bg-white px-3 py-1.5 rounded border border-[#E4E5E7]">
              Wszystkie zgłoszenia: {tickets.length} | Backlog: {tickets.filter(t => t.inBacklog).length}
            </div>
          </div>

          <div className="space-y-3">
            {tickets.map((t) => (
              <div key={t.id} className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-3 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${t.type === 'issue' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
                      {t.type === 'issue' ? 'Problem' : 'Funkcja'}
                    </span>
                    <span className="text-xs font-semibold text-[#1D1E20]">{t.userName}</span>
                    <span className="text-xs text-[#525866]">({t.userEmail})</span>
                    <StatusBadge label={t.status} tone="info" />
                    {t.inBacklog && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                        W banku rozwoju (Backlog)
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {t.type === 'feature' && (
                      <button
                        type="button"
                        onClick={() => toggleBacklog(t.id)}
                        className={`h-8 px-3 rounded text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${t.inBacklog ? 'bg-purple-50 border-purple-300 text-purple-800' : 'bg-white border-[#D4D6DA] text-[#1D1E20]'}`}
                      >
                        <Lightbulb className="w-3.5 h-3.5 text-purple-600" />
                        {t.inBacklog ? 'Usuń z banku rozwoju' : 'Przenieś do banku rozwoju'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAdminTicket(t);
                        setAdminResponseText(t.adminResponse || '');
                        setAdminNextStatus(t.status);
                      }}
                      className="h-8 px-3 rounded bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] text-xs font-medium cursor-pointer"
                    >
                      Odpowiedz / Status
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold text-[#1D1E20]">{t.title}</h3>
                  <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">{t.description}</p>
                  {t.businessJustification && (
                    <div className="mt-2 text-xs text-[#374151] bg-[#FAFAFB] p-2.5 rounded border border-[#E4E5E7]">
                      <span className="font-semibold text-[#1D1E20]">Uzasadnienie biznesowe:</span> {t.businessJustification}
                    </div>
                  )}
                </div>

                {t.adminResponse && (
                  <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <span className="font-semibold">Odpowiedź administratora:</span> {t.adminResponse}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin Response Modal */}
      {selectedAdminTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-lg border border-[#E4E5E7] p-6 max-w-lg w-full space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#1D1E20]">
              Zarządzaj zgłoszeniem #{selectedAdminTicket.id}
            </h3>
            <p className="text-xs text-[#4B5563]">{selectedAdminTicket.title}</p>

            <form onSubmit={handleAdminUpdate} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Nowy status</label>
                <select
                  value={adminNextStatus}
                  onChange={(e) => setAdminNextStatus(e.target.value)}
                  className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                >
                  <option value="nowe">Nowe</option>
                  <option value="w_toku">W toku / Analiza</option>
                  <option value="zaakceptowane">Zaakceptowane</option>
                  <option value="rozwiązane">Rozwiązane</option>
                  <option value="zamknięte">Zamknięte</option>
                  <option value="odrzucone">Odrzucone</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Odpowiedź administratora</label>
                <textarea
                  rows={4}
                  placeholder="Wpisz treść odpowiedzi lub wyjaśnienie dla użytkownika..."
                  value={adminResponseText}
                  onChange={(e) => setAdminResponseText(e.target.value)}
                  className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedAdminTicket(null)}
                  className="h-9 px-3 rounded border border-[#D4D6DA] text-[#1D1E20] text-xs font-medium hover:bg-[#F6F6F7]"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[#E22322] hover:bg-[#C91E1D] text-white text-xs font-medium"
                >
                  Zapisz zmiany
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
