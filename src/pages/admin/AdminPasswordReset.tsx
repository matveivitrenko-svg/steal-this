import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, KeyRound, Loader2, Lock } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';

export default function AdminPasswordReset() {
  usePageTitle('Сброс пароля администратора');
  const [token] = useState(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    return value;
  });
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [complete, setComplete] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!token) {
      setError('В ссылке нет токена сброса. Запросите новую одноразовую ссылку.');
      return;
    }
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      setError('Пароль должен содержать не менее 12 символов и не более 72 байт.');
      return;
    }
    if (password !== confirmation) {
      setError('Пароли не совпадают.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setComplete(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось изменить пароль. Попробуйте ещё раз.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login">
      <aside className="login__visual">
        <div className="login__visual-logo">
          <Logo light />
        </div>
        <div className="login__quote">
          <p className="eyebrow eyebrow--on-dark">
            <span>STEAL this.</span>
            Account security
          </p>
          <blockquote>
            Доступ под
            <br />
            контролем<span className="text-accent">.</span>
          </blockquote>
          <p className="login__quote-sub">Ссылка действует 15 минут и может быть использована только один раз.</p>
        </div>
        <div className="login__visual-foot">
          <span>© {new Date().getFullYear()} STEAL this.</span>
          <span>Сброс пароля</span>
        </div>
        <span className="login__deco" aria-hidden="true">
          ✳
        </span>
      </aside>

      <main className="login__panel">
        <div className="login__mobile-head">
          <Logo />
        </div>
        <form className="login__form" onSubmit={handleSubmit} noValidate>
          <p className="eyebrow">
            <span>Admin</span>
            Одноразовая ссылка
          </p>
          <h1 className="login__title">{complete ? 'Пароль изменён' : 'Задайте новый пароль'}</h1>
          <p className="login__lead">
            {complete
              ? 'Все активные сессии завершены. Теперь войдите с новым паролем.'
              : 'Используйте уникальный пароль длиной не менее 12 символов.'}
          </p>

          {error && (
            <div className="alert alert--error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {!complete && (
            <>
              <label className="field">
                <span className="field__label">Новый пароль</span>
                <span className="input-wrap">
                  <KeyRound size={18} aria-hidden="true" />
                  <input
                    className="input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={72}
                    required
                    disabled={submitting}
                  />
                </span>
              </label>
              <label className="field">
                <span className="field__label">Повторите пароль</span>
                <span className="input-wrap">
                  <Lock size={18} aria-hidden="true" />
                  <input
                    className="input"
                    type="password"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={72}
                    required
                    disabled={submitting}
                  />
                </span>
              </label>
              <button type="submit" className="btn btn--dark btn--lg login__submit" disabled={submitting || !token}>
                {submitting ? (
                  <>
                    <Loader2 size={18} className="spin" aria-hidden="true" />
                    Сохраняем…
                  </>
                ) : (
                  <>
                    Сохранить пароль
                    <ArrowRight size={18} aria-hidden="true" />
                  </>
                )}
              </button>
            </>
          )}

          <div className="login__meta">
            <Link to="/admin/login">
              <ArrowLeft size={15} aria-hidden="true" />
              Ко входу администратора
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
