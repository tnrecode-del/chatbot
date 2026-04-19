"use client";

import { ExternalLinkIcon, PlugIcon, UnplugIcon } from "lucide-react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  openStitchConnectModal,
  useStitchIntegration,
  useStitchProjects,
} from "@/hooks/use-stitch-integration";

const BASE = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/integrations/stitch`;

export function IntegrationsPanel() {
  const { data: status, mutate: mutateStatus } = useStitchIntegration();
  const connected = status?.connected === true;
  const { data: projectsData } = useStitchProjects(connected);
  const params = useParams<{ id?: string }>();

  const handleDisconnect = async () => {
    try {
      await fetch(BASE, { method: "DELETE" });
      await mutateStatus();
      toast.success("Stitch disconnected");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Disconnect failed");
    }
  };

  return (
    <SidebarGroup>
      <SidebarGroupLabel className="text-[11px] uppercase tracking-wider text-sidebar-foreground/50">
        Integrations
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="h-8 rounded-lg text-[13px] text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
              onClick={() =>
                connected ? handleDisconnect() : openStitchConnectModal()
              }
              tooltip={connected ? "Disconnect Stitch" : "Connect Stitch"}
            >
              {connected ? (
                <UnplugIcon className="size-4" />
              ) : (
                <PlugIcon className="size-4" />
              )}
              <span className="flex-1 truncate">Stitch</span>
              {connected && status.connected ? (
                <span className="text-[10px] text-sidebar-foreground/40">
                  {status.keyHint}
                </span>
              ) : (
                <span className="text-[10px] text-sidebar-foreground/40">
                  Connect
                </span>
              )}
            </SidebarMenuButton>
          </SidebarMenuItem>

          {connected && projectsData?.projects.length ? (
            <ProjectList
              currentChatId={params.id}
              projects={projectsData.projects}
            />
          ) : null}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function ProjectList({
  projects,
  currentChatId,
}: {
  projects: { name: string; title?: string }[];
  currentChatId: string | undefined;
}) {
  return (
    <div className="ml-5 mt-0.5 flex flex-col gap-0.5 border-l border-sidebar-border/50 pl-2 pt-1">
      {projects.slice(0, 10).map((project) => {
        const stitchId = project.name.split("/").at(-1) ?? project.name;
        const stitchUrl = `https://stitch.withgoogle.com/project/${encodeURIComponent(stitchId)}`;
        return (
          <a
            className="group flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent/30 hover:text-sidebar-foreground/80"
            href={stitchUrl}
            key={project.name}
            rel="noreferrer"
            target="_blank"
            title={project.title ?? project.name}
          >
            <span className="flex-1 truncate">
              {project.title ?? stitchId}
            </span>
            <ExternalLinkIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
          </a>
        );
      })}
      {currentChatId ? null : null}
    </div>
  );
}
