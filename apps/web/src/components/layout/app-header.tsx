"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const pageHeadings: Record<string, string> = {
  "/": "Dashboard",
  "/dashboard": "Dashboard",
  "/projects": "Projetos",
  "/organizations": "Organizações",
  "/observations": "Observações",
  "/users": "Usuários",
  "/search": "Busca Geral",
};

function getPageHeading(pathname: string) {
  if (pathname.startsWith("/projects/")) {
    return "Detalhes do projeto";
  }
  return pageHeadings[pathname];
}

function CurrentPageHeading() {
  const title = getPageHeading(usePathname());
  if (!title) return null;

  return (
    <div className="min-w-0">
      <h1 className="m-0 truncate text-xl font-semibold leading-6">
        {title}
      </h1>
    </div>
  );
}

export function AppHeader({
  className,
  showPageInfo = false,
}: {
  className?: string;
  showPageInfo?: boolean;
}) {
  return (
    <header
      className={cn(
        showPageInfo
          ? "flex h-[57px] shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-6 py-4 sm:px-8 lg:px-10"
          : "flex items-center justify-end",
        className,
      )}
    >
      {showPageInfo && (
        <Suspense
          fallback={
            <div
              className="h-6 min-w-0 flex-1 animate-pulse rounded bg-muted"
              aria-hidden="true"
            />
          }
        >
          <CurrentPageHeading />
        </Suspense>
      )}
      <ThemeToggle />
    </header>
  );
}
