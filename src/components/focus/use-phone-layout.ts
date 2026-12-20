"use client";

import { useEffect, useState } from "react";

/** The phone/landscape chrome layout (header cell or compact bar). */
export function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(
      "(max-width: 899.98px) and (min-height: 501px), (max-height: 500px) and (min-width: 640px)",
    );
    const update = () => setPhone(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);
  return phone;
}
