import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { cookies } from "next/headers";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { THEME_COOKIE, parseTheme, themeAttributes } from "@/lib/theme";

import "./globals.css";
import "./glass.css";

export const metadata: Metadata = {
  title: { default: "HookRelay", template: "%s · HookRelay" },
  description: "Webhook delivery dashboard",
  icons: { icon: "/brand/logo-icon.svg" },
  // The dashboard is a private operator tool.
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const { className, ...attrs } = themeAttributes(theme);
  return (
    <html lang="en" className={`${className} ${GeistSans.variable} ${GeistMono.variable} h-full`} {...attrs}>
      <body className="min-h-full">
        <TooltipProvider delay={300}>{children}</TooltipProvider>
        <Toaster position="bottom-right" theme={theme} />
      </body>
    </html>
  );
}
