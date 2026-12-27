"use client";

import ProtectedModule from "@/components/common/ProtectedModule";
import SimpleLayout from "@/components/layout/SimpleLayout";
import SalesPromotionManagement from "@/components/sales-promotions/SalesPromotionManagement";

/**
 * Promotion configuration is protected by the existing sales permission until
 * a dedicated sales-promotions permission module is introduced server-side.
 */
export default function SalesPromotionsPage() {
  return (
    <ProtectedModule module="sales">
      <SimpleLayout>
        <SalesPromotionManagement />
      </SimpleLayout>
    </ProtectedModule>
  );
}
