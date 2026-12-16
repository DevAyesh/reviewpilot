import type { ComponentProps } from "react";

export function buttonVariants({
  variant = "default",
}: { variant?: "default" | "outline" } = {}) {
  return variant === "outline" ? "button button-outline" : "button";
}

export function Button({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      className={[buttonVariants(), className].filter(Boolean).join(" ")}
      {...props}
    />
  );
}
