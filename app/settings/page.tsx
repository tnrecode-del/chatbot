import { redirect } from "next/navigation";
import { auth } from "@/app/(auth)/auth";
import { SettingsShell } from "@/components/chat/settings/settings-shell";

export const metadata = {
  title: "Settings — saas.ai",
};

export default async function SettingsPage() {
  const session = await auth();
  if (!session?.user || session.user.type !== "regular") {
    redirect("/");
  }
  return <SettingsShell />;
}
