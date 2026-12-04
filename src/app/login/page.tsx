import LoginForm from "@/components/LoginForm";

export default function Login({ searchParams }: { searchParams: { next?: string } }) {
  const next = searchParams.next?.startsWith("/") && !searchParams.next.startsWith("//") ? searchParams.next : "/";
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, background: "var(--light)" }}>
      <LoginForm next={next} />
    </main>
  );
}
