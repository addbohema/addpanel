import { useMemo } from 'react';
import type { CompanyRecord } from '../types/admin';
import { resolveCompanyIdByName } from '../utils/companyMetrics';

export interface CompanySelectionValue {
  companyId: string;
  clientName: string;
  company: CompanyRecord | null;
}

interface CompanySelectFieldProps {
  companies: CompanyRecord[];
  companyId?: string;
  clientName: string;
  onChange: (selection: CompanySelectionValue) => void;
  label?: string;
  required?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  extraNames?: string[];
  className?: string;
  selectClassName?: string;
  disabled?: boolean;
}

const LEGACY_PREFIX = '__legacy__:';

export function CompanySelectField({
  companies,
  companyId,
  clientName,
  onChange,
  label,
  required = false,
  allowEmpty = false,
  emptyLabel = '— Wybierz firmę z kartoteki B2B —',
  extraNames = [],
  className = '',
  selectClassName = '',
  disabled = false,
}: CompanySelectFieldProps) {
  const sortedCompanies = useMemo(
    () =>
      [...companies]
        .filter((c) => c.active !== false || c.id === companyId)
        .sort((a, b) => a.companyName.localeCompare(b.companyName, 'pl')),
    [companies, companyId]
  );

  // Resolve current value: exact companyId -> name match -> legacy/custom name fallback
  const matchedCompany = useMemo(() => {
    if (companyId) {
      const exact = sortedCompanies.find((c) => c.id === companyId);
      if (exact) return exact;
    }
    if (clientName.trim()) {
      const resolvedId = resolveCompanyIdByName(clientName, sortedCompanies);
      if (resolvedId) {
        return sortedCompanies.find((c) => c.id === resolvedId) || null;
      }
    }
    return null;
  }, [companyId, clientName, sortedCompanies]);

  // Extra names not represented in B2B directory (e.g. legacy SupportClient names)
  const extraFallbackNames = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      if (seen.has(lower)) return;
      if (resolveCompanyIdByName(trimmed, sortedCompanies)) return;
      seen.add(lower);
      out.push(trimmed);
    };
    if (!matchedCompany && clientName.trim()) {
      addCandidate(clientName);
    }
    for (const name of extraNames) {
      addCandidate(name);
    }
    return out.sort((a, b) => a.localeCompare(b, 'pl'));
  }, [clientName, extraNames, matchedCompany, sortedCompanies]);

  const currentSelectValue = matchedCompany
    ? matchedCompany.id
    : clientName.trim()
      ? `${LEGACY_PREFIX}${clientName.trim()}`
      : '';

  const handleSelectChange = (nextVal: string) => {
    if (!nextVal) {
      onChange({ companyId: '', clientName: '', company: null });
      return;
    }
    if (nextVal.startsWith(LEGACY_PREFIX)) {
      const legacyName = nextVal.slice(LEGACY_PREFIX.length);
      onChange({ companyId: '', clientName: legacyName, company: null });
      return;
    }
    const found = sortedCompanies.find((c) => c.id === nextVal) || null;
    if (found) {
      onChange({
        companyId: found.id,
        clientName: found.companyName,
        company: found,
      });
    } else {
      onChange({ companyId: '', clientName: '', company: null });
    }
  };

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-medium text-[#374151] mb-1">
          {label}
          {required ? ' *' : ''}
        </label>
      )}
      <select
        required={required && !allowEmpty}
        disabled={disabled}
        value={currentSelectValue}
        onChange={(e) => handleSelectChange(e.target.value)}
        className={
          selectClassName ||
          'w-full px-3 py-2 text-sm bg-white border border-[#D4D6DA] rounded-md text-[#1D1E20] focus:outline-none focus:border-[#E22322] disabled:bg-[#F6F6F7]'
        }
      >
        <option value="">{emptyLabel}</option>
        {sortedCompanies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.companyName}
            {c.nip ? ` (NIP: ${c.nip})` : ''}
          </option>
        ))}
        {extraFallbackNames.length > 0 && (
          <optgroup label="Pozostałe (spoza kartoteki B2B)">
            {extraFallbackNames.map((name) => (
              <option key={name} value={`${LEGACY_PREFIX}${name}`}>
                {name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}
