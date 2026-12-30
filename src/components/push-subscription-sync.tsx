"use client";

import { useEffect } from "react";
import { syncExistingPushSubscription } from "@/lib/push-client";

export function PushSubscriptionSync() {
  useEffect(() => {
    void syncExistingPushSubscription();
  }, []);
  return null;
}
