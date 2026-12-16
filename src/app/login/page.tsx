import type { Metadata } from "next";
import { isAuthEnabled } from "@/lib/auth";
import Image from "next/image";
import header from "@/components/PageHeader.module.css";
import { LoginForm } from "./LoginForm";
import styles from "./Login.module.css";

export const metadata: Metadata = {
  title: "登录 · Flatkey SEO"
};

type LoginPageProps = {
  searchParams: Promise<{
    error?: string;
    next?: string | string[];
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = typeof params.next === "string" && params.next.startsWith("/") && !params.next.startsWith("//") && !params.next.includes("\\") ? params.next : "/";
  const hasError = params.error === "1";

  return (
    <main className={`loginShell ${styles.shell}`}>
      <section className={`loginPanel ${styles.panel}`} aria-labelledby="login-heading">
        <div className={header.brand}>
          <Image src="/flatkey-mark.svg" alt="" width={30} height={30} unoptimized priority />
          <span className={header.wordmark}>flatkey</span>
          <span className={header.product}>SEO</span>
        </div>
        <h1 id="login-heading">登录工作台</h1>
        <LoginForm nextPath={nextPath} hasError={hasError} enabled={isAuthEnabled()} />
      </section>
    </main>
  );
}
