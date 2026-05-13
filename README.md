# Email CVs

Local-first candidate ingestion and search for PDF resumes. The backend runs FastAPI, SQLite, LanceDB, Watchdog, PyMuPDF, sentence-transformers, and Ollama. The frontend is a React/Vite/Tailwind workspace configured for Tauri.

## Local Run

1. Install Python packages:

   ```bash
   venv/bin/python -m pip install -r requirements.txt
   ```

2. Start Ollama and make sure the extraction model is present:

   ```bash
   ollama pull qwen2.5-coder:7b
   ```

3. Start the backend:

   ```bash
   venv/bin/python -m uvicorn app.main:app --app-dir backend --reload
   ```

4. Install frontend packages and start Vite:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Drop PDF resumes into `backend/local_data/resumes`. The watcher queues new PDFs, rejects non-CV documents into `backend/local_data/rejected_pdfs`, extracts structured JSON through Ollama, writes relational data to SQLite, and stores semantic vectors in LanceDB.
