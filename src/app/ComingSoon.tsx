import { Hammer } from "lucide-react";
import { EmptyState } from "@/components/ui";

export function ComingSoon({ title, text }: { title: string; text: string }) {
  return (
    <EmptyState icon={<Hammer size={32} />} title={`${title}: coming next`}>
      {text}
    </EmptyState>
  );
}
