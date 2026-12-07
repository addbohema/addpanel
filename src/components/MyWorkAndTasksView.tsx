import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ClipboardCheck,
  Plus,
  Search,
  User,
  Users,
  Calendar,
  AlertTriangle,
  MessageSquare,
  FileText,
  Car,
  Package,
  Building2,
  Check,
  X,
  Trash2,
  ArrowRight,
  Shield,
} from 'lucide-react';
import {
  getStoredTasks,
  saveStoredTasks,
  isTaskOverdue,
  isTaskDueToday,
  type TaskRecord,
  type TaskPriority,
  type TaskStatus,
  type TaskSourceModule,
} from '../services/tasksService';
import {
  ConfirmDialog,
  EmptyState,
  LoadingState,
  PageHeader,
  PageTabs,
  StatusBadge,
  type PageTabItem,
} from './ui';

type TasksTab = 'my_work' | 'tasks_list' | 'manager_view';
type MyWorkFilter = 'all_mine' | 'delegated_by_me' | 'upcoming' | 'overdue' | 'duties';

interface MyWorkAndTasksViewProps {
  userUid: string;
  userEmail: string;
  userName?: string;
  isAdmin: boolean;
  canManageTeamTasks?: boolean;
  canDelegateTasks?: boolean;
  teamMembers?: { email: string; displayName: string }[];
  onNavigateModule?: (tab: string) => void;
  onToast?: (text: string, tone?: 'info' | 'error') => void;
}

export function MyWorkAndTasksView({
  userUid,
  userEmail,
  userName = 'Pracownik ADD',
  isAdmin,
  canManageTeamTasks = false,
  canDelegateTasks = true,
  teamMembers = [],
  onNavigateModule,
  onToast,
}: MyWorkAndTasksViewProps) {
  const effectiveIsManager = isAdmin || canManageTeamTasks;
  const [activeTab, setActiveTab] = useState<TasksTab>('my_work');

  const [tasks, setTasks] = useState<TaskRecord[]>(() => getStoredTasks());

  // My Work sub-filter
  const [myWorkFilter, setMyWorkFilter] = useState<MyWorkFilter>('all_mine');

  // Task list filters & search
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);

  // Form fields
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formResponsible, setFormResponsible] = useState(userEmail);
  const [formDueDate, setFormDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formPriority, setFormPriority] = useState<TaskPriority>('średni');
  const [formStatus, setFormStatus] = useState<TaskStatus>('nowe');
  const [formSourceModule, setFormSourceModule] = useState<TaskSourceModule>('ogolne');
  const [formSourceLabel, setFormSourceLabel] = useState('');

  // Comment modal state
  const [commentingTaskId, setCommentingTaskId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');

  // Delete target
  const [deleteTarget, setDeleteTarget] = useState<TaskRecord | null>(null);

  const visibleTabs: PageTabItem<TasksTab>[] = [
    { id: 'my_work', label: 'Moja praca', icon: CheckCircle2 },
    { id: 'tasks_list', label: 'Lista zadań', icon: ClipboardCheck, count: tasks.length },
    ...(effectiveIsManager
      ? [{ id: 'manager_view' as TasksTab, label: 'Widok menedżerski', icon: Users }]
      : []),
  ];

  const handleOpenCreateModal = () => {
    setEditingTask(null);
    setFormTitle('');
    setFormDescription('');
    setFormResponsible(userEmail);
    setFormDueDate(new Date().toISOString().slice(0, 10));
    setFormPriority('średni');
    setFormStatus('nowe');
    setFormSourceModule('ogolne');
    setFormSourceLabel('');
    setModalOpen(true);
  };

  const handleOpenEditModal = (task: TaskRecord) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDescription(task.description);
    setFormResponsible(task.responsibleEmail);
    setFormDueDate(task.dueDate);
    setFormPriority(task.priority);
    setFormStatus(task.status);
    setFormSourceModule(task.sourceModule || 'ogolne');
    setFormSourceLabel(task.sourceRecordLabel || '');
    setModalOpen(true);
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      onToast?.('Podaj tytuł zadania.', 'error');
      return;
    }

    const targetMember = teamMembers.find((m) => m.email === formResponsible);
    const responsibleName = targetMember ? targetMember.displayName : formResponsible;

    if (editingTask) {
      const updated = tasks.map((t) => {
        if (t.id === editingTask.id) {
          return {
            ...t,
            title: formTitle.trim(),
            description: formDescription.trim(),
            responsibleEmail: formResponsible,
            responsibleName,
            dueDate: formDueDate,
            priority: formPriority,
            status: formStatus,
            sourceModule: formSourceModule,
            sourceRecordLabel: formSourceLabel.trim() || undefined,
            updatedAt: new Date().toISOString(),
          };
        }
        return t;
      });
      setTasks(updated);
      saveStoredTasks(updated);
      onToast?.('Zaktualizowano zadanie.', 'info');
    } else {
      const newTask: TaskRecord = {
        id: `task-${Date.now()}`,
        ownerUid: userUid,
        creatorEmail: userEmail,
        creatorName: userName,
        responsibleEmail: formResponsible,
        responsibleName,
        title: formTitle.trim(),
        description: formDescription.trim(),
        dueDate: formDueDate,
        priority: formPriority,
        status: formStatus,
        sourceModule: formSourceModule,
        sourceRecordLabel: formSourceLabel.trim() || undefined,
        comments: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const updated = [newTask, ...tasks];
      setTasks(updated);
      saveStoredTasks(updated);
      onToast?.('Utworzono nowe zadanie.', 'info');
    }
    setModalOpen(false);
  };

  const handleStatusChange = (taskId: string, nextStatus: TaskStatus) => {
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        return {
          ...t,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });
    setTasks(updated);
    saveStoredTasks(updated);
    onToast?.(`Zmieniono status zadania na: ${nextStatus}.`, 'info');
  };

  const handleAddComment = (taskId: string) => {
    if (!commentText.trim()) return;
    const updated = tasks.map((t) => {
      if (t.id === taskId) {
        const newComment = {
          id: `comm-${Date.now()}`,
          authorEmail: userEmail,
          authorName: userName,
          text: commentText.trim(),
          createdAt: new Date().toISOString(),
        };
        return {
          ...t,
          comments: [...t.comments, newComment],
          updatedAt: new Date().toISOString(),
        };
      }
      return t;
    });
    setTasks(updated);
    saveStoredTasks(updated);
    setCommentText('');
    setCommentingTaskId(null);
    onToast?.('Dodano komentarz do zadania.', 'info');
  };

  const handleDeleteTask = (task: TaskRecord) => {
    const updated = tasks.filter((t) => t.id !== task.id);
    setTasks(updated);
    saveStoredTasks(updated);
    setDeleteTarget(null);
    onToast?.('Usunięto zadanie.', 'info');
  };

  // KPI Calculations
  const myTasks = useMemo(
    () => tasks.filter((t) => t.responsibleEmail.toLowerCase() === userEmail.toLowerCase()),
    [tasks, userEmail]
  );

  const kpiOpen = myTasks.filter((t) => t.status !== 'zakończone' && t.status !== 'anulowane').length;
  const kpiToday = myTasks.filter((t) => isTaskDueToday(t)).length;
  const kpiOverdue = myTasks.filter((t) => isTaskOverdue(t)).length;
  const kpiCompleted = myTasks.filter((t) => t.status === 'zakończone').length;

  const filteredMyWork = useMemo(() => {
    return myTasks.filter((t) => {
      if (myWorkFilter === 'all_mine') {
        return t.status !== 'zakończone' && t.status !== 'anulowane';
      }
      if (myWorkFilter === 'delegated_by_me') {
        return t.creatorEmail.toLowerCase() === userEmail.toLowerCase() && t.responsibleEmail.toLowerCase() !== userEmail.toLowerCase();
      }
      if (myWorkFilter === 'upcoming') {
        return !isTaskOverdue(t) && !isTaskDueToday(t) && t.status !== 'zakończone' && t.status !== 'anulowane';
      }
      if (myWorkFilter === 'overdue') {
        return isTaskOverdue(t);
      }
      return true;
    });
  }, [myTasks, myWorkFilter, userEmail]);

  const filteredTasksList = useMemo(() => {
    return tasks.filter((t) => {
      const matchSearch =
        t.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
        t.responsibleName.toLowerCase().includes(searchTerm.toLowerCase());
      const matchStatus = statusFilter === 'all' || t.status === statusFilter;
      const matchPriority = priorityFilter === 'all' || t.priority === priorityFilter;
      return matchSearch && matchStatus && matchPriority;
    });
  }, [tasks, searchTerm, statusFilter, priorityFilter]);

  const teamWorkload = useMemo(() => {
    const map: Record<string, { name: string; total: number; overdue: number; completed: number }> = {};
    teamMembers.forEach((m) => {
      map[m.email.toLowerCase()] = { name: m.displayName, total: 0, overdue: 0, completed: 0 };
    });
    // also add current user
    map[userEmail.toLowerCase()] = { name: userName, total: 0, overdue: 0, completed: 0 };

    tasks.forEach((t) => {
      const key = t.responsibleEmail.toLowerCase();
      if (!map[key]) {
        map[key] = { name: t.responsibleName, total: 0, overdue: 0, completed: 0 };
      }
      if (t.status !== 'zakończone' && t.status !== 'anulowane') {
        map[key].total += 1;
        if (isTaskOverdue(t)) map[key].overdue += 1;
      } else if (t.status === 'zakończone') {
        map[key].completed += 1;
      }
    });
    return Object.values(map);
  }, [tasks, teamMembers, userEmail, userName]);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        title="Moja praca i Zadania"
        description="Zarządzaj zadaniami własnymi, delegowanymi i zespołowymi w ramach platformy ADD Panel."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="h-9 px-4 rounded-md bg-[#E22322] hover:bg-[#C91E1D] text-white font-medium text-xs inline-flex items-center gap-2 cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" />
              Nowe zadanie
            </button>
          </div>
        }
      />

      <PageTabs<TasksTab>
        tabs={visibleTabs}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id)}
        ariaLabel="Zadania i Moja praca"
      />

      {/* 1. MOJA PRACA */}
      {activeTab === 'my_work' && (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1 shadow-sm">
              <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#E22322]" /> Otwarte zadania
              </div>
              <div className="text-2xl font-bold font-display text-[#1D1E20]">{kpiOpen}</div>
            </div>
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1 shadow-sm">
              <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-blue-600" /> Na dzisiaj
              </div>
              <div className="text-2xl font-bold font-display text-blue-700">{kpiToday}</div>
            </div>
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1 shadow-sm">
              <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#E22322]" /> Po terminie
              </div>
              <div className="text-2xl font-bold font-display text-[#E22322]">{kpiOverdue}</div>
            </div>
            <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 space-y-1 shadow-sm">
              <div className="text-xs font-medium text-[#4B5563] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#047857]" /> Zakończone
              </div>
              <div className="text-2xl font-bold font-display text-[#047857]">{kpiCompleted}</div>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#E4E5E7]">
            <button
              type="button"
              onClick={() => setMyWorkFilter('all_mine')}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                myWorkFilter === 'all_mine'
                  ? 'bg-[#1D1E20] text-white'
                  : 'bg-white hover:bg-[#FAFAFB] border border-[#D4D6DA] text-[#1D1E20]'
              }`}
            >
              Moje otwarte ({myTasks.filter((t) => t.status !== 'zakończone' && t.status !== 'anulowane').length})
            </button>
            <button
              type="button"
              onClick={() => setMyWorkFilter('delegated_by_me')}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                myWorkFilter === 'delegated_by_me'
                  ? 'bg-[#1D1E20] text-white'
                  : 'bg-white hover:bg-[#FAFAFB] border border-[#D4D6DA] text-[#1D1E20]'
              }`}
            >
              Zlecone przeze mnie
            </button>
            <button
              type="button"
              onClick={() => setMyWorkFilter('upcoming')}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                myWorkFilter === 'upcoming'
                  ? 'bg-[#1D1E20] text-white'
                  : 'bg-white hover:bg-[#FAFAFB] border border-[#D4D6DA] text-[#1D1E20]'
              }`}
            >
              Nadchodzące
            </button>
            <button
              type="button"
              onClick={() => setMyWorkFilter('overdue')}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                myWorkFilter === 'overdue'
                  ? 'bg-[#E22322] text-white'
                  : 'bg-white hover:bg-[#FAFAFB] border border-[#D4D6DA] text-[#1D1E20]'
              }`}
            >
              Po terminie ({kpiOverdue})
            </button>
          </div>

          {/* Tasks List */}
          {filteredMyWork.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="Brak zadań w wybranym widoku"
              description="Wszystkie zadania w tej kategorii zostały ukończone lub nie ma przypisanych pozycji."
            />
          ) : (
            <div className="space-y-3">
              {filteredMyWork.map((t) => {
                const overdue = isTaskOverdue(t);
                const dueToday = isTaskDueToday(t);
                return (
                  <div
                    key={t.id}
                    className={`bg-white border rounded-lg p-5 space-y-3 shadow-sm transition-all ${
                      overdue ? 'border-red-300 bg-red-50/20' : dueToday ? 'border-blue-300 bg-blue-50/10' : 'border-[#E4E5E7]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge
                          label={t.status}
                          tone={
                            t.status === 'zakończone'
                              ? 'success'
                              : t.status === 'w_realizacji'
                                ? 'info'
                                : overdue
                                  ? 'danger'
                                  : 'warning'
                          }
                        />
                        <span className="text-xs font-mono text-[#525866] bg-[#FAFAFB] px-2 py-0.5 rounded border border-[#E4E5E7]">
                          Priorytet: {t.priority}
                        </span>
                        {t.sourceRecordLabel && (
                          <span className="text-xs font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                            Źródło: {t.sourceRecordLabel}
                          </span>
                        )}
                        {overdue && (
                          <span className="text-xs font-bold text-red-700 bg-red-100 px-2 py-0.5 rounded flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> Po terminie
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#525866] font-mono flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#525866]" />
                        Termin: {t.dueDate}
                      </div>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-[#1D1E20]">{t.title}</h3>
                      <p className="text-xs text-[#4B5563] mt-1 leading-relaxed">{t.description}</p>
                    </div>

                    {t.comments.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[#E4E5E7]">
                        {t.comments.map((c) => (
                          <div key={c.id} className="text-[11px] bg-[#FAFAFB] p-2 rounded border border-[#E4E5E7] text-[#374151]">
                            <span className="font-semibold text-[#1D1E20]">{c.authorName}:</span> {c.text}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E4E5E7]">
                      <div className="flex items-center gap-2">
                        <select
                          value={t.status}
                          onChange={(e) => handleStatusChange(t.id, e.target.value as TaskStatus)}
                          className="h-8 px-2 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                        >
                          <option value="nowe">Nowe</option>
                          <option value="w_realizacji">W realizacji</option>
                          <option value="oczekuje">Oczekujące</option>
                          <option value="zakończone">Zakończone</option>
                          <option value="anulowane">Anulowane</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setCommentingTaskId(t.id)}
                          className="h-8 px-3 rounded bg-white hover:bg-[#F6F6F7] border border-[#D4D6DA] text-[#1D1E20] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#525866]" />
                          Komentarz ({t.comments.length})
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(t)}
                          className="h-8 px-2.5 rounded text-xs font-medium text-[#4B5563] hover:text-[#1D1E20] cursor-pointer"
                        >
                          Edytuj
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. LISTA ZADAŃ */}
      {activeTab === 'tasks_list' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex-1 max-w-md">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-[#525866]" />
                <input
                  type="text"
                  placeholder="Szukaj w zadaniach..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
              >
                <option value="all">Wszystkie statusy</option>
                <option value="nowe">Nowe</option>
                <option value="w_realizacji">W realizacji</option>
                <option value="oczekuje">Oczekujące</option>
                <option value="zakończone">Zakończone</option>
                <option value="anulowane">Anulowane</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="h-9 px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
              >
                <option value="all">Wszystkie priorytety</option>
                <option value="niski">Niski</option>
                <option value="średni">Średni</option>
                <option value="wysoki">Wysoki</option>
                <option value="krytyczny">Krytyczny</option>
              </select>
            </div>
          </div>

          {filteredTasksList.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Brak zadań"
              description="Nie znaleziono zadań spełniających kryteria wyszukiwania."
            />
          ) : (
            <div className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden shadow-sm">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFAFB] border-b border-[#E4E5E7] text-[11px] font-bold text-[#4B5563] uppercase tracking-wider">
                    <th className="p-3.5">Zadanie</th>
                    <th className="p-3.5">Odpowiedzialny</th>
                    <th className="p-3.5">Termin</th>
                    <th className="p-3.5">Priorytet</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E5E7] text-xs text-[#374151]">
                  {filteredTasksList.map((t) => {
                    const overdue = isTaskOverdue(t);
                    return (
                      <tr key={t.id} className="hover:bg-[#FAFAFB]">
                        <td className="p-3.5 font-medium text-[#1D1E20]">
                          <div>{t.title}</div>
                          <div className="text-[11px] text-[#525866] truncate max-w-xs">{t.description}</div>
                        </td>
                        <td className="p-3.5">{t.responsibleName}</td>
                        <td className="p-3.5 font-mono">
                          <span className={overdue ? 'text-red-700 font-bold' : ''}>{t.dueDate}</span>
                        </td>
                        <td className="p-3.5 uppercase text-[11px] font-bold">{t.priority}</td>
                        <td className="p-3.5">
                          <StatusBadge label={t.status} tone={t.status === 'zakończone' ? 'success' : 'info'} />
                        </td>
                        <td className="p-3.5 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(t)}
                            className="text-[#1D1E20] font-medium hover:underline cursor-pointer"
                          >
                            Edytuj
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            className="text-red-700 font-medium hover:underline cursor-pointer"
                          >
                            Usuń
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. WIDOK MENEDŻERSKI */}
      {activeTab === 'manager_view' && effectiveIsManager && (
        <div className="space-y-6">
          <div>
            <h2 className="font-display text-base font-bold text-[#1D1E20]">Obciążenie zespołu i zadania menedżerskie</h2>
            <p className="text-xs text-[#4B5563] mt-0.5">Analiza liczby otwartych zadań, zaległości oraz obciążenia pracowników w organizacji.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {teamWorkload.map((w, idx) => (
              <div key={idx} className="bg-white border border-[#E4E5E7] rounded-lg p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-[#1D1E20] flex items-center gap-2">
                    <User className="w-4 h-4 text-[#E22322]" /> {w.name}
                  </div>
                  <span className="text-xs font-mono bg-[#FAFAFB] px-2 py-0.5 rounded border border-[#E4E5E7]">
                    Otwarte: {w.total}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#E4E5E7]">
                  <div className="p-2 rounded bg-red-50 text-red-800 border border-red-200">
                    <div className="font-bold text-sm">{w.overdue}</div>
                    <div className="text-[10px]">Po terminie</div>
                  </div>
                  <div className="p-2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <div className="font-bold text-sm">{w.completed}</div>
                    <div className="text-[10px]">Ukończone</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-lg border border-[#E4E5E7] p-6 max-w-lg w-full space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#1D1E20]">
              {editingTask ? 'Edytuj zadanie' : 'Nowe zadanie'}
            </h3>

            <form onSubmit={handleSaveTask} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Tytuł zadania *</label>
                <input
                  type="text"
                  required
                  placeholder="np. Weryfikacja umów serwisowych"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1D1E20] mb-1">Opis</label>
                <textarea
                  rows={3}
                  placeholder="Szczegóły wykonania zadania..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#1D1E20] mb-1">Odpowiedzialny (E-mail)</label>
                  <input
                    type="email"
                    required
                    value={formResponsible}
                    onChange={(e) => setFormResponsible(e.target.value)}
                    className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1D1E20] mb-1">Termin wykonania</label>
                  <input
                    type="date"
                    required
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#1D1E20] mb-1">Priorytet</label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                  >
                    <option value="niski">Niski</option>
                    <option value="średni">Średni</option>
                    <option value="wysoki">Wysoki</option>
                    <option value="krytyczny">Krytyczny</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#1D1E20] mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as TaskStatus)}
                    className="h-9 w-full px-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
                  >
                    <option value="nowe">Nowe</option>
                    <option value="w_realizacji">W realizacji</option>
                    <option value="oczekuje">Oczekujące</option>
                    <option value="zakończone">Zakończone</option>
                    <option value="anulowane">Anulowane</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-9 px-3 rounded border border-[#D4D6DA] text-[#1D1E20] text-xs font-medium hover:bg-[#F6F6F7]"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[#E22322] hover:bg-[#C91E1D] text-white text-xs font-medium"
                >
                  {editingTask ? 'Zapisz zmiany' : 'Utwórz zadanie'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Comment Modal */}
      {commentingTaskId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-lg border border-[#E4E5E7] p-6 max-w-md w-full space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#1D1E20]">Dodaj komentarz</h3>
            <textarea
              rows={4}
              placeholder="Wpisz treść komentarza..."
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              className="w-full p-3 text-xs bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20]"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCommentingTaskId(null)}
                className="h-9 px-3 rounded border border-[#D4D6DA] text-[#1D1E20] text-xs font-medium"
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => handleAddComment(commentingTaskId)}
                className="h-9 px-4 rounded bg-[#E22322] hover:bg-[#C91E1D] text-white text-xs font-medium"
              >
                Dodaj komentarz
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Usuń zadanie"
        description={`Czy na pewno chcesz usunąć zadanie "${deleteTarget?.title}"?`}
        confirmLabel="Usuń"
        variant="danger"
        onConfirm={() => {
          if (deleteTarget) {
            handleDeleteTask(deleteTarget);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
