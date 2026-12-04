import Scanner from "./Scanner";

export const metadata = {
  title: "Scanner do caixa",
  manifest: "/scanner-manifest.webmanifest",
  appleWebApp: { capable: true, title: "Scanner do caixa", statusBarStyle: "black-translucent" as const },
};

export default function ScannerPage() {
  return <Scanner />;
}
