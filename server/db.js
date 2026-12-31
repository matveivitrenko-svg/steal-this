import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:' && process.platform !== 'win32') {
    try {
      fs.chmodSync(dbPath, 0o600);
    } catch {
      // Some mounted filesystems do not support POSIX modes; keep startup resilient.
    }
  }
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA trusted_schema = OFF;');
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      token_hash TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price >= 0),
      description TEXT NOT NULL DEFAULT '',
      material TEXT NOT NULL DEFAULT '' CHECK (length(material) <= 500),
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      in_stock INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
      stock_status TEXT NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'on_order', 'out_of_stock')),
      is_popular INTEGER NOT NULL DEFAULT 0 CHECK (is_popular IN (0, 1)),
      sizes TEXT NOT NULL DEFAULT '[]',
      colors TEXT NOT NULL DEFAULT '[]',
      colors_input TEXT NOT NULL DEFAULT '' CHECK (length(colors_input) <= 300),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      card_filename TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      is_main INTEGER NOT NULL DEFAULT 0 CHECK (is_main IN (0, 1)),
      color TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      comment TEXT NOT NULL DEFAULT '',
      delivery_method TEXT NOT NULL CHECK (delivery_method = 'courier'),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('manager', 'crypto', 'card', 'instant', 'cash', 'transfer')),
      subtotal INTEGER NOT NULL,
      shipping INTEGER NOT NULL,
      total INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'shipped', 'done', 'cancelled')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      size TEXT,
      color TEXT,
      image_id INTEGER,
      image_url TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0)
    );

    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
    CREATE INDEX IF NOT EXISTS idx_images_product ON product_images(product_id, position);
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_password_reset_admin ON password_reset_tokens(admin_id);
  `);

  // Lightweight migrations for databases created before product colors were added.
  if (!hasColumn(db, 'products', 'colors')) {
    db.exec("ALTER TABLE products ADD COLUMN colors TEXT NOT NULL DEFAULT '[]'");
  }
  if (!hasColumn(db, 'products', 'material')) {
    db.exec("ALTER TABLE products ADD COLUMN material TEXT NOT NULL DEFAULT ''");
  }
  if (!hasColumn(db, 'products', 'colors_input')) {
    db.exec("ALTER TABLE products ADD COLUMN colors_input TEXT NOT NULL DEFAULT '' CHECK (length(colors_input) <= 300)");
  }
  if (!hasColumn(db, 'product_images', 'color')) {
    db.exec('ALTER TABLE product_images ADD COLUMN color TEXT');
  }
  // Keep the editable text representation in sync on legacy databases without
  // rewriting any existing color arrays that exceed the new form limit.
  const legacyColorRows = db.prepare('SELECT id, colors FROM products WHERE colors_input = ?').all('');
  const updateLegacyColors = db.prepare('UPDATE products SET colors_input = ? WHERE id = ?');
  for (const row of legacyColorRows) {
    try {
      const colors = JSON.parse(row.colors || '[]');
      if (!Array.isArray(colors)) continue;
      const value = colors.filter((color) => typeof color === 'string').join(', ');
      if (value.length <= 300) updateLegacyColors.run(value, row.id);
    } catch {
      // Keep invalid legacy JSON unchanged; storefront serialization already has a safe fallback.
    }
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS products_material_limit_insert
    BEFORE INSERT ON products
    WHEN length(COALESCE(NEW.material, '')) > 500
    BEGIN SELECT RAISE(ABORT, 'material exceeds 500 characters'); END;
    CREATE TRIGGER IF NOT EXISTS products_material_limit_update
    BEFORE UPDATE OF material ON products
    WHEN length(COALESCE(NEW.material, '')) > 500
    BEGIN SELECT RAISE(ABORT, 'material exceeds 500 characters'); END;
  `);
  if (!hasColumn(db, 'products', 'stock_status')) {
    db.exec(
      "ALTER TABLE products ADD COLUMN stock_status TEXT NOT NULL DEFAULT 'in_stock' CHECK (stock_status IN ('in_stock', 'on_order', 'out_of_stock'))",
    );
    // Preserve previous two-state availability: in stock stays in stock, everything else becomes out of stock.
    db.exec("UPDATE products SET stock_status = CASE WHEN in_stock = 1 THEN 'in_stock' ELSE 'out_of_stock' END");
  }
  if (!hasColumn(db, 'order_items', 'color')) {
    db.exec('ALTER TABLE order_items ADD COLUMN color TEXT');
  }
  if (!hasColumn(db, 'order_items', 'image_id')) {
    db.exec('ALTER TABLE order_items ADD COLUMN image_id INTEGER');
  }
  if (!hasColumn(db, 'order_items', 'image_url')) {
    db.exec("ALTER TABLE order_items ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
  }

  if (!db.prepare("SELECT value FROM meta WHERE key = 'catalog_categories_v2'").get()) {
    // Rename the existing category in place; if both names already exist, move
    // products to the canonical category before removing the duplicate.
    const categoryRows = db.prepare('SELECT id, name FROM categories').all();
    const oldShoes = categoryRows.find(
      (row) => row.name.trim().toLocaleLowerCase('ru-RU') === 'кроссовки',
    );
    const canonicalShoes = categoryRows.find(
      (row) => row.name.trim().toLocaleLowerCase('ru-RU') === 'обувь',
    );
    if (oldShoes && canonicalShoes) {
      db.prepare('UPDATE products SET category_id = ? WHERE category_id = ?').run(canonicalShoes.id, oldShoes.id);
      db.prepare('DELETE FROM categories WHERE id = ?').run(oldShoes.id);
    } else if (oldShoes) {
      db.prepare('UPDATE categories SET name = ? WHERE id = ?').run('Обувь', oldShoes.id);
    }
    const categoryInsert = db.prepare('INSERT OR IGNORE INTO categories (name, created_at) VALUES (?, ?)');
    const categoryNow = new Date().toISOString();
    for (const name of ['Обувь', 'Одежда', 'Аксессуары', 'Головные уборы', 'Верхняя одежда', 'Нижняя одежда', 'Носки', 'Сумки']) {
      categoryInsert.run(name, categoryNow);
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('catalog_categories_v2', '1')").run();
  }

  // Upgrade orders.payment_method CHECK constraint so current payment methods are accepted.
  // Legacy values ('instant', 'cash') stay allowed so old orders are preserved.
  const ordersTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'")
    .get();
  if (
    ordersTable &&
    typeof ordersTable.sql === 'string' &&
    !ordersTable.sql.includes("'manager'")
  ) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN;
        CREATE TABLE orders_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          number TEXT NOT NULL UNIQUE,
          customer_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          city TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          comment TEXT NOT NULL DEFAULT '',
          delivery_method TEXT NOT NULL CHECK (delivery_method = 'courier'),
          payment_method TEXT NOT NULL CHECK (payment_method IN ('manager', 'crypto', 'card', 'instant', 'cash', 'transfer')),
          subtotal INTEGER NOT NULL,
          shipping INTEGER NOT NULL,
          total INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'shipped', 'done', 'cancelled')),
          created_at TEXT NOT NULL
        );
        INSERT INTO orders_new (
          id, number, customer_name, phone, email, city, address, comment,
          delivery_method, payment_method, subtotal, shipping, total, status, created_at
        )
        SELECT
          id, number, customer_name, phone, email, city, address, comment,
          delivery_method, payment_method, subtotal, shipping, total, status, created_at
        FROM orders;
        DROP TABLE orders;
        ALTER TABLE orders_new RENAME TO orders;
        CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
        COMMIT;
      `);
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  // SQLite cannot alter a column CHECK constraint. Rebuild only the products
  // table so databases created with the former 150-character limit can store 300.
  const productsTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'products'")
    .get();
  if (
    productsTable &&
    typeof productsTable.sql === 'string' &&
    /length\s*\(\s*colors_input\s*\)\s*<=\s*150/i.test(productsTable.sql)
  ) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE products_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          price INTEGER NOT NULL CHECK (price >= 0),
          description TEXT NOT NULL DEFAULT '',
          material TEXT NOT NULL DEFAULT '' CHECK (length(material) <= 500),
          category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
          in_stock INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
          stock_status TEXT NOT NULL DEFAULT 'in_stock'
            CHECK (stock_status IN ('in_stock', 'on_order', 'out_of_stock')),
          is_popular INTEGER NOT NULL DEFAULT 0 CHECK (is_popular IN (0, 1)),
          sizes TEXT NOT NULL DEFAULT '[]',
          colors TEXT NOT NULL DEFAULT '[]',
          colors_input TEXT NOT NULL DEFAULT '' CHECK (length(colors_input) <= 300),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO products_new (
          id, slug, name, price, description, material, category_id, in_stock,
          stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at
        )
        SELECT
          id, slug, name, price, description, material, category_id, in_stock,
          stock_status, is_popular, sizes, colors, colors_input, created_at, updated_at
        FROM products;
        DROP TABLE products;
        ALTER TABLE products_new RENAME TO products;
        CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
        COMMIT;
      `);
    } catch (error) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw error;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS products_material_limit_insert
    BEFORE INSERT ON products
    WHEN length(COALESCE(NEW.material, '')) > 500
    BEGIN SELECT RAISE(ABORT, 'material exceeds 500 characters'); END;
    CREATE TRIGGER IF NOT EXISTS products_material_limit_update
    BEFORE UPDATE OF material ON products
    WHEN length(COALESCE(NEW.material, '')) > 500
    BEGIN SELECT RAISE(ABORT, 'material exceeds 500 characters'); END;
  `);
}

function hasColumn(db, table, column) {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((row) => row.name === column);
}
