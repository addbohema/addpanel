import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  List,
} from 'lucide-react';
import type { FleetDeadlineItem, ReminderType, Vehicle } from '../types/fleet';
import {
  collectFleetDeadlines,
  downloadMonthDeadlinesIcs,
  formatIsoDate,
  formatNumberPl,
  formatPlDate,
} from '../utils/fleetUtils';
import { FleetDeadlineRowMenu } from './FleetDeadlineRowMenu';
import { VehiclePreviewIcon } from './VehiclePreviewIcon';

interface TimelineViewProps {
  vehicles: Vehicle[];
  onSelectVehicle: (vehicle: Vehicle) => void;
  onSendEmail: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  onSendPush: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  busyAction: string | null;
}

type ViewMode = 'calendar' | 'list';

const WEEKDAYS_PL = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Ndz'];

function getShortTypeLabel(type: ReminderType): string {
  if (type === 'oil') return 'Olej';
  if (type === 'inspection') return 'Przegląd';
  return 'Polisa';
}

function formatMonthTitle(year: number, monthIndex: number): string {
  const formatted = new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, monthIndex, 1));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

interface CalendarCell {
  isoDate: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
}

function buildMonthGrid(year: number, monthIndex: number): CalendarCell[] {
  const todayIso = formatIsoDate(new Date());
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - startOffset);

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalSlots = startOffset + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalSlots; i++) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const iso = formatIsoDate(d);
    cells.push({
      isoDate: iso,
      dayNumber: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex && d.getFullYear() === year,
      isToday: iso === todayIso,
    });
  }
  return cells;
}

export function TimelineView({
  vehicles,
  onSelectVehicle,
  onSendEmail,
  onSendPush,
  busyAction,
}: TimelineViewProps) {
  const now = new Date();
  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [category, setCategory] = useState<'all' | ReminderType>('all');
  const [currentYear, setCurrentYear] = useState(now.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(now.getMonth());
  const [selectedIsoDate, setSelectedIsoDate] = useState<string>(formatIsoDate(now));
  const [hoveredEventTooltip, setHoveredEventTooltip] = useState<{
    item: FleetDeadlineItem;
    x: number;
    y: number;
    placeBelow: boolean;
  } | null>(null);

  useEffect(() => {
    if (!hoveredEventTooltip) return;
    const clearTooltip = () => setHoveredEventTooltip(null);
    window.addEventListener('scroll', clearTooltip, true);
    return () => window.removeEventListener('scroll', clearTooltip, true);
  }, [hoveredEventTooltip]);

  const showEventTooltip = (item: FleetDeadlineItem, targetEl: HTMLElement) => {
    const rect = targetEl.getBoundingClientRect();
    const tooltipHalfWidth = 148;
    const clampedX = Math.max(
      tooltipHalfWidth + 12,
      Math.min(window.innerWidth - tooltipHalfWidth - 12, rect.left + rect.width / 2)
    );
    const placeBelow = rect.top < 150;
    setHoveredEventTooltip({
      item,
      x: clampedX,
      y: placeBelow ? rect.bottom + 8 : rect.top - 8,
      placeBelow,
    });
  };

  const items = useMemo(() => {
    const all = collectFleetDeadlines(vehicles);
    const filtered = category === 'all' ? all : all.filter((i) => i.type === category);
    return filtered.sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [vehicles, category]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, FleetDeadlineItem[]>();
    for (const item of items) {
      const existing = map.get(item.dueDate) || [];
      existing.push(item);
      map.set(item.dueDate, existing);
    }
    return map;
  }, [items]);

  const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;

  const monthItems = useMemo(
    () => items.filter((item) => item.dueDate.startsWith(monthPrefix)),
    [items, monthPrefix]
  );

  const monthCounts = useMemo(() => {
    let oil = 0;
    let inspection = 0;
    let insurance = 0;
    for (const item of monthItems) {
      if (item.type === 'oil') oil += 1;
      else if (item.type === 'inspection') inspection += 1;
      else insurance += 1;
    }
    return { oil, inspection, insurance };
  }, [monthItems]);

  const calendarCells = useMemo(
    () => buildMonthGrid(currentYear, currentMonth),
    [currentYear, currentMonth]
  );

  const selectedDayItems = eventsByDate.get(selectedIsoDate) || [];

  const selectDefaultDayForMonth = (year: number, monthIndex: number) => {
    const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    const firstEventInMonth = items.find((item) => item.dueDate.startsWith(prefix));
    if (firstEventInMonth) {
      setSelectedIsoDate(firstEventInMonth.dueDate);
    } else {
      setSelectedIsoDate(`${prefix}-01`);
    }
  };

  const goPrevMonth = () => {
    const nextYear = currentMonth === 0 ? currentYear - 1 : currentYear;
    const nextMonth = currentMonth === 0 ? 11 : currentMonth - 1;
    setCurrentYear(nextYear);
    setCurrentMonth(nextMonth);
    selectDefaultDayForMonth(nextYear, nextMonth);
  };

  const goNextMonth = () => {
    const nextYear = currentMonth === 11 ? currentYear + 1 : currentYear;
    const nextMonth = currentMonth === 11 ? 0 : currentMonth + 1;
    setCurrentYear(nextYear);
    setCurrentMonth(nextMonth);
    selectDefaultDayForMonth(nextYear, nextMonth);
  };

  const jumpToNearestDeadline = () => {
    const first = items[0];
    if (!first) return;
    const [y, m] = first.dueDate.split('-').map(Number);
    if (y && m) {
      setCurrentYear(y);
      setCurrentMonth(m - 1);
      setSelectedIsoDate(first.dueDate);
    }
  };

  const goToday = () => {
    const today = new Date();
    setCurrentYear(today.getFullYear());
    setCurrentMonth(today.getMonth());
    setSelectedIsoDate(formatIsoDate(today));
  };

  const renderEventRowActions = (item: FleetDeadlineItem) => (
    <FleetDeadlineRowMenu
      item={item}
      onSelectVehicle={onSelectVehicle}
      onSendEmail={onSendEmail}
      onSendPush={onSendPush}
      busyAction={busyAction}
    />
  );

  return (
    <div className="space-y-4">
      {/* Top Filter & View Switch Toolbar */}
      <div className="bg-white border border-[#E4E5E7] rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* View Mode Switch */}
          <div className="flex items-center gap-1 p-1 bg-[#F6F6F7] border border-[#E4E5E7] rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-white text-[#1D1E20] shadow-xs'
                  : 'text-[#525866] hover:text-[#1D1E20]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Kalendarz miesięczny
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white text-[#1D1E20] shadow-xs'
                  : 'text-[#525866] hover:text-[#1D1E20]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Lista chronologiczna
            </button>
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1 p-1 bg-[#F6F6F7] border border-[#E4E5E7] rounded-md overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Wszystkie' },
                { id: 'oil', label: 'Wymiana oleju' },
                { id: 'inspection', label: 'Przeglądy' },
                { id: 'insurance', label: 'Ubezpieczenia' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === tab.id
                    ? 'bg-white text-[#1D1E20] shadow-xs'
                    : 'text-[#525866] hover:text-[#1D1E20]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {viewMode === 'calendar' && (
          <button
            type="button"
            disabled={monthItems.length === 0}
            onClick={() => downloadMonthDeadlinesIcs(monthItems, currentYear, currentMonth)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[#333333] bg-white border border-[#D4D6DA] hover:bg-[#F6F6F7] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Eksportuj miesiąc (.ics)
          </button>
        )}
      </div>

      {/* MONTHLY CALENDAR VIEW */}
      {viewMode === 'calendar' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Wider Calendar Grid leveraging expanded viewport */}
          <section className="xl:col-span-9 bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
            {/* Month Header */}
            <div className="px-5 py-4 border-b border-[#E4E5E7] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <h2 className="font-display text-lg font-bold text-[#1D1E20] min-w-[165px]">
                  {formatMonthTitle(currentYear, currentMonth)}
                </h2>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={goPrevMonth}
                    className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] border border-[#E4E5E7] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                    aria-label="Poprzedni miesiąc"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={goToday}
                    className="px-2.5 py-1.5 text-xs font-medium text-[#333333] border border-[#E4E5E7] hover:bg-[#F6F6F7] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    Dzisiaj
                  </button>
                  <button
                    type="button"
                    onClick={goNextMonth}
                    className="p-1.5 text-[#4B5563] hover:text-[#1D1E20] border border-[#E4E5E7] hover:bg-[#F6F6F7] rounded-md cursor-pointer"
                    aria-label="Następny miesiąc"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2.5 text-xs text-[#525866] font-mono tabular-nums">
                <span>Olej: {formatNumberPl(monthCounts.oil)}</span>
                <span aria-hidden="true">·</span>
                <span>Przeglądy: {formatNumberPl(monthCounts.inspection)}</span>
                <span aria-hidden="true">·</span>
                <span>Polisy: {formatNumberPl(monthCounts.insurance)}</span>
              </div>
            </div>

            {/* Responsive Horizontal Scroll Wrapper for 7-col Calendar Grid */}
            <div className="overflow-x-auto">
              <div className="min-w-[700px]">
                {/* Weekday Header Row */}
                <div className="grid grid-cols-7 border-b border-[#E4E5E7] bg-[#FAFAFB]">
                  {WEEKDAYS_PL.map((dayName) => (
                    <div
                      key={dayName}
                      className="py-2.5 px-2 text-center text-xs font-medium text-[#525866] border-r last:border-r-0 border-[#E4E5E7]"
                    >
                      {dayName}
                    </div>
                  ))}
                </div>

                {/* Day Cells */}
                <div className="grid grid-cols-7">
                  {calendarCells.map((cell) => {
                    const dayEvents = eventsByDate.get(cell.isoDate) || [];
                    const isSelected = cell.isoDate === selectedIsoDate;
                    return (
                      <div
                        key={cell.isoDate}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedIsoDate(cell.isoDate)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedIsoDate(cell.isoDate);
                          }
                        }}
                        className={`min-h-[118px] p-2 border-r border-b border-[#E4E5E7] transition-colors cursor-pointer flex flex-col ${
                          !cell.inCurrentMonth ? 'bg-[#FAFAFB]' : 'bg-white'
                        } ${
                          isSelected
                            ? 'ring-2 ring-inset ring-[#E22322] bg-[#FFFDFD]'
                            : 'hover:bg-[#FAFAFB]'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <span
                            className={`text-xs font-mono tabular-nums leading-none ${
                              cell.isToday
                                ? 'px-1.5 py-0.5 rounded bg-[#E22322] text-white font-semibold'
                                : cell.inCurrentMonth
                                  ? 'text-[#1D1E20] font-medium'
                                  : 'text-[#9CA3AF]'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                          {dayEvents.length > 0 && (
                            <span className="text-[10px] font-mono tabular-nums text-[#525866]">
                              {dayEvents.length}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          {dayEvents.slice(0, 3).map((ev) => (
                            <button
                              key={`${ev.vehicle.id}-${ev.type}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIsoDate(cell.isoDate);
                              }}
                              onMouseEnter={(e) => showEventTooltip(ev, e.currentTarget)}
                              onMouseLeave={() => setHoveredEventTooltip(null)}
                              onFocus={(e) => showEventTooltip(ev, e.currentTarget)}
                              onBlur={() => setHoveredEventTooltip(null)}
                              className={`w-full text-left text-[11px] leading-snug px-2 py-1 rounded border transition-colors cursor-pointer block truncate ${
                                ev.urgency === 'overdue'
                                  ? 'bg-red-50 border-red-200/80 text-[#E22322] font-semibold hover:bg-red-100/70'
                                  : ev.urgency === 'warning'
                                    ? 'bg-amber-50 border-amber-200/80 text-amber-900 font-medium hover:bg-amber-100/70'
                                    : 'bg-[#F3F4F6] border-[#E4E5E7] text-[#1D1E20] hover:bg-[#E5E7EB]/70'
                              }`}
                            >
                              <span className="font-mono font-semibold whitespace-nowrap">
                                {ev.vehicle.plateNumber}
                              </span>
                              <span className="mx-1 opacity-50">·</span>
                              <span>{getShortTypeLabel(ev.type)}</span>
                            </button>
                          ))}
                          {dayEvents.length > 3 && (
                            <div className="text-[10px] text-[#525866] pl-1 font-medium">
                              +{dayEvents.length - 3} więcej
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Right Panel: Selected Day & Month Summary */}
          <aside className="xl:col-span-3 space-y-5">
            {/* Selected Day Details */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E4E5E7]">
                <p className="text-xs text-[#525866]">Wybrany dzień</p>
                <h3 className="font-display text-base font-bold text-[#1D1E20] font-mono tabular-nums mt-0.5">
                  {formatPlDate(selectedIsoDate)}
                </h3>
              </div>

              {selectedDayItems.length === 0 ? (
                <div className="p-5 text-xs text-[#525866] leading-relaxed">
                  Brak zaplanowanych terminów wymiany oleju, przeglądów lub polis w tym dniu.
                  Kliknij dowolny dzień z wpisem w kalendarzu, aby wysłać przypomnienie lub pobrać
                  plik <span className="font-mono text-[#1D1E20]">.ics</span>.
                </div>
              ) : (
                <div className="divide-y divide-[#E4E5E7]">
                  {selectedDayItems.map((item) => (
                    <div key={`${item.vehicle.id}-${item.type}`} className="p-5 space-y-3">
                      <div className="flex items-start gap-3">
                        <VehiclePreviewIcon
                          make={item.vehicle.make}
                          model={item.vehicle.model}
                          color={item.vehicle.color}
                          bodyType={item.vehicle.bodyType}
                          size="sm"
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 text-xs">
                            <span
                              className={
                                item.urgency === 'overdue'
                                  ? 'text-[#E22322] font-semibold'
                                  : item.urgency === 'warning'
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-emerald-700 font-medium'
                              }
                            >
                              {item.urgency === 'overdue'
                                ? 'Po terminie'
                                : item.urgency === 'warning'
                                  ? 'Wkrótce'
                                  : 'Planowy'}
                            </span>
                            <span aria-hidden="true" className="text-[#6B7280]">·</span>
                            <span className="font-semibold text-[#1D1E20]">{item.label}</span>
                          </div>
                          <p className="text-sm font-semibold text-[#1D1E20] mt-1">
                            <span className="font-mono whitespace-nowrap">{item.vehicle.plateNumber}</span> —{' '}
                            {item.vehicle.make} {item.vehicle.model}
                          </p>
                          <p className="text-xs text-[#4B5563] mt-0.5">
                            {item.summaryText} · {item.vehicle.driverName || 'Nieprzypisany'}
                          </p>
                        </div>
                      </div>
                      {renderEventRowActions(item)}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* All Events in Viewed Month */}
            <section className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E5E7] flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#1D1E20]">
                  Terminy w tym miesiącu
                </h3>
                <span className="text-xs font-mono tabular-nums text-[#525866]">
                  {monthItems.length}
                </span>
              </div>

              {monthItems.length === 0 ? (
                <div className="p-5 space-y-2.5 text-xs text-[#525866]">
                  <p>
                    Brak zaplanowanych terminów w{' '}
                    {formatMonthTitle(currentYear, currentMonth).toLowerCase()}.
                  </p>
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={jumpToNearestDeadline}
                      className="text-xs font-medium text-[#E22322] hover:text-[#C61D1C] cursor-pointer"
                    >
                      Przejdź do najbliższego terminu ({formatPlDate(items[0].dueDate)})
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#E4E5E7] max-h-[340px] overflow-y-auto">
                  {monthItems.map((item) => (
                    <button
                      key={`${item.vehicle.id}-${item.type}`}
                      type="button"
                      onClick={() => setSelectedIsoDate(item.dueDate)}
                      className={`w-full px-5 py-3 text-left hover:bg-[#FAFAFB] transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                        selectedIsoDate === item.dueDate ? 'bg-[#FFFDFD]' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs min-w-0">
                          <span className="font-mono font-semibold text-[#1D1E20] whitespace-nowrap shrink-0">
                            {item.vehicle.plateNumber}
                          </span>
                          <span aria-hidden="true" className="text-[#6B7280] shrink-0">·</span>
                          <span className="text-[#4B5563] truncate">{item.label}</span>
                        </div>
                        <p className="text-[11px] text-[#525866] truncate mt-0.5">
                          {item.vehicle.make} {item.vehicle.model}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-mono tabular-nums shrink-0 ${
                          item.urgency === 'overdue'
                            ? 'text-[#E22322] font-semibold'
                            : item.urgency === 'warning'
                              ? 'text-amber-700 font-semibold'
                              : 'text-[#333333]'
                        }`}
                      >
                        {formatPlDate(item.dueDate).slice(0, 5)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {/* CHRONOLOGICAL LIST VIEW */}
      {viewMode === 'list' && (
        <div className="bg-white border border-[#E4E5E7] rounded-lg overflow-hidden">
          {items.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#525866]">
              Brak zaplanowanych terminów do wyświetlenia.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E5E7]">
              {items.map((item) => (
                <div
                  key={`${item.vehicle.id}-${item.type}`}
                  onClick={() => onSelectVehicle(item.vehicle)}
                  className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#FAFAFB] transition-colors cursor-pointer group"
                >
                  <div className="flex items-start gap-5 min-w-0 flex-1">
                    <div className="w-24 shrink-0 font-mono tabular-nums">
                      <div
                        className={`text-sm font-semibold ${
                          item.urgency === 'overdue'
                            ? 'text-[#E22322]'
                            : item.urgency === 'warning'
                              ? 'text-amber-700'
                              : 'text-[#1D1E20]'
                        }`}
                      >
                        {formatPlDate(item.dueDate)}
                      </div>
                      <div className="text-[11px] text-[#525866] mt-0.5">
                        {item.urgency === 'overdue'
                          ? 'Po terminie'
                          : item.urgency === 'warning'
                            ? 'Wkrótce'
                            : 'Planowy'}
                      </div>
                    </div>

                    <div className="min-w-0 flex items-center gap-3">
                      <VehiclePreviewIcon
                        make={item.vehicle.make}
                        model={item.vehicle.model}
                        color={item.vehicle.color}
                        bodyType={item.vehicle.bodyType}
                        size="sm"
                        className="hidden sm:inline-flex"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className="font-semibold text-[#1D1E20] group-hover:text-[#E22322] transition-colors">
                            {item.label}
                          </span>
                          <span aria-hidden="true" className="text-[#6B7280]">·</span>
                          <span className="font-mono font-semibold text-[#333333] whitespace-nowrap shrink-0">
                            {item.vehicle.plateNumber}
                          </span>
                          <span aria-hidden="true" className="text-[#6B7280]">·</span>
                          <span className="text-[#525866]">
                            {item.vehicle.make} {item.vehicle.model}
                          </span>
                        </div>
                        <p className="text-xs text-[#4B5563] mt-1">
                          {item.summaryText} · Kierowca: {item.vehicle.driverName || '—'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {renderEventRowActions(item)}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Rich Hover Tooltip for Monthly Calendar Events */}
      {hoveredEventTooltip && (
        <div
          role="tooltip"
          style={{
            left: hoveredEventTooltip.x,
            top: hoveredEventTooltip.y,
            transform: hoveredEventTooltip.placeBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
          }}
          className="fixed z-50 pointer-events-none w-[296px] bg-[#1D1E20] text-white border border-[#333333] rounded-lg shadow-xl p-3.5 text-xs space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-bold text-[13px] tracking-wide text-white whitespace-nowrap shrink-0">
              {hoveredEventTooltip.item.vehicle.plateNumber}
            </span>
            <span
              className={`font-semibold text-[11px] ${
                hoveredEventTooltip.item.urgency === 'overdue'
                  ? 'text-red-400'
                  : hoveredEventTooltip.item.urgency === 'warning'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {hoveredEventTooltip.item.urgency === 'overdue'
                ? 'Po terminie'
                : hoveredEventTooltip.item.urgency === 'warning'
                  ? 'Wkrótce'
                  : 'Planowy'}
            </span>
          </div>

          <p className="text-white/90 font-medium">
            {hoveredEventTooltip.item.vehicle.make} {hoveredEventTooltip.item.vehicle.model}
          </p>

          <div className="pt-1.5 border-t border-white/15 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/60">Zdarzenie:</span>
              <span className="font-semibold text-white text-right">
                {hoveredEventTooltip.item.label}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-white/60">Termin:</span>
              <span className="font-mono tabular-nums text-white text-right">
                {formatPlDate(hoveredEventTooltip.item.dueDate)}
              </span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="text-white/60 shrink-0">Status:</span>
              <span
                className={`text-right font-medium ${
                  hoveredEventTooltip.item.urgency === 'overdue'
                    ? 'text-red-300'
                    : hoveredEventTooltip.item.urgency === 'warning'
                      ? 'text-amber-200'
                      : 'text-white/90'
                }`}
              >
                {hoveredEventTooltip.item.summaryText}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
