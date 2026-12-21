import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://conservasartesanais.com.br"),
  title: "Conservas Artesanais — Sabor Caseiro Sem Conservantes",
  description:
    "Conservas artesanais produzidas sem conservantes, com matéria-prima de máxima qualidade e toque caseiro. Escolha seus potes, calcule o frete e finalize no Pix.",
  icons: {
    icon: "/images/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
