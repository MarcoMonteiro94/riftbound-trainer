"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { signOutAction } from "@/app/login/actions";

export interface SignOutButtonProps {
  readonly className?: string | undefined;
  readonly testId?: string | undefined;
  readonly redirectTo?: string | undefined;
}

/** Botão de logout (sidebar e tela de conta): encerra a sessão no servidor. */
export function SignOutButton({ className, testId = "sign-out", redirectTo }: SignOutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onClick() {
    if (pending) return;
    setPending(true);
    try {
      await signOutAction();
    } catch {
      // The cookies are cleared server-side even if the network call fails.
    }
    setPending(false);
    if (redirectTo) router.replace(redirectTo);
    router.refresh();
  }

  return (
    <button
      type="button"
      className={className}
      data-testid={testId}
      disabled={pending}
      aria-busy={pending ? true : undefined}
      onClick={() => void onClick()}
    >
      <LogOut aria-hidden="true" size={15} strokeWidth={1.8} />
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
