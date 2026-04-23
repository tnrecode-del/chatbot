"use client";

import { Languages, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function HeaderActions() {
  const { setTheme, resolvedTheme } = useTheme();
  const { locale, toggleLocale, t } = useI18n();

  // Avoid hydration mismatch: theme is only known on the client.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const isDark = mounted && resolvedTheme === "dark";
  const themeLabel = isDark
    ? t("header.toggleTheme.toLight")
    : t("header.toggleTheme.toDark");

  return (
    <div className="ml-auto flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={t("header.toggleLanguage")}
            className="h-8 gap-1 px-2 text-muted-foreground hover:text-foreground"
            data-testid="locale-toggle"
            onClick={toggleLocale}
            variant="ghost"
          >
            <Languages className="size-4" />
            <span
              aria-hidden="true"
              className="font-medium text-[11px] uppercase tracking-wide"
            >
              {locale}
            </span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {t("header.toggleLanguage")}
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={themeLabel}
            className="text-muted-foreground hover:text-foreground"
            data-testid="theme-toggle"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            size="icon-sm"
            variant="ghost"
          >
            {mounted && isDark ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{themeLabel}</TooltipContent>
      </Tooltip>
    </div>
  );
}
