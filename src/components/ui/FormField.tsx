import React from 'react';

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  helper?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}

export function FormField({
  label,
  htmlFor,
  required = false,
  helper,
  error,
  children,
  className = '',
}: FormFieldProps) {
  return (
    <div className={className}>
      <label
        htmlFor={htmlFor}
        className="block text-[12px] font-medium text-[var(--color-add-graphite)] mb-1.5"
      >
        {label}
        {required && (
          <span className="text-[var(--color-add-danger)] ml-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[12px] font-medium text-[var(--color-add-danger)] mt-1">
          {error}
        </p>
      ) : helper ? (
        <p className="text-[12px] font-normal text-[var(--color-add-text-secondary)] mt-1">{helper}</p>
      ) : null}
    </div>
  );
}
