"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useActionState, useEffect, useState } from "react";

import { AuthForm } from "@/components/chat/auth-form";
import { SubmitButton } from "@/components/chat/submit-button";
import { toast } from "@/components/chat/toast";
import { useI18n } from "@/components/i18n-provider";
import { type LoginActionState, login } from "../actions";

export default function Page() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [isSuccessful, setIsSuccessful] = useState(false);
  const { t } = useI18n();

  const [state, formAction] = useActionState<LoginActionState, FormData>(
    login,
    { status: "idle" }
  );

  const { update: updateSession } = useSession();

  // biome-ignore lint/correctness/useExhaustiveDependencies: router and updateSession are stable refs
  useEffect(() => {
    if (state.status === "failed") {
      toast({ type: "error", description: t("auth.login.invalidCredentials") });
    } else if (state.status === "invalid_data") {
      toast({ type: "error", description: t("auth.login.invalidData") });
    } else if (state.status === "success") {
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
        {t("auth.login.title")}
      </h1>
      <p className="text-sm text-muted-foreground">
        {t("auth.login.subtitle")}
      </p>
      <AuthForm action={handleSubmit} defaultEmail={email}>
        <SubmitButton isSuccessful={isSuccessful}>
          {t("auth.login.submit")}
        </SubmitButton>
        <p className="text-center text-[13px] text-muted-foreground">
          {t("auth.login.noAccount")}
          <Link
            className="text-foreground underline-offset-4 hover:underline"
            href="/register"
          >
            {t("auth.login.signUpLink")}
          </Link>
        </p>
      </AuthForm>
    </>
  );
}
