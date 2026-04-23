"use client";

import { motion } from "framer-motion";
import { SparklesIcon } from "lucide-react";

type Props = {
  label: string;
  mode: "generating" | "editing";
};

export function ScreenGenerationLoader({ label, mode }: Props) {
  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-background">
      <BackgroundGrid />
      <SweepGradient />

      <div className="relative z-10 flex w-full min-w-0 max-w-[520px] flex-col items-center gap-5 px-4 sm:px-6">
        <Wireframe />
        <StatusPill label={label} mode={mode} />
      </div>
    </div>
  );
}

function BackgroundGrid() {
  return (
    <div
      aria-hidden
      className="absolute inset-0 opacity-[0.35] [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--foreground)_6%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--foreground)_6%,transparent)_1px,transparent_1px)] [background-size:32px_32px]"
      style={{
        maskImage:
          "radial-gradient(ellipse at center, black 40%, transparent 75%)",
        WebkitMaskImage:
          "radial-gradient(ellipse at center, black 40%, transparent 75%)",
      }}
    />
  );
}

function SweepGradient() {
  return (
    <motion.div
      aria-hidden
      animate={{ x: ["-40%", "140%"] }}
      className="pointer-events-none absolute inset-y-0 w-[45%] bg-gradient-to-r from-transparent via-sky-500/15 to-transparent blur-3xl"
      transition={{ duration: 3.6, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

function Wireframe() {
  return (
    <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-border/40 bg-muted/20 p-4 shadow-sm backdrop-blur-sm sm:p-5">
      <Shimmer />
      <NavBar />
      <HeroBlock />
      <CardGrid />
    </div>
  );
}

function Shimmer() {
  return (
    <motion.div
      aria-hidden
      animate={{ x: ["-120%", "220%"] }}
      className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-foreground/[0.08] to-transparent"
      transition={{ duration: 2.2, repeat: Infinity, ease: "linear" }}
    />
  );
}

function NavBar() {
  return (
    <div className="flex items-center justify-between">
      <PulseBar delay={0} width="w-20" />
      <div className="flex items-center gap-3">
        <PulseBar delay={0.15} width="w-10" />
        <PulseBar delay={0.3} width="w-10" />
        <PulseBar delay={0.45} width="w-16" />
      </div>
    </div>
  );
}

function HeroBlock() {
  return (
    <div className="mt-5 space-y-3">
      <PulseBar delay={0.1} height="h-6" width="w-4/5" />
      <PulseBar delay={0.25} height="h-6" width="w-3/5" />
      <PulseBar delay={0.4} height="h-4" width="w-full" />
      <PulseBar delay={0.55} height="h-4" width="w-5/6" />
      <div className="flex gap-2 pt-2">
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          className="h-9 w-28 rounded-md bg-sky-500/60"
          transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
        />
        <PulseBar delay={0.7} height="h-9" width="w-24" />
      </div>
    </div>
  );
}

function CardGrid() {
  return (
    <div className="mt-5 grid grid-cols-3 gap-3">
      {[0, 1, 2].map((i) => (
        <motion.div
          animate={{ opacity: [0.4, 0.9, 0.4] }}
          className="aspect-[4/3] rounded-md bg-muted-foreground/10"
          key={i}
          transition={{
            duration: 1.8,
            repeat: Infinity,
            ease: "easeInOut",
            delay: i * 0.18,
          }}
        />
      ))}
    </div>
  );
}

function PulseBar({
  delay = 0,
  height = "h-3",
  width,
}: {
  delay?: number;
  height?: string;
  width: string;
}) {
  return (
    <motion.div
      animate={{ opacity: [0.35, 0.85, 0.35] }}
      className={`${height} ${width} rounded-md bg-muted-foreground/15`}
      transition={{
        duration: 1.8,
        repeat: Infinity,
        ease: "easeInOut",
        delay,
      }}
    />
  );
}

function StatusPill({ label, mode }: Props) {
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className="flex min-w-0 max-w-full items-center gap-2 rounded-full border border-border/50 bg-background/80 px-3.5 py-1.5 text-[12px] text-muted-foreground shadow-sm backdrop-blur"
      initial={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
    >
      <motion.span
        animate={{ rotate: 360 }}
        className="flex size-3.5 shrink-0 items-center justify-center text-sky-500"
        transition={{ duration: 2.4, repeat: Infinity, ease: "linear" }}
      >
        <SparklesIcon className="size-3.5" />
      </motion.span>
      <span className="min-w-0 flex-1 truncate font-medium text-foreground/80">
        {label}
      </span>
      <span className="shrink-0 text-muted-foreground/70">
        {mode === "editing" ? "• refining" : "• 60–120s"}
      </span>
    </motion.div>
  );
}
