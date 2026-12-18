import type { Metadata } from "next";
import { Noto_Sans_Georgian } from "next/font/google";
import "./globals.css";

const notoGeorgian = Noto_Sans_Georgian({
  variable: "--font-georgian",
  subsets: ["georgian", "latin"],
});

export const metadata: Metadata = {
  title: "ფსიქოლოგიური პირველადი დახმარება | Psychological First Aid",
  description:
    "არაკლინიკური AI პროტოტიპი ფსიქოლოგიური პირველადი დახმარებისთვის. Non-clinical AI prototype for psychological first aid.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ka" className={`${notoGeorgian.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
