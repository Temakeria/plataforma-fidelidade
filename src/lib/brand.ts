// Identidade visual: a PLATAFORMA tem um visual neutro; cada EMPRESA pode ter o seu
// (logo e 3 cores). Cartões herdam a marca da empresa, salvo quando o cartão define a própria.

export interface Brand {
  accent?: string; dark?: string; light?: string;
  logoUrl?: string;      // logo para fundo escuro
  logoDarkUrl?: string;  // logo para fundo claro
  iconUrl?: string;
}

/** Visual neutro enquanto a plataforma não tem nome e marca definitivos. */
export const PLATFORM = {
  name: process.env.NEXT_PUBLIC_PLATFORM_NAME || "Fidelidade",
  accent: "#0E8C6E",
  dark: "#1C2230",
  light: "#F1F3F6",
};

const HEX = /^#[0-9a-f]{6}$/i;
export const validHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

export function resolveBrand(b?: Brand | null) {
  return {
    accent: validHex(b?.accent) ? b!.accent! : PLATFORM.accent,
    dark: validHex(b?.dark) ? b!.dark! : PLATFORM.dark,
    light: validHex(b?.light) ? b!.light! : PLATFORM.light,
    logoUrl: b?.logoUrl || "",
    logoDarkUrl: b?.logoDarkUrl || "",
    iconUrl: b?.iconUrl || "",
  };
}

export function isLight(hex: string): boolean {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16);
  if (Number.isNaN(n)) return false;
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.6;
}

/** Logo que aparece bem sobre o fundo dado; null = mostrar o nome em texto. */
export function logoFor(b: Brand | null | undefined, background: string): string | null {
  return isLight(background) ? b?.logoDarkUrl || null : b?.logoUrl || null;
}

/** Variáveis CSS da marca, para aplicar no painel, scanner e páginas do cliente. */
export function brandVars(b?: Brand | null): Record<string, string> {
  const r = resolveBrand(b);
  return { "--accent": r.accent, "--dark": r.dark, "--light": r.light, "--on-accent": isLight(r.accent) ? r.dark : "#fff" };
}
