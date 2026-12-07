import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "sos" | "warning";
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
          "inline-flex items-center justify-center font-bold cream-transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1C1917] disabled:pointer-events-none disabled:opacity-50 select-none active:scale-[0.98]",
          // Variants: Charcoal primary, Hairline cream secondary/outline, Violet/SOS semantic
          variant === "primary" && "bg-[#1C1917] text-[#FFF0DF] hover:bg-[#292524] border border-transparent",
          variant === "secondary" &&
            "bg-[#FFF0DF] text-[#292524] border border-[#292524]/15 hover:bg-[#F7E2CA]/60",
          variant === "sos" && "bg-[#C62828] text-white hover:bg-[#B71C1C] shadow-glow-sos",
          variant === "warning" &&
            "bg-warning-bg text-warning border border-[#B45309]/25 hover:bg-[#FCE8C3]",
          variant === "outline" &&
            "bg-[#FFF0DF] text-[#292524] border border-[#292524]/15 hover:bg-[#F7E2CA]/60",
          variant === "ghost" && "text-[#292524] hover:bg-[#292524]/[0.06]",
          // Sizes
          size === "default" && "h-12 px-5 rounded-[12px] text-[15px]",
          size === "sm" && "h-10 px-4 rounded-[12px] text-sm",
          size === "lg" && "h-14 px-7 rounded-[12px] text-base",
          size === "elder" && "h-16 px-8 rounded-[14px] text-xl min-h-[64px]",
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
