// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import { HelpCenterView } from './HelpCenterView';
import { OFFICIAL_APP_DESCRIPTION } from '../services/helpCenterService';

describe('ETAP 6A — Centrum Pomocy i Rozwoju (HelpCenterView)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders official app description, original brand logo and system version', () => {
    render(
      <HelpCenterView
        userUid="user-1"
        userEmail="employee@add.pl"
        userName="Jan Kowalski"
        isAdmin={false}
      />
    );

    expect(screen.getByText('Centrum pomocy i rozwoju')).toBeDefined();
    expect(screen.getByText('v2.4.0 ADD Enterprise')).toBeDefined();
    expect(screen.getByText(/Zintegrowana platforma zarządzania operacyjnego przedsiębiorstwem/i)).toBeDefined();
    expect(screen.getByText((content) => content.includes('ADD Panel to wewnętrzna, modułowa platforma biznesowa'))).toBeDefined();
    // Check that official logo img is present with alt
    const logoImg = screen.getByAltText('Logo ADD');
    expect(logoImg).toBeDefined();
  });

  it('allows switching between tabs for regular users and hides admin panel', () => {
    render(
      <HelpCenterView
        userUid="user-1"
        userEmail="employee@add.pl"
        userName="Jan Kowalski"
        isAdmin={false}
      />
    );

    // Regular user should see standard tabs
    expect(screen.getByRole('tab', { name: /O aplikacji/i })).toBeDefined();
    expect(screen.getByRole('tab', { name: /Wsparcie techniczne/i })).toBeDefined();
    expect(screen.getByRole('tab', { name: /Zgłoś problem/i })).toBeDefined();
    expect(screen.getByRole('tab', { name: /Zaproponuj funkcję/i })).toBeDefined();
    expect(screen.getByRole('tab', { name: /Moje zgłoszenia/i })).toBeDefined();
    expect(screen.getByRole('tab', { name: /Co nowego/i })).toBeDefined();

    // Admin panel tab must NOT be visible
    expect(screen.queryByRole('tab', { name: /Panel administratora/i })).toBeNull();

    // Switch to Technical Support tab
    fireEvent.click(screen.getByRole('tab', { name: /Wsparcie techniczne/i }));
    expect(screen.getByText(/Dział Wdrożeń i IT ADD/i)).toBeDefined();
    expect(screen.getByText('add.bohema@gmail.com')).toBeDefined();

    // Switch to Changelog tab
    fireEvent.click(screen.getByRole('tab', { name: /Co nowego/i }));
    expect(screen.getByRole('heading', { name: /Historia wersji/i })).toBeDefined();
    expect(screen.getByText(/ETAP 6A/i)).toBeDefined();
  });

  it('allows reporting an issue with priority, validation, and privacy alert', () => {
    const onToast = vi.fn();
    render(
      <HelpCenterView
        userUid="user-1"
        userEmail="employee@add.pl"
        userName="Jan Kowalski"
        isAdmin={false}
        onToast={onToast}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Zgłoś problem/i }));
    expect(screen.getByText(/Ostrzeżenie o poufności danych/i)).toBeDefined();

    const titleInput = screen.getByPlaceholderText(/np. Błąd podczas zapisywania przeglądu/i);
    const descInput = screen.getByPlaceholderText(/Szczegółowo opisz co się stało/i);

    fireEvent.change(titleInput, { target: { value: 'Błąd generowania oferty' } });
    fireEvent.change(descInput, { target: { value: 'Podczas klikania Zapisz pojawił się błąd uprawnień.' } });

    fireEvent.click(screen.getByRole('button', { name: /Wyślij zgłoszenie/i }));

    expect(onToast).toHaveBeenCalledWith(
      expect.stringContaining('Zgłoszenie problemu zostało wysłane'),
      'info'
    );
  });

  it('allows suggesting a feature with business justification', () => {
    const onToast = vi.fn();
    render(
      <HelpCenterView
        userUid="user-1"
        userEmail="employee@add.pl"
        userName="Jan Kowalski"
        isAdmin={false}
        onToast={onToast}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Zaproponuj funkcję/i }));

    const titleInput = screen.getByPlaceholderText(/np. Automatyczne generowanie raportu/i);
    const descInput = screen.getByPlaceholderText(/Opisz jak funkcja powinna działać/i);
    const justInput = screen.getByPlaceholderText(/Dlaczego warto to wdrożyć/i);

    fireEvent.change(titleInput, { target: { value: 'Raport dobowy zamówień' } });
    fireEvent.change(descInput, { target: { value: 'Codzienny e-mail o 7:00 z listą otwartych zamówień.' } });
    fireEvent.change(justInput, { target: { value: 'Oszczędza 30 minut każdemu handlowcowi rano.' } });

    fireEvent.click(screen.getByRole('button', { name: /Wyślij propozycję/i }));

    expect(onToast).toHaveBeenCalledWith(
      expect.stringContaining('Propozycja funkcji została zarejestrowana'),
      'info'
    );
  });

  it('shows Admin Panel tab for admin, allows managing status and moving to backlog', () => {
    const onToast = vi.fn();
    render(
      <HelpCenterView
        userUid="admin-uid"
        userEmail="add.bohema@gmail.com"
        userName="Administrator ADD"
        isAdmin={true}
        onToast={onToast}
      />
    );

    expect(screen.getByRole('tab', { name: /Panel administratora/i })).toBeDefined();
    fireEvent.click(screen.getByRole('tab', { name: /Panel administratora/i }));

    expect(screen.getByText(/Rejestr zgłoszeń i bank rozwoju/i)).toBeDefined();

    // Find backlog action button
    const backlogBtn = screen.getByRole('button', { name: /Usuń z banku rozwoju|Przenieś do banku rozwoju/i });
    expect(backlogBtn).toBeDefined();
    fireEvent.click(backlogBtn);

    expect(onToast).toHaveBeenCalledWith(
      expect.stringContaining('Zaktualizowano status w banku rozwoju'),
      'info'
    );
  });
});
