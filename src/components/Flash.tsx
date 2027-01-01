import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { FlashMessage } from "@/lib/types";

export default function Flash({ flash }: { flash: FlashMessage | null }) {
  if (!flash) return null;
  const Icon =
    flash.type === "success" ? CircleCheck : flash.type === "error" ? CircleAlert : Info;
  return (
    <div className={`flash flash-${flash.type} mb-6 fade-up`} role={flash.type === "error" ? "alert" : "status"}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <span>{flash.message}</span>
    </div>
  );
}
