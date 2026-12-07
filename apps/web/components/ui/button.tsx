import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "sos" | "warning" | "charcoal";
  size?: "default" | "sm" | "lg" | "elder";
  isLoading?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "default", isLoading, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          "inline-flex items-center justify-center font-extrabold medical-transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B5472F] disabled:pointer-events-none disabled:opacity-50 select-none active:scale-[0.98]",
          // Terracotta Primary, Warm Cream Secondary, Charcoal Stone, Crimson SOS
          variant === "primary" &&
            "bg-[#B5472F] text-white hover:bg-[#983823] shadow-[0_10px_24px_-6px_rgba(181,71,47,0.34)] border border-transparent",
          variant === "charcoal" &&
            "bg-[#2B2623] text-white hover:bg-[#1E1A18] border border-transparent shadow-soft",
          variant === "secondary" &&
            "bg-white text-[#2B2623] border border-[#EADBCF] hover:bg-[#FDEFE2]",
          variant === "sos" &&
            "bg-[#C62828] text-white hover:bg-[#B71C1C] shadow-glow-sos",
          variant === "warning" &&
            "bg-[#FEF3C7] text-[#92400E] border border-[#D97706]/30 hover:bg-[#FDE68A]",
          variant === "outline" &&
            "bg-white text-[#2B2623] border border-[#EADBCF] hover:bg-[#FDEFE2]",
          variant === "ghost" && "text-[#2B2623] hover:bg-[#FDEFE2]",
          // Sizes
          size === "default" && "h-12 px-6 rounded-[16px] text-[15px]",
          size === "sm" && "h-10 px-4 rounded-[14px] text-sm",
          size === "lg" && "h-14 px-8 rounded-[18px] text-base",
          size === "elder" && "h-16 px-8 rounded-[20px] text-xl min-h-[64px]",
          className
        )}
        {...props}
      >
        {isLoading && (
          <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin mr-2" />
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

export { Button };
