import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { usePageTitle } from '../../hooks/usePageTitle';
import { api, ApiError } from '../../lib/api';
import { cx, formatCount } from '../../lib/format';
import type { Category } from '../../types';

export default function AdminCategories() {
  usePageTitle('Категории · Админ-панель');
  const { categories, products, refreshStore } = useStore();
  const { showToast } = useToast();

  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<number | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    void refreshStore({ silent: true });
  }, [refreshStore]);

  useEffect(() => {
    if (editingId !== null) {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }
  }, [editingId]);

  const sorted = useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [categories],
  );
  const emptyCount = categories.filter((category) => category.productCount === 0).length;

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;
    const name = newName.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 40) {
      setCreateError('Название должно быть от 2 до 40 символов.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await api<{ category: Category }>('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setNewName('');
      await refreshStore({ silent: true });
      showToast(`Категория «${name}» создана`, { variant: 'success' });
    } catch (error) {
      if (error instanceof ApiError) {
        setCreateError(error.fields?.name ?? error.message);
      } else {
        setCreateError('Не удалось создать категорию.');
      }
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (category: Category) => {
    if (savingId !== null || deleting) return;
    setEditingId(category.id);
    setEditName(category.name);
    setEditError(null);
  };

  const cancelEdit = () => {
    if (savingId !== null) return;
    setEditingId(null);
    setEditName('');
    setEditError(null);
  };

  const saveEdit = async (category: Category) => {
    if (savingId !== null) return;
    const name = editName.trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 40) {
      setEditError('Название должно быть от 2 до 40 символов.');
      return;
    }
    if (name === category.name) {
      cancelEdit();
      return;
    }
    setSavingId(category.id);
    setEditError(null);
    try {
      await api(`/api/admin/categories/${category.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      });
      await refreshStore({ silent: true });
      setEditingId(null);
      setEditName('');
      showToast('Название категории обновлено', { variant: 'success' });
    } catch (error) {
      if (error instanceof ApiError) {
        setEditError(error.fields?.name ?? error.message);
      } else {
        setEditError('Не удалось сохранить изменения.');
      }
    } finally {
      setSavingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/api/admin/categories/${deleteTarget.id}`, { method: 'DELETE' });
      const name = deleteTarget.name;
      setDeleteTarget(null);
      await refreshStore({ silent: true });
      showToast(`Категория «${name}» удалена`, { variant: 'success' });
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Не удалось удалить категорию.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="admin-eyebrow">Структура каталога</p>
          <h1 className="admin-title">
            Категории <span className="admin-title__count">{categories.length}</span>
          </h1>
          <p className="admin-subtitle">
            Группируйте товары по категориям — они используются в фильтрах каталога, меню и поиске.
          </p>
        </div>
      </header>

      <div className="admin-cat-grid">
        <div className="admin-card admin-cat-create">
          <div className="panel__head">
            <h2>Новая категория</h2>
          </div>
          <form className="panel__body" onSubmit={handleCreate} noValidate>
            <label className={cx('field', createError && 'has-error')}>
              <span className="field__label">Название</span>
              <div className="input-action-row">
                <input
                  className="input"
                  type="text"
                  value={newName}
                  onChange={(event) => {
                    setNewName(event.target.value);
                    setCreateError(null);
                  }}
                  placeholder="Например, Шорты"
                  maxLength={60}
                  disabled={creating}
                  aria-invalid={Boolean(createError)}
                />
                <button
                  type="submit"
                  className="btn btn--dark"
                  disabled={creating || !newName.trim()}
                >
                  {creating ? (
                    <Loader2 size={17} className="spin" aria-hidden="true" />
                  ) : (
                    <Plus size={18} aria-hidden="true" />
                  )}
                  Создать
                </button>
              </div>
              {createError ? (
                <span className="field__error">{createError}</span>
              ) : (
                <span className="field__hint">От 2 до 40 символов. Названия не должны повторяться.</span>
              )}
            </label>
            <p className="admin-cat-create__note">
              <FolderPlus size={16} aria-hidden="true" />
              Новая категория сразу появится в фильтрах каталога и в форме добавления товара.
            </p>
          </form>
        </div>

        <div className="admin-card admin-cat-list-card">
          <div className="panel__head">
            <h2>Все категории</h2>
            <span>
              {formatCount(categories.length, ['категория', 'категории', 'категорий'])} ·{' '}
              {emptyCount === 0 ? 'все с товарами' : `${emptyCount} пустых`}
            </span>
          </div>

          {sorted.length === 0 ? (
            <div className="admin-empty">
              <Tags size={28} aria-hidden="true" />
              <h3>Категорий пока нет</h3>
              <p>Создайте первую категорию в форме слева, чтобы добавлять товары.</p>
            </div>
          ) : (
            <ul className="cat-list" data-testid="category-list">
              {sorted.map((category) => {
                const isEditing = editingId === category.id;
                const isSaving = savingId === category.id;
                const isDeleting = deleting && deleteTarget?.id === category.id;
                const productWord = formatCount(category.productCount, ['товар', 'товара', 'товаров']);
                return (
                  <li
                    key={category.id}
                    className={cx('cat-row', isEditing && 'is-editing')}
                    data-testid="category-row"
                  >
                    {isEditing ? (
                      <div className="cat-row__edit">
                        <input
                          ref={editInputRef}
                          className={cx('input', editError && 'has-error')}
                          type="text"
                          value={editName}
                          onChange={(event) => {
                            setEditName(event.target.value);
                            setEditError(null);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void saveEdit(category);
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelEdit();
                            }
                          }}
                          maxLength={60}
                          disabled={isSaving}
                          aria-label={`Новое название категории «${category.name}»`}
                          aria-invalid={Boolean(editError)}
                        />
                        <div className="cat-row__edit-actions">
                          <button
                            type="button"
                            className="btn btn--dark btn--sm"
                            onClick={() => void saveEdit(category)}
                            disabled={isSaving || !editName.trim()}
                          >
                            {isSaving ? (
                              <Loader2 size={16} className="spin" aria-hidden="true" />
                            ) : (
                              <Check size={16} aria-hidden="true" />
                            )}
                            Сохранить
                          </button>
                          <button
                            type="button"
                            className="icon-button icon-button--bordered"
                            onClick={cancelEdit}
                            disabled={isSaving}
                            aria-label="Отменить редактирование"
                          >
                            <X size={17} aria-hidden="true" />
                          </button>
                        </div>
                        {editError && (
                          <span className="field__error cat-row__edit-error">{editError}</span>
                        )}
                      </div>
                    ) : (
                      <>
                        <span className="cat-row__mark" aria-hidden="true">
                          {category.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="cat-row__info">
                          <b className="cat-row__name">{category.name}</b>
                          <span className={cx('cat-row__count', category.productCount === 0 && 'is-empty')}>
                            {productWord}
                          </span>
                        </div>
                        <div className="cat-row__actions">
                          {category.productCount > 0 ? (
                            <Link
                              to={`/catalog?cat=${category.id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="cat-row__link"
                            >
                              На витрине
                            </Link>
                          ) : (
                            <span className="tag">Пустая</span>
                          )}
                          <button
                            type="button"
                            className="icon-button icon-button--bordered"
                            onClick={() => startEdit(category)}
                            aria-label={`Переименовать категорию «${category.name}»`}
                            title="Переименовать"
                            disabled={isDeleting}
                          >
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="icon-button icon-button--bordered icon-button--danger"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(category);
                            }}
                            aria-label={`Удалить категорию «${category.name}»`}
                            title={
                              category.productCount > 0
                                ? 'Нельзя удалить, пока в категории есть товары'
                                : 'Удалить'
                            }
                            disabled={isDeleting}
                          >
                            {isDeleting ? (
                              <Loader2 size={16} className="spin" aria-hidden="true" />
                            ) : (
                              <Trash2 size={16} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="admin-hint-card">
        <RefreshCw size={18} aria-hidden="true" />
        <p>
          <b>Как это работает.</b> Переименование категории сразу обновляет её название на витрине.
          Удалить можно только пустую категорию — если в ней есть товары, сначала перенесите их в
          другую категорию в карточке товара. Всего товаров в каталоге:{' '}
          <b>{products.length}</b>.
        </p>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить категорию?"
        description={
          deleteTarget ? (
            deleteTarget.productCount > 0 ? (
              <>
                В категории <b>«{deleteTarget.name}»</b> сейчас{' '}
                {formatCount(deleteTarget.productCount, ['товар', 'товара', 'товаров'])}. Пока в ней
                есть товары, удалить категорию нельзя — сначала перенесите их в другую категорию.
              </>
            ) : (
              <>
                Категория <b>«{deleteTarget.name}»</b> пуста и будет удалена без возможности
                восстановления.
              </>
            )
          ) : null
        }
        confirmLabel={deleteTarget && deleteTarget.productCount > 0 ? 'Понятно' : 'Удалить категорию'}
        cancelLabel={deleteTarget && deleteTarget.productCount > 0 ? 'Закрыть' : 'Оставить'}
        danger={Boolean(deleteTarget && deleteTarget.productCount === 0)}
        loading={deleting}
        error={deleteError}
        onConfirm={() => {
          if (deleteTarget && deleteTarget.productCount > 0) {
            setDeleteTarget(null);
            setDeleteError(null);
          } else {
            void confirmDelete();
          }
        }}
        onCancel={() => {
          if (deleting) return;
          setDeleteTarget(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
