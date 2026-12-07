import * as React from "react";
import { cn } from "@/lib/utils";

const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-[24px] border border-[#EADBCF] bg-white text-[#2B2623] shadow-[0_20px_50px_-12px_rgba(90,50,30,0.08)] p-5 md:p-6 medical-transition",
        className
      )}
      {...props}
    />
  )
);
Card.displayName = "Card";

export { Card };
