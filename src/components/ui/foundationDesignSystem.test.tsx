// @vitest-environment jsdom
import '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ConfirmDialog,
  DataTable,
  DetailDrawer,
  FilterBar,
  KpiCard,
  ModalDialog,
  PageHeader,
  PageTabs,
  PageToolbar,
  SearchInput,
  StatusBadge,
  type DataTableColumn,
  type SortState,
} from './index';

afterEach(() => {
  cleanup();
});

describe('ETAP 5.4B Design System tokens & local WOFF2 fonts', () => {
  it('defines corporate minimal palette, DM Sans/JetBrains Mono tokens, local WOFF2 files, and preserves PDF print fonts', () => {
    const cssPath = path.resolve(process.cwd(), 'src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('--color-add-graphite: #333333;');
    expect(css).toContain('--color-add-red: #E22322;');
    expect(css).toContain('--color-add-canvas: #F7F8FA;');
    expect(css).toContain('--color-add-border: #E5E7EB;');

    expect(css).toContain('--font-display: "DM Sans"');
    expect(css).toContain('--font-sans: "DM Sans"');
    expect(css).toContain('--font-mono: "JetBrains Mono"');
    expect(css).not.toContain('"Manrope"');
    expect(css).not.toContain('"Inter"');
    expect(css).toContain('--text-page-title: 1.625rem;');
    expect(css).toContain('--text-section-title: 1.125rem;');
    expect(css).toContain('--text-card-title: 0.9375rem;');
    expect(css).toContain('--text-kpi: 2rem;');
    expect(css).toContain('--text-kpi-unit: 1.125rem;');
    expect(css).toContain('--text-body: 0.875rem;');
    expect(css).toContain('--text-table: 0.8125rem;');
    expect(css).toContain('--text-caption: 0.75rem;');

    // Legacy PDF offer document typography preserved
    expect(css).toContain('.offer-print-shell');
    expect(css).toContain('.offer-print-page');
    expect(css).toContain('"Plus Jakarta Sans"');
    expect(css).toContain('"DM Sans"');

    // Every local WOFF2 referenced in @font-face must exist on disk
    const matches = Array.from(css.matchAll(/url\("(\/fonts\/[^"]+\.woff2)"\)/g));
    expect(matches.length).toBeGreaterThanOrEqual(12);
    for (const match of matches) {
      const rel = match[1].replace(/^\//, '');
      const fullPath = path.resolve(process.cwd(), 'public', rel);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(1000);
    }
  });

  it('uses 248px / 64px sidebar widths and accessible mobile drawer in App shell', () => {
    const appPath = path.resolve(process.cwd(), 'src/App.tsx');
    const appSource = fs.readFileSync(appPath, 'utf8');

    expect(appSource).toContain("w-[248px]");
    expect(appSource).toContain("lg:pl-[248px]");
    expect(appSource).toContain("sidebarCollapsed ? 'w-16' : 'w-[248px]'");
    expect(appSource).toContain('useDialogA11y');
    expect(appSource).not.toContain('w-[264px]');
    expect(appSource).not.toContain('lg:pl-[264px]');
  });
});

describe('ModalDialog accessibility (ESC, focus trap, aria-modal, focus restoration)', () => {
  function ModalHarness({ closeDisabled = false }: { closeDisabled?: boolean }) {
    const [open, setOpen] = useState(false);
    return (
      <div>
        <button type="button" onClick={() => setOpen(true)}>
          Otwórz modal
        </button>
        <ModalDialog
          open={open}
          title="Edycja rekordu"
          subtitle="Szczegóły konfiguracji"
          onClose={() => setOpen(false)}
          closeDisabled={closeDisabled}
          footer={
            <>
              <button type="button" onClick={() => setOpen(false)}>
                Anuluj
              </button>
              <button type="button">Zapisz</button>
            </>
          }
        >
          <input aria-label="Nazwa elementu" defaultValue="Test" />
        </ModalDialog>
      </div>
    );
  }

  it('sets aria-modal, traps Tab/Shift+Tab, closes on Escape, and restores focus to trigger', () => {
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Otwórz modal' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Edycja rekordu' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const closeBtn = screen.getByRole('button', { name: 'Zamknij okno' });
    const input = screen.getByLabelText('Nazwa elementu');
    const cancelBtn = screen.getByRole('button', { name: 'Anuluj' });
    const saveBtn = screen.getByRole('button', { name: 'Zapisz' });

    // Initial focus moved inside dialog
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first element wraps to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(saveBtn);

    // Tab from last element wraps to first
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    // Tabbing inside stays inside dialog
    input.focus();
    expect(document.activeElement).toBe(input);
    cancelBtn.focus();
    expect(document.activeElement).toBe(cancelBtn);

    // Escape closes dialog and restores focus to trigger
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('does not close on Escape when closeDisabled is true', () => {
    render(<ModalHarness closeDisabled />);
    fireEvent.click(screen.getByRole('button', { name: 'Otwórz modal' }));
    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('DetailDrawer & ConfirmDialog accessibility', () => {
  it('DetailDrawer closes on Escape and restores focus to trigger', () => {
    function DrawerHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Otwórz szufladę
          </button>
          <DetailDrawer open={open} title="Karta klienta" onClose={() => setOpen(false)}>
            <button type="button">Akcja wewnętrzna</button>
          </DetailDrawer>
        </div>
      );
    }

    render(<DrawerHarness />);
    const trigger = screen.getByRole('button', { name: 'Otwórz szufladę' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Karta klienta' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('ConfirmDialog renders alertdialog with aria-modal and handles Escape', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        title="Usuń umowę"
        description="Czy na pewno usunąć?"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    const alertDialog = screen.getByRole('alertdialog', { name: 'Usuń umowę' });
    expect(alertDialog.getAttribute('aria-modal')).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('Unified shared UI primitives', () => {
  it('renders PageHeader, PageTabs, PageToolbar, FilterBar, SearchInput, KpiCard, DataTable, StatusBadge consistently', () => {
    const onTabChange = vi.fn();
    const onSearchChange = vi.fn();
    const onSort = vi.fn();
    const sort: SortState<'name'> = { key: 'name', direction: 'asc' };

    interface Row {
      id: string;
      name: string;
    }
    const columns: DataTableColumn<Row, 'name'>[] = [
      { id: 'name', header: 'Nazwa', sortKey: 'name', render: (r) => r.name },
    ];

    render(
      <div>
        <PageHeader title="Moduł testowy" description="Opis sekcji" />
        <PageTabs
          ariaLabel="Zakładki"
          activeId="all"
          onChange={onTabChange}
          tabs={[
            { id: 'all', label: 'Wszystkie', count: 3 },
            { id: 'urgent', label: 'Pilne', count: 1, urgent: true },
          ]}
        />
        <KpiCard label="Aktywne umowy" value="12" unit="szt." helper="Wszystkie obiekty" />
        <PageToolbar
          left={
            <FilterBar>
              <SearchInput value="abc" onChange={onSearchChange} />
            </FilterBar>
          }
          right={<StatusBadge label="Aktywny" tone="success" dot />}
        />
        <DataTable<Row, 'name'>
          rows={[{ id: '1', name: 'ADD-001' }]}
          rowKey={(r) => r.id}
          columns={columns}
          sort={sort}
          onSort={onSort}
        />
      </div>
    );

    const h1 = screen.getByRole('heading', { level: 1, name: 'Moduł testowy' });
    expect(h1.className).toContain('sm:text-[26px]');
    expect(h1.className).toContain('font-semibold');

    const kpiVal = screen.getByText('12');
    const kpiContainer = kpiVal.parentElement;
    expect(kpiContainer?.className).toContain('font-display');
    expect(kpiContainer?.className).toContain('font-semibold');
    expect(kpiContainer?.className).toContain('tabular-nums');
    expect(kpiContainer?.className).toContain('sm:text-[32px]');
    expect(kpiContainer?.className).not.toContain('font-mono');

    const kpiUnit = screen.getByText('szt.');
    expect(kpiUnit.className).toContain('text-[16px]');
    expect(kpiUnit.className).toContain('sm:text-[18px]');

    const badge = screen.getByText('Aktywny').parentElement;
    expect(badge?.className).toContain('rounded');

    fireEvent.click(screen.getByRole('tab', { name: /Pilne/i }));
    expect(onTabChange).toHaveBeenCalledWith('urgent');

    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść wyszukiwanie' }));
    expect(onSearchChange).toHaveBeenCalledWith('');

    fireEvent.click(screen.getByRole('button', { name: /Nazwa/i }));
    expect(onSort).toHaveBeenCalledWith('name');
  });
});
