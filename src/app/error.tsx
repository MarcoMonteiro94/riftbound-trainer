"use client";

import { useEffect } from "react";
import { ErrorScreen } from "@/components/states/ErrorScreen";

/** Route-level render error: the root layout (and its shell) stays mounted. */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return <ErrorScreen reset={reset} />;
}
