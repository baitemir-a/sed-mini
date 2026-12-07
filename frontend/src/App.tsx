import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, LayoutGrid } from "lucide-react";
import { ApiError, auth, describeError } from "./api";
import type { User } from "./api";
import { Brand } from "./Brand";
import { Workspace } from "./Workspace";

const sessionKey = "sed-mini-token";

export function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem(sessionKey));
  const [user, setUser] = useState<User | null>(null);
  const [notice, setNotice] = useState("");
  const [restoreError, setRestoreError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token || user) return;
    const controller = new AbortController();
    auth.me(token, controller.signal).then(({ user }) => setUser(user)).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        sessionStorage.removeItem(sessionKey);
        setToken(null);
        setNotice("Срок сеанса истёк. Войдите снова.");
      } else {
        setRestoreError(describeError(error));
      }
    });
    return () => controller.abort();
  }, [token, user, attempt]);

  const signOut = useCallback((expired = false) => {
    sessionStorage.removeItem(sessionKey);
    setToken(null);
    setUser(null);
    setRestoreError("");
    setNotice(expired ? "Срок сеанса истёк. Войдите снова." : "");
  }, []);

  if (!token) return <AuthScreen notice={notice} onSuccess={({ user, token }) => {
    sessionStorage.setItem(sessionKey, token);
    setUser(user);
    setToken(token);
    setNotice("");
  }} />;

  if (!user) return (
    <main className="session-screen">
      <Brand />
      {restoreError ? <>
        <p className="alert" role="alert">{restoreError}</p>
        <div className="actions">
          <button className="button" onClick={() => {
            setRestoreError("");
            setAttempt((value) => value + 1);
          }}>Повторить</button>
          <button className="button secondary" onClick={() => signOut()}>Выйти</button>
        </div>
      </> : <p role="status">Проверяем сеанс…</p>}
    </main>
  );

  return <Workspace key={token} token={token} user={user} onSignOut={signOut} />;
}

function AuthScreen({ notice, onSuccess }: {
  notice: string;
  onSuccess: (session: { user: User; token: string }) => void;
}) {
  const [register, setRegister] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email")).trim();
    const password = String(data.get("password"));
    setError("");
    setPending(true);
    try {
      const session = register
        ? await auth.register(String(data.get("name")).trim(), email, password)
        : await auth.signIn(email, password);
      onSuccess(session);
    } catch (error) {
      setError(describeError(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <Brand />
        <div className="intro-content">
          <div className="intro-icon"><LayoutGrid size={27} strokeWidth={1.7} /></div>
          <h1>Рабочее пространство проектов</h1>
          <p>Создавайте проекты, отслеживайте статусы и сроки в одном месте.</p>
        </div>
      </section>
      <section className="auth-main">
        <div className="auth-card">
          <h2>{register ? "Создание аккаунта" : "Вход в систему"}</h2>
          <p className="muted">{register ? "Заполните данные для регистрации." : "Войдите, чтобы открыть свои проекты."}</p>
          {notice && !error && <p className="alert" role="status">{notice}</p>}
          {error && <p className="alert" role="alert">{error}</p>}
          <form className="auth-form" onSubmit={submit}>
            {register && <label>Имя<input name="name" autoComplete="name" placeholder="Ваше имя" maxLength={120} required /></label>}
            <label>Электронная почта<input type="email" name="email" autoComplete="email" placeholder="name@example.com" maxLength={254} required /></label>
            <div className="field">
              <label htmlFor="password">Пароль</label>
              <div className="password-control">
                <input id="password" type={passwordVisible ? "text" : "password"} name="password"
                  autoComplete={register ? "new-password" : "current-password"} placeholder={register ? "Не менее 8 символов" : "Введите пароль"}
                  minLength={8} maxLength={128} required />
                <button type="button" className="icon-button" aria-label={passwordVisible ? "Скрыть пароль" : "Показать пароль"}
                  onClick={() => setPasswordVisible(!passwordVisible)}>
                  {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <button type="submit" className="button auth-submit" disabled={pending}>
              {pending ? "Отправляем…" : register ? "Зарегистрироваться" : "Войти"}<ArrowRight size={17} />
            </button>
          </form>
          <div className="auth-switch">
            {register ? "Уже есть аккаунт?" : "Нет аккаунта?"}
            <button className="text-button" disabled={pending} onClick={() => {
              setRegister(!register);
              setPasswordVisible(false);
              setError("");
            }}>{register ? "Войти" : "Зарегистрироваться"}</button>
          </div>
        </div>
      </section>
    </main>
  );
}
