"use client"

import * as React from "react"
import { PanelLeftIcon } from "lucide-react"
import { cn } from "../../lib/utils"
import { Button } from "./button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./sheet"
import { useSidebar } from "./sidebar-provider"

const SIDEBAR_WIDTH_MOBILE = "18rem"

type SidebarCollapsibleMode = "offcanvas" | "icon" | "none"

const SidebarCollapsibleContext = React.createContext<SidebarCollapsibleMode>("icon")

function useSidebarCollapsible(): SidebarCollapsibleMode {
  return React.useContext(SidebarCollapsibleContext)
}

function Sidebar({
  side = "left",
  variant = "sidebar",
  collapsible = "offcanvas",
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "left" | "right"
  variant?: "sidebar" | "floating" | "inset"
  collapsible?: "offcanvas" | "icon" | "none"
}) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar()

  if (collapsible === "none") {
    return (
      <div
        data-slot="sidebar"
        className={cn(
          "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
          className
        )}
        {...props}
      >
        {children}
      </div>
    )
  }

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
        <SheetContent
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          className="w-(--sidebar-width) max-w-full bg-surface"
          style={
            {
              "--sidebar-width": SIDEBAR_WIDTH_MOBILE,
            } as React.CSSProperties
          }
          side={side}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>工作区导航</SheetTitle>
            <SheetDescription>选择版本或浏览本地项目。</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  const isOffcanvasCollapsed = state === "collapsed" && collapsible === "offcanvas"

  return (
    <SidebarCollapsibleContext.Provider value={collapsible}>
      <div
        className="group peer hidden text-sidebar-foreground md:block"
        data-state={state}
        data-collapsible={state === "collapsed" ? collapsible : ""}
        data-variant={variant}
        data-side={side}
        data-slot="sidebar"
      >
        {/* This is what handles the sidebar gap on desktop */}
        <div
          data-slot="sidebar-gap"
          className={cn(
            "relative w-(--sidebar-width) bg-transparent transition-[width] duration-220 ease-[var(--ease-workspace)] motion-reduce:transition-none",
            "group-data-[collapsible=offcanvas]:w-0",
            "group-data-[side=right]:rotate-180",
            variant === "floating"
              ? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
              : "group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
          )}
        />
        <div
          data-slot="sidebar-container"
          aria-hidden={isOffcanvasCollapsed || undefined}
          inert={isOffcanvasCollapsed || undefined}
          className={cn(
            "fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[transform,translate,width] duration-220 ease-[var(--ease-workspace)] motion-reduce:transition-none md:flex",
            "group-data-[collapsible=offcanvas]:pointer-events-none",
            side === "left"
              ? "left-0 group-data-[collapsible=offcanvas]:-translate-x-full"
              : "right-0 group-data-[collapsible=offcanvas]:translate-x-full",
            // Adjust the padding for floating and inset variants.
            variant === "floating"
              ? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
              : variant === "inset"
                ? "group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
                : "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
            className
          )}
          {...props}
        >
          <div
            data-sidebar="sidebar"
            data-slot="sidebar-inner"
            className={cn(
              "flex h-full w-full flex-col",
              variant === "inset" ? "bg-transparent" : "bg-sidebar"
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </SidebarCollapsibleContext.Provider>
  )
}

function SidebarTrigger({
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { toggleSidebar } = useSidebar()

  return (
    <Button
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon"
      className={className}
      onClick={(event) => {
        onClick?.(event)
        toggleSidebar()
      }}
      {...props}
    >
      <PanelLeftIcon aria-hidden="true" className="size-4" />
      <span className="sr-only">切换侧栏</span>
    </Button>
  )
}


function SidebarInset({ className, ...props }: React.ComponentProps<"main">) {
  return (
    <main
      data-slot="sidebar-inset"
      className={cn(
        "relative flex w-full flex-1 flex-col bg-background",
        className
      )}
      {...props}
    />
  )
}


export { Sidebar, SidebarInset, SidebarTrigger, useSidebarCollapsible }
