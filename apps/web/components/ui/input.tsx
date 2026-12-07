import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: string;
  label?: string;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, label, error, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-[11px] font-extrabold uppercase tracking-wider text-[#6B5F58]"
          >
            {label}
          </label>
        )}
        <input
          id={inputId}
          type={type}
          ref={ref}
          className={cn(
            "flex h-12 w-full rounded-[16px] border border-[#EADBCF] bg-white px-4 py-2 text-base font-semibold text-[#2B2623] placeholder:text-[#8C7E77] medical-transition focus-visible:outline-none focus-visible:border-[#B5472F] focus-visible:ring-2 focus-visible:ring-[#B5472F]/15 disabled:cursor-not-allowed disabled:opacity-50",
            error && "border-[#C62828] text-[#C62828] focus-visible:border-[#C62828] focus-visible:ring-[#C62828]/15",
            className
          )}
          {...props}
        />
        {error && <p className="text-xs font-bold text-[#C62828]">{error}</p>}
      </div>
    );
  }
);
Input.displayName = "Input";

export { Input };
