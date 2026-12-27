"use client";
import ProtectedModule from "@/components/common/ProtectedModule";
import CompanyTypeGuard from "@/components/common/CompanyTypeGuard";
import Manufacturing from "@/components/manufacturing/Manufacturing";

export default function ManufacturingPage() {
  return (
    <ProtectedModule module="boms">
      <CompanyTypeGuard>
        <Manufacturing />
      </CompanyTypeGuard>
    </ProtectedModule>
  );
}
