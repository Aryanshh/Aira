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
          <label htmlFor={inputId} className="block text-sm font-bold text-[#292524] tracking-tight">
            {label}
          </label>
        )}
        <input
          id={inputId}
          type={type}
          ref={ref}
          className={cn(
            "flex h-12 w-full rounded-[12px] border border-[#292524]/15 bg-[#FFF6EC] px-4 py-2 text-base text-[#292524] placeholder:text-[#78716C] cream-transition focus-visible:outline-none focus-visible:border-[#1C1917] focus-visible:ring-2 focus-visible:ring-[#1C1917]/15 disabled:cursor-not-allowed disabled:opacity-50",
            error && "border-[#B45309] text-[#8A5A00] focus-visible:border-[#B45309] focus-visible:ring-[#B45309]/15",
            className
          )}
          {...props}
        />
        {error && <p className="text-sm font-medium text-[#8A5A00]">{error}</p>}
      </div>
    );
  }
);
Input.displayName = "Input";

export { Input };
