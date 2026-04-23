"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useActionState, useEffect, useState } from "react";
import { AuthForm } from "@/components/chat/auth-form";
import { SubmitButton } from "@/components/chat/submit-button";
import { toast } from "@/components/chat/toast";
import { useI18n } from "@/components/i18n-provider";
import { type RegisterActionState, register } from "../actions";

export default function Page() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [isSuccessful, setIsSuccessful] = useState(false);
  const { t } = useI18n();

  const [state, formAction] = useActionState<RegisterActionState, FormData>(
    register,
    { status: "idle" }
  );

  const { update: updateSession } = useSession();

  // biome-ignore lint/correctness/useExhaustiveDependencies: router and updateSession are stable refs
  useEffect(() => {
    if (state.status === "user_exists") {
      toast({ type: "error", description: t("auth.register.userExists") });
    } else if (state.status === "failed") {
      toast({ type: "error", description: t("auth.register.failed") });
    } else if (state.status === "invalid_data") {
      toast({ type: "error", description: t("auth.register.invalidData") });
    } else if (state.status === "success") {
      toast({ type: "success", description: t("auth.register.success") });
      setIsSuccessful(true);
      updateSession();
      router.refresh();
    }
  }, [state.status, t]);

  const handleSubmit = (formData: FormData) => {
    setEmail(formData.get("email") as string);
    formAction(formData);
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t("auth.register.title")}
      </h1>
      <p className="text-sm text-muted-foreground">
        {t("auth.register.subtitle")}
      </p>
      <AuthForm action={handleSubmit} defaultEmail={email}>
        <SubmitButton isSuccessful={isSuccessful}>
          {t("auth.register.submit")}
        </SubmitButton>
        <p className="text-center text-[13px] text-muted-foreground">
          {t("auth.register.haveAccount")}
          <Link
            className="text-foreground underline-offset-4 hover:underline"
            href="/login"
          >
            {t("auth.register.signInLink")}
          </Link>
        </p>
      </AuthForm>
    </>
  );
}
