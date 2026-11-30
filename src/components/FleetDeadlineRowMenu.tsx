import { useEffect, useRef, useState } from 'react';
import { BellRing, CalendarPlus, Mail, MoreVertical } from 'lucide-react';
import type { FleetDeadlineItem, ReminderType, Vehicle } from '../types/fleet';
import { downloadDeadlineIcs } from '../utils/fleetUtils';

interface FleetDeadlineRowMenuProps {
  item: FleetDeadlineItem;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onSendEmail: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  onSendPush: (vehicle: Vehicle, type: ReminderType) => Promise<void>;
  busyAction: string | null;
}

export function FleetDeadlineRowMenu({
  item,
  onSelectVehicle,
  onSendEmail,
  onSendPush,
  busyAction,
}: FleetDeadlineRowMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const emailBusy = busyAction === `email-${item.vehicle.id}-${item.type}`;
  const pushBusy = busyAction === `push-${item.vehicle.id}-${item.type}`;

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      className="flex items-center gap-1.5 shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelectVehicle(item.vehicle);
        }}
        className="h-8 min-w-[74px] px-3 inline-flex items-center justify-center text-xs font-semibold text-[#1D1E20] bg-white border border-[#D4D6DA] hover:border-[#1D1E20] hover:bg-[#F4F5F7] rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25"
      >
        Karta
      </button>

      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Więcej akcji dla ${item.vehicle.plateNumber}`}
          title="Więcej akcji"
          className={`w-8 h-8 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D1E20]/25 ${
            open
              ? 'bg-[#F4F5F7] border-[#1D1E20] text-[#1D1E20]'
              : 'bg-white border-[#E5E7EB] text-[#4B5563] hover:text-[#1D1E20] hover:bg-[#F4F5F7] hover:border-[#D4D6DA]'
          }`}
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {open && (
          <div
            role="menu"
            className="absolute right-0 mt-1.5 w-48 bg-white border border-[#E4E5E7] rounded-lg shadow-lg py-1 z-30"
          >
            <button
              type="button"
              role="menuitem"
              disabled={emailBusy}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                void onSendEmail(item.vehicle, item.type);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] disabled:opacity-50 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
              <span>{emailBusy ? 'Wysyłanie e-mail...' : 'Wyślij e-mail'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={pushBusy}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                void onSendPush(item.vehicle, item.type);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] disabled:opacity-50 flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
              <span>{pushBusy ? 'Wysyłanie Push...' : 'Wyślij Push'}</span>
            </button>

            <div className="my-1 border-t border-[#E4E5E7]" />

            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                downloadDeadlineIcs(item);
              }}
              className="w-full px-3 py-2 text-left text-xs font-medium text-[#1D1E20] hover:bg-[#F6F6F7] hover:text-[#E22322] flex items-center gap-2.5 transition-colors cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-[#4B5563] shrink-0" />
              <span>Eksportuj .ics</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
