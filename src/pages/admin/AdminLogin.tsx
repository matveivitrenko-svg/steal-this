import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Logo } from '../../components/Logo';
import { useAuth } from '../../context/AuthContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { ApiError } from '../../lib/api';

export default function AdminLogin() {
  usePageTitle('Вход в панель управления');
  const { user, checking, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const fromState = (location.state as { from?: string } | null)?.from;
  const from = fromState && fromState.startsWith('/admin') ? fromState : '/admin';

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!checking && user) return <Navigate to={from} replace />;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (!username.trim() || !password) {
      setError('Введите логин и пароль.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await login(username, password);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Не удалось войти. Попробуйте ещё раз.');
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
            Internal
          </p>
          <blockquote>
            Хорошие вещи
            <br />
            не залёживаются<span className="text-accent">.</span>
          </blockquote>
          <p className="login__quote-sub">
            Витрина, наличие и заказы — всё в одном закрытом разделе.
          </p>
        </div>
        <div className="login__visual-foot">
          <span>© {new Date().getFullYear()} STEAL this.</span>
          <span>Панель управления</span>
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
            Закрытый раздел
          </p>
          <h1 className="login__title">Вход для владельца</h1>
          <p className="login__lead">
            Управляйте товарами, фотографиями, категориями и заказами. Доступ только для
            администратора магазина.
          </p>

          {error && (
            <div className="alert alert--error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <label className="field">
            <span className="field__label">Логин</span>
            <span className="input-wrap">
              <User size={18} aria-hidden="true" />
              <input
                id="admin-username"
                name="username"
                className="input"
                type="text"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="admin"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                autoFocus
                disabled={submitting}
              />
            </span>
          </label>

          <label className="field">
            <span className="field__label">Пароль</span>
            <span className="input-wrap">
              <Lock size={18} aria-hidden="true" />
              <input
                id="admin-password"
                name="password"
                className="input input--with-action"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••••••"
                autoComplete="current-password"
                disabled={submitting}
              />
              <button
                type="button"
                className="input-wrap__action"
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                onClick={() => setShowPassword((value) => !value)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </span>
          </label>

          <button
            type="submit"
            className="btn btn--dark btn--lg login__submit"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 size={18} className="spin" aria-hidden="true" />
                Проверяем…
              </>
            ) : (
              <>
                Войти в панель
                <ArrowRight size={18} aria-hidden="true" />
              </>
            )}
          </button>

          <p className="login__reset-link">
            Уже получили одноразовую ссылку? <Link to="/admin/reset-password">Сбросить пароль</Link>
          </p>

          <div className="login__meta">
            <span>
              <ShieldCheck size={15} aria-hidden="true" />
              Защищённая сессия
            </span>
            <Link to="/">
              <ArrowLeft size={15} aria-hidden="true" />
              Вернуться на сайт
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
