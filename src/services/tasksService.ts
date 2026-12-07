export type TaskPriority = 'niski' | 'średni' | 'wysoki' | 'krytyczny';
export type TaskStatus = 'nowe' | 'w_realizacji' | 'oczekuje' | 'zakończone' | 'anulowane';
export type TaskSourceModule = 'flota' | 'hikvision' | 'umowy' | 'faktury' | 'support' | 'paczki' | 'ogolne';

export interface TaskComment {
  id: string;
  authorEmail: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface TaskRecord {
  id: string;
  ownerUid: string;
  creatorEmail: string;
  creatorName: string;
  responsibleEmail: string;
  responsibleName: string;
  title: string;
  description: string;
  dueDate: string; // YYYY-MM-DD
  priority: TaskPriority;
  status: TaskStatus;
  isRecurring?: boolean;
  recurringInterval?: 'weekly' | 'monthly' | 'quarterly';
  sourceModule?: TaskSourceModule;
  sourceRecordId?: string;
  sourceRecordLabel?: string;
  comments: TaskComment[];
  createdAt: string;
  updatedAt: string;
}

export interface ModuleDutyItem {
  id: string;
  module: TaskSourceModule;
  title: string;
  clientName?: string;
  dueDate: string;
  statusLabel: string;
  isOverdue: boolean;
  targetTab: string;
}

const STORAGE_KEY_TASKS = 'add_panel_tasks_v1';

export function getStoredTasks(): TaskRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TASKS);
    if (!raw) {
      const today = new Date().toISOString().slice(0, 10);
      const defaults: TaskRecord[] = [
        {
          id: 'task-1',
          ownerUid: 'admin-uid',
          creatorEmail: 'add.bohema@gmail.com',
          creatorName: 'Administrator ADD',
          responsibleEmail: 'add.bohema@gmail.com',
          responsibleName: 'Administrator ADD',
          title: 'Weryfikacja przeglądów okresowych floty B2B',
          description: 'Sprawdzenie zbliżających się terminów przeglądów technicznych dla aut dostawczych.',
          dueDate: today,
          priority: 'wysoki',
          status: 'w_realizacji',
          sourceModule: 'flota',
          sourceRecordLabel: 'Flota - Przeglądy',
          comments: [
            {
              id: 'comm-1',
              authorEmail: 'add.bohema@gmail.com',
              authorName: 'Administrator ADD',
              text: 'Rozpoczęto weryfikację dokumentacji pojazdów.',
              createdAt: new Date().toISOString(),
            },
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'task-2',
          ownerUid: 'admin-uid',
          creatorEmail: 'add.bohema@gmail.com',
          creatorName: 'Administrator ADD',
          responsibleEmail: 'pracownik@add.pl',
          responsibleName: 'Pracownik Serwisu',
          title: 'Przygotowanie oferty Hikvision dla klienta kluczowego',
          description: 'Przygotowanie wyceny kamer IP oraz rejestratorów NVR.',
          dueDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
          priority: 'średni',
          status: 'nowe',
          sourceModule: 'hikvision',
          sourceRecordLabel: 'Zamówienia Hikvision',
          comments: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ];
      localStorage.setItem(STORAGE_KEY_TASKS, JSON.stringify(defaults));
      return defaults;
    }
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveStoredTasks(tasks: TaskRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_TASKS, JSON.stringify(tasks));
  } catch (err) {
    console.error('Failed to save tasks:', err);
  }
}

export function isTaskOverdue(task: TaskRecord): boolean {
  if (task.status === 'zakończone' || task.status === 'anulowane') return false;
  const today = new Date().toISOString().slice(0, 10);
  return task.dueDate < today;
}

export function isTaskDueToday(task: TaskRecord): boolean {
  if (task.status === 'zakończone' || task.status === 'anulowane') return false;
  const today = new Date().toISOString().slice(0, 10);
  return task.dueDate === today;
}
