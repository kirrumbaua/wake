import { cn } from "@/lib/utils";

interface WakeMarkProps {
  className?: string;
  size?: number;
}

export function WakeMark({ className, size = 22 }: WakeMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <polygon points="12,30 88,8 88,26 12,44" fill="#1a1a18" />
      <polygon points="12,56 88,74 88,92 12,70" fill="#1a1a18" />
      <rect x="50" y="43" width="38" height="14" rx="1" fill="#d9481e" />
    </svg>
  );
}

interface WakeLockupProps {
  className?: string;
  markSize?: number;
}

export function WakeLockup({ className, markSize = 22 }: WakeLockupProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <WakeMark size={markSize} />
      <span className="font-sans text-[17px] font-semibold leading-none tracking-[-0.03em] text-foreground">
        Wake
      </span>
    </span>
  );
}
