import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Patient Pre-Diagnosis Agent",
  description:
    "Chat-based symptom triage, appointment booking, and confirmation for clinics. Reduces overcrowding by filtering minor and urgent cases.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
