"use client";

import { useEffect, useState } from "react";
import { FeedbackButton } from "@/components/FeedbackButton";

export function LoginForm({ nextPath, hasError, enabled }: {
  nextPath: string; hasError: boolean; enabled: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(hasError);
  useEffect(() => {
    // A restored native POST form may still have its submit button disabled.
    const restore = () => setPending(false);
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  return <form action={`/api/auth/login?next=${encodeURIComponent(nextPath)}`} className="loginForm" method="post"
    onSubmit={event => {
      if (pending) event.preventDefault();
      else setPending(true);
    }}>
    <label>
      <span>密码</span>
      <input autoComplete="current-password" name="password" required type="password"
        aria-invalid={invalid || undefined} aria-describedby={invalid ? "login-error" : undefined}
        onInput={() => setInvalid(false)} />
    </label>
    {invalid && <p id="login-error" className="loginError" role="alert">密码错误，请重新输入。</p>}
    {!enabled && <p className="loginHint">当前环境未启用密码登录。</p>}
    <FeedbackButton className="ui-button-primary" type="submit" pending={pending} pendingLabel="正在登录…">登录</FeedbackButton>
  </form>;
}
