import { Loader2 } from "lucide-react";
import Link from "next/link";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import { useI18n } from "@/components/i18n-provider";
import { useChatVisibility } from "@/hooks/use-chat-visibility";
import type { Chat } from "@/lib/db/schema";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "../ui/sidebar";
import {
  CheckCircleFillIcon,
  GlobeIcon,
  LockIcon,
  MoreHorizontalIcon,
  PencilEditIcon,
  ShareIcon,
  TrashIcon,
} from "./icons";
import type { ChatHistory } from "./sidebar-history";
import { getChatHistoryPaginationKey } from "./sidebar-history";

const PureChatItem = ({
  chat,
  isActive,
  isDeleting,
  onDelete,
  setOpenMobile,
}: {
  chat: Chat;
  isActive: boolean;
  isDeleting: boolean;
  onDelete: (chatId: string) => void;
  setOpenMobile: (open: boolean) => void;
}) => {
  const { visibilityType, setVisibilityType } = useChatVisibility({
    chatId: chat.id,
    initialVisibilityType: chat.visibility,
  });
  const { mutate } = useSWRConfig();
  const { t } = useI18n();

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(chat.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isRenaming) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isRenaming]);

  // If the chat title changes externally (server generated it, another tab
  // edited it) while we're not actively editing, keep the draft in sync.
  useEffect(() => {
    if (!isRenaming) {
      setDraftTitle(chat.title);
    }
  }, [chat.title, isRenaming]);

  const commitRename = useCallback(async () => {
    const next = draftTitle.trim();
    setIsRenaming(false);
    if (!next || next === chat.title) {
      setDraftTitle(chat.title);
      return;
    }

    // Optimistically update every page in the paginated history cache so
    // the sidebar reflects the change immediately.
    const key = unstable_serialize(getChatHistoryPaginationKey);
    await mutate<ChatHistory[]>(
      key,
      (pages) =>
        pages?.map((page) => ({
          ...page,
          chats: page.chats.map((c) =>
            c.id === chat.id ? { ...c, title: next } : c
          ),
        })),
      { revalidate: false }
    );

    try {
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chat`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: chat.id, title: next }),
        }
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(
          payload.message ?? payload.error ?? t("historyItem.renameFailed")
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("historyItem.renameFailed")
      );
      await mutate(key);
    }
  }, [chat.id, chat.title, draftTitle, mutate]);

  const cancelRename = useCallback(() => {
    setIsRenaming(false);
    setDraftTitle(chat.title);
  }, [chat.title]);

  // The row renders in three distinct modes, each mutually exclusive so
  // that state changes are visually unambiguous:
  //   • renaming — inline text input replaces the title/link
  //   • deleting — a non-interactive row with spinner + strikethrough title
  //   • default — link + kebab menu
  if (isDeleting) {
    return (
      <SidebarMenuItem>
        <div
          aria-busy
          className="flex h-8 w-full items-center gap-2 px-2 text-[13px] text-sidebar-foreground/50"
          role="status"
        >
          <Loader2
            aria-hidden
            className="size-3.5 shrink-0 animate-spin text-sidebar-foreground/70"
          />
          <span className="truncate line-through">{chat.title}</span>
          <span className="sr-only">{t("history.deletingSr")}</span>
        </div>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      {isRenaming ? (
        <div className="flex h-8 items-center px-2">
          <input
            aria-label={t("historyItem.renameAriaLabel")}
            className="w-full rounded-md border border-sidebar-border bg-sidebar-accent px-1.5 py-0.5 text-[13px] text-sidebar-foreground outline-none ring-1 ring-sidebar-ring/40"
            onBlur={() => {
              void commitRename();
            }}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelRename();
              }
            }}
            ref={inputRef}
            value={draftTitle}
          />
        </div>
      ) : (
        <SidebarMenuButton
          asChild
          className="h-8 rounded-none text-[13px] text-sidebar-foreground/50 transition-all duration-150 hover:bg-transparent hover:text-sidebar-foreground data-active:bg-transparent data-active:font-normal data-active:text-sidebar-foreground/50 data-[active=true]:text-sidebar-foreground data-[active=true]:font-medium data-[active=true]:border-b data-[active=true]:border-dashed data-[active=true]:border-sidebar-foreground/50"
          isActive={isActive}
        >
          <Link
            href={`/chat/${chat.id}`}
            onClick={() => setOpenMobile(false)}
            onDoubleClick={(e) => {
              e.preventDefault();
              setIsRenaming(true);
            }}
          >
            <span className="truncate">{chat.title}</span>
          </Link>
        </SidebarMenuButton>
      )}

      {!isRenaming && (
        <DropdownMenu modal={true}>
          <DropdownMenuTrigger asChild>
            <SidebarMenuAction
              className="mr-0.5 rounded-md text-sidebar-foreground/50 ring-0 transition-colors duration-150 focus-visible:ring-0 hover:text-sidebar-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              showOnHover={!isActive}
            >
              <MoreHorizontalIcon />
              <span className="sr-only">{t("historyItem.more")}</span>
            </SidebarMenuAction>
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" side="bottom">
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => setIsRenaming(true)}
            >
              <PencilEditIcon />
              <span>{t("historyItem.rename")}</span>
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="cursor-pointer">
                <ShareIcon />
                <span>{t("historyItem.share")}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent>
                  <DropdownMenuItem
                    className="cursor-pointer flex-row justify-between"
                    onClick={() => {
                      setVisibilityType("private");
                    }}
                  >
                    <div className="flex flex-row items-center gap-2">
                      <LockIcon size={12} />
                      <span>{t("visibility.private")}</span>
                    </div>
                    {visibilityType === "private" ? (
                      <CheckCircleFillIcon />
                    ) : null}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="cursor-pointer flex-row justify-between"
                    onClick={() => {
                      setVisibilityType("public");
                    }}
                  >
                    <div className="flex flex-row items-center gap-2">
                      <GlobeIcon />
                      <span>{t("visibility.public")}</span>
                    </div>
                    {visibilityType === "public" ? (
                      <CheckCircleFillIcon />
                    ) : null}
                  </DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>

            <DropdownMenuItem
              onSelect={() => onDelete(chat.id)}
              variant="destructive"
            >
              <TrashIcon />
              <span>{t("historyItem.delete")}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SidebarMenuItem>
  );
};

export const ChatItem = memo(PureChatItem, (prevProps, nextProps) => {
  if (prevProps.isActive !== nextProps.isActive) {
    return false;
  }
  if (prevProps.isDeleting !== nextProps.isDeleting) {
    return false;
  }
  if (prevProps.chat.title !== nextProps.chat.title) {
    return false;
  }
  return true;
});
