import * as React from "react";
import { cn } from "@/lib/utils";

const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-[16px] border border-[#292524]/10 bg-[#FFF0DF] text-[#292524] p-5 md:p-6 cream-transition",
        className
      )}
      {...props}
    />
  )
);
Card.displayName = "Card";

export { Card };
