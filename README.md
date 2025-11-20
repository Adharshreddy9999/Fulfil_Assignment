# Acme Product Importer

A FastAPI-based web application for importing up to ~500,000 products from CSV into PostgreSQL, managing products via UI, bulk deletion, and configuring webhooks. Background processing is handled by Celery with Redis.

**Key Features:**
- Automatic deduplication of SKUs on upload (no duplicates imported)
- No price or currency fields in the product model or UI
- Real-time progress and robust error handling
- Full webhook management (add, edit, test, delete, see status)

This project is structured to be easy to run locally (with your existing PostgreSQL + Redis) and straightforward to deploy to any container-friendly platform (Render, Railway, Fly.io, Heroku, etc.).

---

## 1. Features vs. Requirements

### STORY 1 – File Upload via UI
- **File upload UI**: `/` shows a CSV upload card with a clear file chooser and action buttons.
- **Large file handling**: CSV is streamed to disk in chunks, then processed in a Celery background task so the UI remains responsive.
- **Real-time progress**: UI polls `/api/imports/status/{task_id}` and shows:
  - Progress bar
  - Processed vs. total row counts
  - Status messages: `Queued`, `Uploading`, `Parsing CSV`, `Importing products`, `Import complete`, `Import failed`.
- **Duplicate handling & SKU uniqueness**:
  - `sku_normalized = lower(sku)` is stored with a unique index.
  - Upserts use PostgreSQL `ON CONFLICT` on `sku_normalized`, overwriting existing products case-insensitively.
- **Active / inactive flag**:
  - `Product.active` column exists (default `True`).
  - CSV imports mark new products as active.
  - Active flag can be toggled from the UI.

### CSV Format

The importer expects at least a `sku` column (header). It supports case variations for some fields:

- Required:
  - `sku` / `SKU` / `Sku`
- Optional:
  - `name` / `Name`
  - `description` / `Description`

**Note:** Price and currency fields are not used or stored. Only SKU, name, and description are relevant.

Rows without a usable `sku` are skipped.

### STORY 1A – Upload Progress Visibility
- UI shows a **live progress bar**, **row counts**, and **phase/status text**.
- Errors are surfaced clearly (`Import failed: ...`) with a **Retry** button that resets the form.
- Implementation uses **polling** to a small JSON endpoint, which is simple and reliable for this use case.

### STORY 2 – Product Management UI
- View, create, update, delete products from `/` → **Products** tab.
- **Filtering**: by SKU, name, description, and active state.
- **Pagination**: server-side pagination with `page` / `page_size` query params and prev/next UI.
- **Create**: right-hand form with SKU, name, description, active flag.
- **Update**: edit form that loads a selected product; SKU is read-only, others editable.
- **Delete**: per-row delete button with confirmation.

### STORY 3 – Bulk Delete from UI
- **Delete All Products** button on the Products toolbar.
- Protected with `window.confirm("Are you sure? This cannot be undone.")`.
- Backend endpoint `/api/products` with `DELETE` removes all rows and returns count.
- UI shows success/failure messages.

### STORY 4 – Webhook Configuration via UI
- **Webhook table**: ID, URL, event type, active flag, description, and actions.
- **Create/update**: form on the Webhooks tab; supports enabling/disabling.
- **Test**: `/api/webhooks/{id}/test` sends a small JSON payload and returns status code + response time; UI displays "Test result" message next to the Test button.
- **Delete**: per-row delete button with confirmation.
- **Performance**:
  - Real product/import events are dispatched via Celery (`deliver_webhook` task), so webhook latency does not block main requests.

### Events Currently Emitted

The system triggers webhooks for these event types:

- `import.completed` – after a CSV import finishes (includes `task_id`, `total_rows`, `processed_rows`).
- `product.created`
- `product.updated`
- `product.deleted`
- `product.bulk_deleted`

Webhook payload structure:

```json
{
  "event_type": "product.created",
  "data": { ... event-specific fields ... },
  "sent_at": "2025-01-01T12:00:00.000Z"
}
```

---

## 2. Tech Stack

- **Web framework**: FastAPI
- **Background processing**: Celery
- **Message broker & task backend**: Redis
- **ORM**: SQLAlchemy 2.x
- **Database**: PostgreSQL
- **Frontend**: Static HTML + CSS + vanilla JS, served by FastAPI
- **HTTP client**: `httpx` for webhook calls

---

## 3. Project Structure

```
assignment/
  app/
    __init__.py
    main.py              # FastAPI app, router registration, static mounting
    config.py            # Settings (DATABASE_URL, REDIS_URL, etc.)
    database.py          # SQLAlchemy engine/session setup
    models.py            # Product & Webhook models
    schemas.py           # Pydantic schemas
    celery_app.py        # Celery app configuration
    tasks.py             # CSV import + webhook delivery tasks
    routers/
      __init__.py
      imports.py         # /api/imports/upload + /api/imports/status/{task_id}
      products.py        # Product CRUD + bulk delete
      webhooks.py        # Webhook CRUD + test
  frontend/
    index.html           # UI for upload, products, webhooks
    styles.css
    app.js
  requirements.txt
  Dockerfile
  .env.example
  README.md
  deduplicate_csv.py      # Deduplicate SKUs in a CSV (used internally, not needed by user)
  debug_duplicate_skus.py # Debug tool to list duplicate SKUs in a CSV
```

---

## 4. Local Setup (Windows, with your local Postgres & Redis)

### 4.1. Prerequisites

- Python 3.10+ (recommend 3.11)
- PostgreSQL running locally:
  - Host: `localhost`
  - Port: `5432`
  - DB: `postgres`
  - User: `postgres`
  - Password: **your password** (you mentioned `Plmokn098!`)
- Redis running locally (default port `6379`).

### 4.2. Create a virtualenv and install dependencies

From the `assignment` folder:

```bash
python -m venv venv
venv\Scripts\activate
pip install --upgrade pip
pip install -r requirements.txt
```

### 4.3. Configure environment variables

Create a `.env` file in the project root (next to `README.md`), based on `.env.example`:

```bash
copy .env.example .env
```

Then edit `.env` and set at least:

```env
DATABASE_URL=postgresql+psycopg2://postgres:Plmokn098!@localhost:5432/postgres
REDIS_URL=redis://localhost:6379/0
# No price/currency fields are used or required.
```

> If your password contains characters such as `@` or `:`, URL-encode them in the connection string.

The app uses these env vars automatically via `app/config.py`.

### 4.4. Start the FastAPI app

From the virtualenv:

```bash
uvicorn app.main:app --reload
```

This will:
- Connect to Postgres using `DATABASE_URL`.
- Auto-create tables for `products` and `webhooks`.
- Serve the frontend at `http://127.0.0.1:8000/`.

### 4.5. Start the Celery worker

In a **second terminal**, from the same project root and virtualenv:

```bash
celery -A app.celery_app.celery_app worker --loglevel=info
# On Windows, use:
celery -A app.celery_app.celery_app worker --pool=solo --loglevel=info
```

This worker processes:
- CSV import tasks (`import_products`).
- Webhook delivery tasks (`deliver_webhook`).

> Ensure Redis is running; otherwise Celery will not be able to connect.

---

## 5. Using the Application

### 5.1. CSV Import

1. Open `http://127.0.0.1:8000/` in your browser.
2. On the **Upload CSV** tab:
   - Choose a `.csv` file with the headers described earlier.
   - Click **Start Import**.
3. The UI will:
   - Show an initial "Uploading" state.
   - Automatically poll the backend for status.
   - Update the progress bar and row counts.
4. On completion, you’ll see **"Import completed successfully."**

If the import fails, the UI shows the error message and enables **Retry**.

### 5.2. Product Management

1. Switch to the **Products** tab.
2. Use filters to search by SKU, name, description, and active flag.
3. Use **Prev/Next** to paginate through the results.
4. Create products via the **Create Product** form.
5. Select a product row and click **Edit** to load it into the edit form; save changes.
6. Use **Delete** on a row to remove a single product (with confirmation).
7. Use **Delete All Products** to trigger a bulk delete (with confirmation and feedback).

### 5.3. Webhooks

1. Switch to the **Webhooks** tab.
2. Configure webhooks with:
   - URL
   - Event type (`product.created`, `product.updated`, `product.deleted`, `product.bulk_deleted`, `import.completed`, etc.)
   - Description
   - Active flag
   - Test results for webhooks are shown next to the Test button in the table for immediate feedback.
3. **Test** a webhook using the Test button; response status/time are shown in the UI.
4. Create, update, or delete webhooks from the table + form.

---

## 6. Deployment Overview

This codebase is deployment-agnostic but Docker-ready.

### 6.1. Docker image

Build and run locally with Docker:

```bash
# Build image
docker build -t acme-product-importer .

# Run web app (assumes Postgres + Redis are reachable to the container)
# Adjust DATABASE_URL and REDIS_URL as needed.
docker run --rm -p 8000:8000 \
  -e DATABASE_URL="postgresql+psycopg2://postgres:YOUR_PASSWORD@host.docker.internal:5432/postgres" \
  -e REDIS_URL="redis://host.docker.internal:6379/0" \
  acme-product-importer

# For Celery worker (in a separate container):
docker run --rm \
  -e DATABASE_URL=... \
  -e REDIS_URL=... \
  acme-product-importer \
  celery -A app.celery_app.celery_app worker --loglevel=info
```

Other platforms (Railway, Fly.io, AWS, GCP) work similarly: one container for the FastAPI app, one for the Celery worker, plus managed Postgres + Redis.

---

## 7. Notes on Scalability & Performance

- CSV is **streamed to disk** and processed in chunks (default 1000 rows per DB upsert) to avoid loading large files into memory.
- Upserts use a **single bulk `INSERT ... ON CONFLICT DO UPDATE`** per chunk, minimizing round-trips.
- Progress is tracked via Redis hashes, which are tiny and fast.
- Webhooks are dispatched asynchronously to avoid blocking main request handlers.

---

## 8. How to Respond to the Assignment

- Include a link to this repository.
- Mention that:
  - Postgres + Redis are required.
  - The app can be started via `uvicorn` and Celery as shown above.
  - A Dockerfile is provided for easy container-based deployment.
- Optionally attach/export the AI prompt/response history if requested by the reviewers.

### 5.4. Windows Users: Celery Worker Note

**If you are running this project on Windows:**

Celery's default process pool (`prefork`) is not fully supported on Windows and will cause errors like `PermissionError: [WinError 5] Access is denied` or `OSError: [WinError 6] The handle is invalid`.

**Solution:** Start the Celery worker with the `--pool=solo` or `--pool=threads` option. For development, `solo` is recommended.

**Example PowerShell command:**

```powershell
celery -A app.celery_app.celery_app worker --pool=solo --loglevel=info
```

This will allow Celery to run without multiprocessing errors on Windows. For production, use a Linux environment or Docker.

---

**Ready for deployment!**
1. Ensure your `.env` is set up with your production Postgres and Redis URLs.
2. Build and run the Docker image as above, or deploy to your preferred platform.
3. Start both the FastAPI app and a Celery worker (separate processes/containers).
4. Visit your deployed URL and enjoy!
