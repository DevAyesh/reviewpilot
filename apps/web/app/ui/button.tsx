import { cva } from "class-variance-authority";
import { twMerge } from "tailwind-merge";
import { clsx, type ClassValue } from "clsx";
import type { ComponentProps } from "react";
export const cn = (...a: ClassValue[]) => twMerge(clsx(a));
export const buttonVariants = cva(
  "inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "bg-indigo-700 text-white hover:bg-indigo-600 dark:bg-indigo-400 dark:text-slate-950 dark:hover:bg-indigo-300",
        outline:
          "border border-slate-300 bg-transparent hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({ className, ...props }: ComponentProps<"button">) {
  return <button className={cn(buttonVariants(), className)} {...props} />;
}
