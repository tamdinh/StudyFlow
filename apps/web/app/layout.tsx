import type { Metadata } from "next";
import type { ReactNode } from "react";
// Validates the public variables. Every page renders this layout, so a build without them fails.
import "@/lib/env/public";
import { defaultLocale, getMessages } from "@/lib/i18n";
import "./globals.css";

const { app } = getMessages();

export const metadata: Metadata = {
  title: { default: app.name, template: `%s | ${app.name}` },
  description: app.description,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={defaultLocale}>
      <body>{children}</body>
    </html>
  );
}
