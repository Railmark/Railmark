import { cn } from '@/lib/utils'
import { ResizableHandle } from '@/components/ui/resizable'

export function GitColumnHandle({ label, className }: { label: string, className?: string }) {
  return (
    <ResizableHandle
      aria-label={label}
      className={cn("group z-10 cursor-col-resize before:absolute before:inset-y-0 before:-inset-x-1 before:content-[''] focus-visible:z-20", className)}
    >
      <span aria-hidden="true"
        className="pointer-events-none absolute h-7 w-1 rounded-full bg-muted-foreground/50 group-hover:bg-foreground group-focus-visible:bg-foreground group-data-[separator=active]:bg-foreground"
      />
    </ResizableHandle>
  )
}

export function GitRowHandle({ label }: { label: string }) {
  return (
    <ResizableHandle
      aria-label={label}
      className="group z-10 h-2.5 w-full cursor-row-resize border-t border-border bg-[var(--surface-lane)] transition-colors hover:border-t-foreground focus-visible:z-20 focus-visible:border-t-foreground data-[separator=active]:border-t-foreground"
    >
      <span aria-hidden="true"
        className="pointer-events-none absolute h-0.5 w-8 rounded-full bg-muted-foreground/45 transition-colors group-hover:bg-foreground group-focus-visible:bg-foreground group-data-[separator=active]:bg-foreground"
      />
    </ResizableHandle>
  )
}
